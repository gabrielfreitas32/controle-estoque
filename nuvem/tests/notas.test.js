import test from 'node:test';
import assert from 'node:assert/strict';
import { d1Simulado } from './d1-simulado.js';
import { criarEstoque, garantirEsquema } from '../src/estoque.js';
import { criarNotas } from '../src/notas.js';

const CHAVE = '35251212345678000199550010000012341000012345';
async function cenario() {
  const db = d1Simulado();
  await garantirEsquema(db);
  const e = criarEstoque(db);
  const n = criarNotas(db);
  await e.criarProduto({ ean: '7891', nome: 'Shampoo A', saldo: 5, preco_custo: '20,00' }, 'ana');
  await e.criarProduto({ ean: '7892', nome: 'Máscara B', saldo: 0, preco_custo: '', fornecedor: 'Já tinha' }, 'ana');
  const nota = { chave: CHAVE, numero: '1234', fornecedor: 'Distribuidora X', cnpj: '12.345.678/0001-99', emitida_em: '2026-12-15',
    atualizar_custo: true, preencher_fornecedor: true,
    itens: [{ ean: '7891', quantidade: 24, custo_centavos: 2150, cprod: 'SH-A' }, { ean: '7892', quantidade: 12, custo_centavos: 3000, cprod: 'MS-B' }, { ean: '7891', quantidade: 6, custo_centavos: 2000, cprod: 'SH-A2' }] };
  return { db, e, n, nota };
}

test('dá entrada da nota inteira, soma linhas repetidas e atualiza o custo', async () => {
  const { e, n, nota } = await cenario();
  const r = await n.lancar(nota, 'ana');
  assert.equal(r.unidades, 42);
  const ps = Object.fromEntries((await e.listarProdutos(true)).map((p) => [p.ean, p]));
  assert.equal(ps['7891'].saldo, 35);
  assert.equal(ps['7891'].preco_custo_centavos, Math.round((24 * 2150 + 6 * 2000) / 30)); // média ponderada da nota
  assert.equal(ps['7892'].saldo, 12);
  assert.equal(ps['7892'].preco_custo_centavos, 3000);
  assert.equal(ps['7891'].fornecedor, 'Distribuidora X', 'preenche fornecedor vazio');
  assert.equal(ps['7892'].fornecedor, 'Já tinha', 'não troca fornecedor que já existia');
  const movs = await e.listarMovimentacoes({ limite: 50 });
  assert.equal(movs.filter((m) => m.tipo === 'entrada' && m.referencia === 'NF 1234').length, 2);
});

test('a mesma nota não entra duas vezes', async () => {
  const { e, n, nota } = await cenario();
  await n.lancar(nota, 'ana');
  await assert.rejects(n.lancar(nota, 'bia'), (x) => x.codigo === 'NOTA_JA_LANCADA');
  assert.equal((await e.listarProdutos()).find((p) => p.ean === '7891').saldo, 35);
  assert.ok((await n.situacao(CHAVE)).lancada);
});

test('produto não cadastrado: nada entra', async () => {
  const { e, n, nota } = await cenario();
  nota.itens.push({ ean: '0000', quantidade: 1, custo_centavos: 100 });
  await assert.rejects(n.lancar(nota, 'ana'), (x) => x.codigo === 'NAO_CADASTRADO');
  assert.equal((await e.listarProdutos()).find((p) => p.ean === '7891').saldo, 5);
  assert.equal((await n.situacao(CHAVE)).lancada, null);
});

test('sem atualizar custo; lembra o código do fornecedor para a próxima nota', async () => {
  const { e, n, nota } = await cenario();
  await n.lancar({ ...nota, atualizar_custo: false }, 'ana');
  assert.equal((await e.listarProdutos(true)).find((p) => p.ean === '7891').preco_custo_centavos, 2000);
  const v = await n.vinculos('12345678000199');
  assert.deepEqual(v.map((x) => x.cprod + '>' + x.ean).sort(), ['MS-B>7892', 'SH-A2>7891', 'SH-A>7891']);
  await assert.rejects(n.lancar({ ...nota, chave: '123' }, 'ana'), (x) => x.codigo === 'DADO_INVALIDO');
});

test('usa o nome do fornecedor do sistema e lembra dele pelo CNPJ', async () => {
  const { e, n, nota } = await cenario();
  assert.equal((await n.fornecedorDoCnpj('12345678000199')).fornecedor, '');
  await n.lancar({ ...nota, fornecedor: 'PONTELAND DISTRIBUICAO SA', fornecedor_sistema: 'Granado/Phebo' }, 'ana');
  assert.equal((await n.fornecedorDoCnpj('12.345.678/0001-99')).fornecedor, 'Granado/Phebo');
  const ps = Object.fromEntries((await e.listarProdutos()).map((p) => [p.ean, p]));
  assert.equal(ps['7891'].fornecedor, 'Granado/Phebo', 'preenche com o nome do sistema, não a razão social');
  assert.equal(ps['7892'].fornecedor, 'Já tinha');
  assert.equal((await n.listar()).historico[0].fornecedor, 'Granado/Phebo');
});

const saldos = async (e) => Object.fromEntries((await e.listarProdutos(true)).map((p) => [p.ean, [p.saldo, p.preco_custo_centavos]]));

test('nota a caminho não mexe no estoque; ao receber, entra o que chegou (com ajuste) e não entra duas vezes', async () => {
  const { e, n, nota } = await cenario();
  const r = await n.lancar({ ...nota, modo: 'a_caminho' }, 'ana');
  assert.equal(r.status, 'a_caminho');
  assert.deepEqual(await saldos(e), { 7891: [5, 2000], 7892: [0, 0] });
  assert.deepEqual(await n.quantidadesACaminho(), { 7891: 30, 7892: 12 });
  const lista = await n.listar();
  assert.equal(lista.a_caminho.length, 1);
  assert.equal(lista.a_caminho[0].itens_pendentes.length, 2);
  assert.equal((await n.situacao(nota.chave)).lancada.status, 'a_caminho');
  // Chegaram 30 do 7891 e só 10 do 7892.
  const rec = await n.receber(nota.chave, [{ ean: '7891', quantidade: 30 }, { ean: '7892', quantidade: 10 }], 'bia');
  assert.equal(rec.unidades, 40);
  assert.equal(rec.faltou, 2);
  const s = await saldos(e);
  assert.deepEqual(s['7891'], [35, Math.round((24 * 2150 + 6 * 2000) / 30)]);
  assert.deepEqual(s['7892'], [10, 3000]);
  assert.deepEqual(await n.quantidadesACaminho(), {});
  await assert.rejects(n.receber(nota.chave, null, 'bia'), (x) => x.codigo === 'NOTA_JA_LANCADA');
  assert.equal((await saldos(e))['7891'][0], 35);
  const h = (await n.listar()).historico[0];
  assert.equal(h.status, 'recebida');
  assert.equal(h.recebida_por, 'bia');
});

test('receber sem lista dá entrada no que a nota diz; produto de fora da nota é recusado', async () => {
  const { e, n, nota } = await cenario();
  await n.lancar({ ...nota, modo: 'a_caminho' }, 'ana');
  await assert.rejects(n.receber(nota.chave, [{ ean: '9999', quantidade: 1 }], 'bia'), /não está nesta nota/);
  await n.receber(nota.chave.slice(0, 10) + ' ' + nota.chave.slice(10), undefined, 'bia');
  assert.deepEqual((await saldos(e))['7891'][0], 35);
});

test('registrar nota antiga não mexe no estoque e impede lançar de novo; descartar só nota a caminho', async () => {
  const { e, n, nota } = await cenario();
  await n.lancar({ ...nota, modo: 'registrar', itens: [] }, 'ana');
  assert.deepEqual(await saldos(e), { 7891: [5, 2000], 7892: [0, 0] });
  await assert.rejects(n.lancar({ ...nota, modo: 'a_caminho' }, 'ana'), (x) => x.codigo === 'NOTA_JA_LANCADA');
  await assert.rejects(n.descartar(nota.chave), (x) => x.codigo === 'NAO_DESCARTAVEL');
  const outra = { ...nota, chave: '35251212345678000199550010000099991000099999', modo: 'a_caminho' };
  await n.lancar(outra, 'ana');
  await n.descartar(outra.chave);
  assert.equal((await n.listar()).a_caminho.length, 0);
});
