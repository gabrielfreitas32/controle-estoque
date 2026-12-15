import test from 'node:test';
import assert from 'node:assert/strict';
import { d1Simulado } from './d1-simulado.js';
import { criarEstoque, garantirEsquema } from '../src/estoque.js';
import { criarAlertas } from '../src/alertas.js';
import { criarPedidos } from '../src/pedidos.js';

async function cenario() {
  const db = d1Simulado();
  await garantirEsquema(db);
  const e = criarEstoque(db);
  const a = criarAlertas(db);
  await e.criarProduto({ ean: '7891', nome: 'Colônia A', sku: 'COLA', saldo: 2 }, 'ana');
  await e.criarProduto({ ean: '7892', nome: 'Sabonete B', saldo: 3 }, 'ana');
  await e.criarProduto({ ean: '7893', nome: 'Parado sem venda', saldo: 0 }, 'ana');
  await e.criarKit({ codigo: 'KITAB', nome: 'Kit A+B', itens: [{ ean: '7891', quantidade: 1 }, { ean: '7892', quantidade: 2 }] });
  return { db, e, a };
}
const sai = (e, codigo, quantidade = 1) => e.movimentar({ tipo: 'saida', codigo, quantidade, usuario: 'ana' });
const entra = (e, codigo, quantidade) => e.movimentar({ tipo: 'entrada', codigo, quantidade, usuario: 'ana' });

test('produto que vendeu e zerou entra na lista com os kits e anúncios ligados', async () => {
  const { db, e, a } = await cenario();
  await criarPedidos(db).vincular({ sku: 'KTPCOLA-SHOPEE', tipo: 'kit', alvo: 'KITAB' }, 'ana');
  await sai(e, '7891', 2);
  const r = await a.listar();
  assert.deepEqual(r.zerados.map((z) => z.ean), ['7891'], 'produto parado que já estava zerado não é alerta');
  assert.equal(r.zerados[0].vendidos_30, 2);
  assert.deepEqual(r.zerados[0].kits.map((k) => k.codigo), ['KITAB']);
  assert.deepEqual(r.zerados[0].anuncios, ['KTPCOLA-SHOPEE']);
  assert.equal(r.pendentes, 1);
});

test('pausado, volta a ter estoque, aparece para reativar e some depois de reativado', async () => {
  const { e, a } = await cenario();
  await sai(e, '7891', 2);
  await a.listar();
  await a.marcar('7891', 'pausado', 'ana');
  let r = await a.listar();
  assert.equal(r.pendentes, 0);
  assert.equal(r.zerados[0].pausado_por, 'ana');
  await entra(e, '7891', 10);
  r = await a.listar();
  assert.deepEqual(r.zerados, []);
  assert.deepEqual(r.voltaram.map((v) => [v.ean, v.saldo]), [['7891', 10]]);
  assert.equal(r.pendentes, 1);
  await a.marcar('7891', 'reativado', 'ana');
  r = await a.listar();
  assert.deepEqual([r.zerados, r.voltaram, r.pendentes], [[], [], 0]);
});

test('sem pausar, se o estoque volta o alerta some sozinho; zerar de novo antes de reativar continua pausado', async () => {
  const { e, a } = await cenario();
  await sai(e, '7891', 2);
  await a.listar();
  await entra(e, '7891', 1);
  assert.equal((await a.listar()).zerados.length, 0);
  await sai(e, '7891', 1);
  await a.listar();
  await a.marcar('7891', 'pausado', 'bia');
  await entra(e, '7891', 1);
  await a.listar();
  await sai(e, '7891', 1);
  const r = await a.listar();
  assert.equal(r.voltaram.length, 0);
  assert.equal(r.zerados[0].pausado_por, 'bia');
  await assert.rejects(a.marcar('7891', 'reativado', 'bia'));
});

test('kit com peça insuficiente (sem estar zerada) aparece como incompleto', async () => {
  const { e, a } = await cenario();
  await sai(e, '7892', 2);
  const r = await a.listar();
  assert.deepEqual(r.kits_incompletos, [{ codigo: 'KITAB', nome: 'Kit A+B', faltando: [{ nome: 'Sabonete B', saldo: 1, precisa: 2 }] }]);
});

test('mais vendidos (curva A) com 10 ou menos aparecem como acabando; 5 ou menos é urgente e conta no número do menu', async () => {
  const { e, a } = await cenario();
  const itens = [
    { ean: '7891', nome: 'Colônia A', sku: 'COLA', saldo: 4, curva: 'A', media_dia: 2, dias_restantes: 2, vendidos_periodo: 60 },
    { ean: '7892', nome: 'Sabonete B', saldo: 9, curva: 'A', media_dia: 1, dias_restantes: 9, vendidos_periodo: 30 },
    { ean: '7893', nome: 'C fora', saldo: 3, curva: 'B', media_dia: 1, dias_restantes: 3, vendidos_periodo: 30 },
    { ean: '7894', nome: 'A cheio', saldo: 11, curva: 'A', media_dia: 1, dias_restantes: 11, vendidos_periodo: 30 },
  ];
  const r = await a.listar(Date.now(), itens);
  assert.deepEqual(r.acabando.map((x) => [x.ean, x.nivel]), [['7891', 'urgente'], ['7892', 'atencao']]);
  assert.deepEqual(r.acabando[0].kits.map((k) => k.codigo), ['KITAB']);
  assert.equal(r.pendentes, 1);
  assert.deepEqual(r.curva_a, ['7891', '7892', '7894']);
});
