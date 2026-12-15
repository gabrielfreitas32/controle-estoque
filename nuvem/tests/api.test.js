import test from 'node:test';
import assert from 'node:assert/strict';
import { d1Simulado } from './d1-simulado.js';
import worker from '../src/index.js';
import { criarUsuarios } from '../src/usuarios.js';
import { criarToken } from '../src/auth.js';

const SEGREDO = 'segredo-de-teste-com-mais-de-32-caracteres!!';
const env = { DB: d1Simulado(), JWT_SECRET: SEGREDO, FUSO_MINUTOS: '-180', ASSETS: { fetch: async () => new Response('<html>telas</html>', { headers: { 'Content-Type': 'text/html' } }) } };
let tokenAdmin, tokenOp;

async function chamar(metodo, caminho, corpo, token, ip = '1.1.1.1') {
  const resp = await worker.fetch(new Request('https://estoque.exemplo' + caminho, {
    method: metodo,
    headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': ip, ...(token ? { Authorization: 'Bearer ' + token } : {}) },
    body: corpo ? JSON.stringify(corpo) : undefined,
  }), env);
  let dados = null;
  try { dados = await resp.json(); } catch { /* sem JSON */ }
  return { status: resp.status, dados };
}

test.before(async () => {
  const u = criarUsuarios(env.DB);
  await u.criar({ nome: 'admin', senha: 'senha123', perfil: 'admin' });
  await u.criar({ nome: 'maria', senha: 'senha456', perfil: 'operador' });
  tokenAdmin = (await chamar('POST', '/api/auth/login', { nome: 'admin', senha: 'senha123' })).dados.token;
  tokenOp = (await chamar('POST', '/api/auth/login', { nome: 'maria', senha: 'senha456' })).dados.token;
});

test('as telas vêm da Cloudflare e a API exige login', async () => {
  const r = await worker.fetch(new Request('https://estoque.exemplo/'), env);
  assert.equal(await r.text(), '<html>telas</html>');
  assert.equal((await chamar('GET', '/api/saude')).status, 200);
  assert.equal((await chamar('GET', '/api/produtos')).status, 401);
  assert.equal((await chamar('GET', '/api/produtos', null, 'x.y.z')).status, 401);
  assert.equal((await chamar('GET', '/api/nada', null, tokenAdmin)).status, 404);
});

test('token expirado ou com outro segredo é recusado', async () => {
  assert.equal((await chamar('GET', '/api/auth/eu', null, await criarToken({ sub: 1 }, SEGREDO, -1))).status, 401);
  assert.equal((await chamar('GET', '/api/auth/eu', null, await criarToken({ sub: 1 }, 'outro-segredo-bem-comprido-aqui-123456', 1))).status, 401);
  assert.deepEqual((await chamar('GET', '/api/auth/eu', null, tokenOp)).dados, { nome: 'maria', perfil: 'operador' });
});

test('permissões: operador bipa e consulta, mas não cadastra nem estorna', async () => {
  assert.equal((await chamar('POST', '/api/produtos', { ean: '111', nome: 'Shampoo', saldo: 5, preco_custo: '10,00' }, tokenOp)).status, 403);
  assert.equal((await chamar('POST', '/api/produtos', { ean: '111', nome: 'Shampoo', saldo: 5, preco_custo: '10,00' }, tokenAdmin)).status, 201);
  const b = await chamar('POST', '/api/movimentacoes', { tipo: 'saida', codigo: '111', quantidade: 1, idCliente: 'a1' }, tokenOp);
  assert.equal(b.status, 200);
  assert.equal(b.dados.produtos[0].saldo, 4);
  assert.equal((await chamar('POST', `/api/movimentacoes/${b.dados.movimentacao}/estorno`, { motivo: 'teste' }, tokenOp)).status, 403);
  assert.equal((await chamar('GET', '/api/usuarios', null, tokenOp)).status, 403);
  assert.equal((await chamar('GET', '/api/inventario/contagem', null, tokenOp)).status, 403);
  const op = (await chamar('GET', '/api/produtos', null, tokenOp)).dados[0];
  assert.equal('preco_custo_centavos' in op, false, 'operador não vê custo');
});

test('desfazer pela API e bipe repetido', async () => {
  const r = await chamar('POST', '/api/movimentacoes', { tipo: 'saida', codigo: '111', quantidade: 1, idCliente: 'b1' }, tokenOp);
  const rep = await chamar('POST', '/api/movimentacoes', { tipo: 'saida', codigo: '111', quantidade: 1, idCliente: 'b1' }, tokenOp);
  assert.equal(rep.dados.repetido, true);
  assert.equal((await chamar('POST', `/api/movimentacoes/${r.dados.movimentacao}/desfazer`, null, tokenAdmin)).status, 403);
  const d = await chamar('POST', `/api/movimentacoes/${r.dados.movimentacao}/desfazer`, null, tokenOp);
  assert.equal(d.status, 200);
  assert.equal(d.dados.produtos[0].saldo, 4);
});

test('inventário pela API', async () => {
  for (let i = 0; i < 2; i++) await chamar('POST', '/api/inventario/contagem', { codigo: '111' }, tokenAdmin);
  const ap = await chamar('POST', '/api/inventario/contagem/aplicar', null, tokenAdmin);
  assert.equal(ap.status, 200);
  assert.equal(ap.dados.ajustes, 1);
  const p = (await chamar('GET', '/api/produtos', null, tokenAdmin)).dados.find((x) => x.ean === '111');
  assert.equal(p.saldo, 2);
});

test('usuários: criar, redefinir senha, desativar', async () => {
  assert.equal((await chamar('POST', '/api/usuarios', { nome: 'joao', senha: 'curta', perfil: 'operador' }, tokenAdmin)).status, 400);
  assert.equal((await chamar('POST', '/api/usuarios', { nome: 'joao', senha: 'senha-do-joao', perfil: 'operador' }, tokenAdmin)).status, 201);
  const lista = (await chamar('GET', '/api/usuarios', null, tokenAdmin)).dados;
  const joao = lista.find((u) => u.nome === 'joao');
  assert.equal((await chamar('PUT', `/api/usuarios/${joao.id}/senha`, { nova: 'outra-senha-1' }, tokenAdmin)).status, 200);
  assert.equal((await chamar('POST', '/api/auth/login', { nome: 'joao', senha: 'outra-senha-1' }, null, '2.2.2.2')).status, 200);
  assert.equal((await chamar('PUT', `/api/usuarios/${joao.id}/ativo`, { ativo: false }, tokenAdmin)).status, 200);
  assert.equal((await chamar('POST', '/api/auth/login', { nome: 'joao', senha: 'outra-senha-1' }, null, '2.2.2.2')).status, 401);
  const eu = lista.find((u) => u.nome === 'admin');
  assert.equal((await chamar('PUT', `/api/usuarios/${eu.id}/ativo`, { ativo: false }, tokenAdmin)).status, 409);
});

test('trocar a própria senha exige a atual', async () => {
  assert.equal((await chamar('POST', '/api/auth/senha', { atual: 'errada', nova: 'nova-senha-123' }, tokenOp)).status, 400);
  assert.equal((await chamar('POST', '/api/auth/senha', { atual: 'senha456', nova: 'nova-senha-123' }, tokenOp)).status, 200);
  assert.equal((await chamar('POST', '/api/auth/login', { nome: 'maria', senha: 'nova-senha-123' }, null, '3.3.3.3')).status, 200);
});

test('bloqueio após 5 logins errados (429), por endereço', async () => {
  let ultimo;
  for (let i = 0; i < 6; i++) ultimo = await chamar('POST', '/api/auth/login', { nome: 'admin', senha: 'x' + i }, null, '9.9.9.9');
  assert.equal(ultimo.status, 429);
  assert.equal((await chamar('POST', '/api/auth/login', { nome: 'admin', senha: 'senha123' }, null, '8.8.8.8')).status, 200);
});

test('sem JWT_SECRET o servidor avisa em vez de aceitar login', async () => {
  const r = await worker.fetch(new Request('https://x/api/saude'), { ...env, JWT_SECRET: '' });
  assert.equal(r.status, 500);
  assert.match((await r.json()).erro, /JWT_SECRET/);
});

test('JSON inválido devolve 400', async () => {
  const r = await worker.fetch(new Request('https://x/api/movimentacoes', { method: 'POST', headers: { Authorization: 'Bearer ' + tokenOp }, body: '{quebrado' }), env);
  assert.equal(r.status, 400);
});

test('reposição e fornecedor em lote pela API', async () => {
  await chamar('POST', '/api/produtos', { ean: '900', nome: 'Creme Repor', saldo: 3, estoque_minimo: 5, preco_custo: '8,00', fornecedor: 'Marca Q' }, tokenAdmin);
  const adm = await chamar('GET', '/api/reposicao?janela=30&cobertura=30', null, tokenAdmin);
  assert.equal(adm.status, 200);
  const it = adm.dados.itens.find((i) => i.ean === '900');
  assert.equal(it.status, 'repor');
  assert.equal(it.fornecedor, 'Marca Q');
  assert.equal(typeof adm.dados.resumo.valor_sugerido_centavos, 'number');
  const op = await chamar('GET', '/api/reposicao', null, tokenOp);
  assert.equal(op.status, 200);
  assert.equal(op.dados.resumo.valor_sugerido_centavos, undefined, 'operador não vê custo');
  assert.equal((await chamar('GET', '/api/reposicao?janela=2', null, tokenAdmin)).status, 400);
  assert.equal((await chamar('POST', '/api/fornecedor/lote', { eans: ['900'], fornecedor: 'X' }, tokenOp)).status, 403);
  const l = await chamar('POST', '/api/fornecedor/lote', { eans: ['900'], fornecedor: 'Distribuidora W' }, tokenAdmin);
  assert.equal(l.dados.atualizados, 1);
  assert.equal((await chamar('GET', '/api/produtos', null, tokenAdmin)).dados.find((p) => p.ean === '900').fornecedor, 'Distribuidora W');
});

test('conferência de pedidos pela API: operador confere, só admin vincula', async () => {
  await chamar('POST', '/api/produtos', { ean: '950', nome: 'Creme Conferência', saldo: 5 }, tokenAdmin);
  const imp = await chamar('POST', '/api/pedidos/importar', { pedidos: [{ id: 'PX1', rastreio: 'BR950', plataforma: 'Shopee', loja: 'teste', itens: [{ sku: 'CRM950', anuncio: 'Creme', quantidade: 2 }] }] }, tokenOp);
  assert.equal(imp.status, 200);
  assert.equal(imp.dados.sem_vinculo, 1);
  assert.equal((await chamar('POST', '/api/vinculos', { sku: 'CRM950', tipo: 'produto', alvo: '950' }, tokenOp)).status, 403);
  assert.equal((await chamar('POST', '/api/vinculos', { sku: 'CRM950', tipo: 'produto', alvo: '950' }, tokenAdmin)).status, 200);
  const ab = await chamar('GET', '/api/pedidos/abrir/BR950', null, tokenOp);
  assert.equal(ab.dados.itens[0].quantidade, 2);
  const fim = await chamar('POST', '/api/pedidos/concluir', { id: 'PX1', bipes: { 950: 2 } }, tokenOp);
  assert.equal(fim.status, 200);
  assert.equal((await chamar('GET', '/api/produtos', null, tokenAdmin)).dados.find((p) => p.ean === '950').saldo, 3);
  assert.equal((await chamar('GET', '/api/vinculos', null, tokenAdmin)).dados.length, 1);
});

test('relatório semanal: só admin, junta vendas, reposição e conferência', async () => {
  assert.equal((await chamar('GET', '/api/relatorio', null, tokenOp)).status, 403);
  const r = await chamar('GET', '/api/relatorio?periodo=7d', null, tokenAdmin);
  assert.equal(r.status, 200);
  assert.equal(r.dados.vendas.periodo, '7d');
  assert.ok(Array.isArray(r.dados.reposicao.repor));
  assert.equal(typeof r.dados.conferencia.conferidos, 'number');
  assert.equal((await chamar('GET', '/api/relatorio', null, tokenAdmin)).dados.vendas.periodo, 'semana-passada');
});
