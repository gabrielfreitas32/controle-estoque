import test from 'node:test';
import assert from 'node:assert/strict';
import { d1Simulado } from './d1-simulado.js';
import { criarEstoque, JANELA_DESFAZER_MS } from '../src/estoque.js';
import { inicioDoDia, periodosRanking } from '../src/hora.js';

async function novo() {
  const e = criarEstoque(d1Simulado());
  await e.criarProduto({ ean: '111', nome: 'Shampoo', saldo: 10, estoque_minimo: 3 }, 'ana');
  await e.criarProduto({ ean: '222', nome: 'Condicionador', saldo: 2 }, 'ana');
  await e.criarProduto({ ean: '333', nome: 'Máscara', saldo: 5, sku: 'MASC-1' }, 'ana');
  await e.criarKit({ codigo: 'kit-a', nome: 'Kit A', itens: [{ ean: '111', quantidade: 1 }, { ean: '222', quantidade: 1 }, { ean: '333', quantidade: 1 }] });
  return e;
}
const saldo = async (e, ean) => (await e.listarProdutos()).find((p) => p.ean === ean).saldo;
const rejeita = (p, codigo) => assert.rejects(p, (e) => e.codigo === codigo, `esperava erro ${codigo}`);

test('saldo inicial gera movimentação de entrada', async () => {
  const e = await novo();
  const h = (await e.listarMovimentacoes({ limite: 50 })).filter((m) => m.ean === '111');
  assert.equal(h.length, 1);
  assert.equal(h[0].observacao, 'Saldo inicial');
});

test('entrada e saída atualizam saldo e histórico; SKU também funciona', async () => {
  const e = await novo();
  const r = await e.movimentar({ tipo: 'saida', codigo: '111', quantidade: 4, referencia: 'PED-1', usuario: 'ana' });
  assert.ok(r.movimentacao > 0);
  await e.movimentar({ tipo: 'entrada', codigo: 'MASC-1', quantidade: 2, usuario: 'ana' });
  assert.equal(await saldo(e, '111'), 6);
  assert.equal(await saldo(e, '333'), 7);
  const [ultima] = await e.listarMovimentacoes({ limite: 1 });
  assert.equal(ultima.saldo_apos, 7);
});

test('saída sem saldo é recusada e nada muda', async () => {
  const e = await novo();
  await rejeita(e.movimentar({ tipo: 'saida', codigo: '222', quantidade: 3, usuario: 'ana' }), 'SEM_SALDO');
  assert.equal(await saldo(e, '222'), 2);
  await rejeita(e.movimentar({ tipo: 'saida', codigo: '999', quantidade: 1, usuario: 'ana' }), 'NAO_CADASTRADO');
});

test('kit: baixa todos os componentes ou nenhum', async () => {
  const e = await novo();
  const r = await e.movimentar({ tipo: 'saida', codigo: 'KIT-A', quantidade: 2, usuario: 'ana' });
  assert.equal(r.alvo, 'kit');
  assert.deepEqual(await Promise.all(['111', '222', '333'].map((x) => saldo(e, x))), [8, 0, 3]);
  await rejeita(e.movimentar({ tipo: 'saida', codigo: 'KIT-A', quantidade: 1, usuario: 'ana' }), 'SEM_SALDO');
  assert.deepEqual(await Promise.all(['111', '222', '333'].map((x) => saldo(e, x))), [8, 0, 3]);
  await rejeita(e.movimentar({ tipo: 'entrada', codigo: 'KIT-A', quantidade: 1, usuario: 'ana' }), 'KIT_SO_SAIDA');
});

test('o banco impede saldo negativo mesmo se duas saídas chegarem juntas', async () => {
  const e = await novo();
  const res = await Promise.allSettled([1, 2, 3].map(() => e.movimentar({ tipo: 'saida', codigo: '222', quantidade: 1, usuario: 'ana' })));
  assert.equal(res.filter((x) => x.status === 'fulfilled').length, 2);
  assert.equal(await saldo(e, '222'), 0);
});

test('bipe com o mesmo código único só conta uma vez', async () => {
  const e = await novo();
  const a = await e.movimentar({ tipo: 'saida', codigo: '111', quantidade: 2, usuario: 'ana', idCliente: 'cel-1' });
  const b = await e.movimentar({ tipo: 'saida', codigo: '111', quantidade: 2, usuario: 'ana', idCliente: 'cel-1' });
  assert.equal(b.repetido, true);
  assert.equal(b.movimentacao, a.movimentacao);
  assert.equal(await saldo(e, '111'), 8);
  await rejeita(e.movimentar({ tipo: 'saida', codigo: '222', quantidade: 9, usuario: 'ana', idCliente: 'cel-2' }), 'SEM_SALDO');
  await e.movimentar({ tipo: 'entrada', codigo: '222', quantidade: 9, usuario: 'ana' });
  await e.movimentar({ tipo: 'saida', codigo: '222', quantidade: 9, usuario: 'ana', idCliente: 'cel-2' });
  assert.equal(await saldo(e, '222'), 2, 'recusado não fica marcado: pode reenviar depois');
});

test('estorno de kit desfaz todas as linhas e marca o original', async () => {
  const e = await novo();
  const r = await e.movimentar({ tipo: 'saida', codigo: 'KIT-A', quantidade: 1, usuario: 'ana' });
  const est = await e.estornar(r.movimentacao, 'Bipei errado', 'admin');
  assert.equal(est.estornados, 3);
  assert.deepEqual(await Promise.all(['111', '222', '333'].map((x) => saldo(e, x))), [10, 2, 5]);
  const h = await e.listarMovimentacoes({ limite: 10 });
  const original = h.find((m) => m.id === r.movimentacao);
  assert.ok(original.estornado_por, 'original fica marcado como estornado');
  assert.equal(h.find((m) => m.id === original.estornado_por).estorno_de, r.movimentacao);
  await rejeita(e.estornar(r.movimentacao, 'De novo', 'admin'), 'JA_ESTORNADO');
});

test('desfazer: só o próprio bipe e dentro do prazo', async () => {
  const e = await novo();
  const r = await e.movimentar({ tipo: 'saida', codigo: '111', quantidade: 1, usuario: 'maria' });
  await rejeita(e.desfazer(r.movimentacao, 'joao'), 'SEM_PERMISSAO');
  await rejeita(e.desfazer(r.movimentacao, 'maria', Date.now() + JANELA_DESFAZER_MS + 1000), 'PRAZO_DESFAZER');
  await e.desfazer(r.movimentacao, 'maria');
  assert.equal(await saldo(e, '111'), 10);
});

test('contagem de inventário: soma, corrige, guarda e aplica', async () => {
  const e = await novo();
  for (let i = 0; i < 7; i++) await e.contarItem({ codigo: '111', usuario: 'ana' });
  await e.contarItem({ codigo: 'MASC-1', usuario: 'ana' });
  await e.contarItem({ codigo: 'MASC-1', delta: -1, usuario: 'ana' });
  await e.contarItem({ codigo: '222', usuario: 'ana' });
  await e.contarItem({ codigo: '222', usuario: 'ana' });
  assert.deepEqual(Object.fromEntries((await e.contagemAtual()).map((c) => [c.ean, c.contado])), { 111: 7, 222: 2 });
  await rejeita(e.contarItem({ codigo: '111', delta: 3, usuario: 'ana' }), 'DADO_INVALIDO');
  const r = await e.aplicarContagem('ana');
  assert.equal(r.ajustes, 1);
  assert.equal(r.contados, 2);
  assert.equal(await saldo(e, '111'), 7);
  assert.equal((await e.contagemAtual()).length, 0);
  const [inv] = await e.listarMovimentacoes({ tipo: 'inventario' });
  assert.equal(inv.quantidade, -3);
});

test('produto: SKU repetido, código de kit e exclusão de produto em kit', async () => {
  const e = await novo();
  await rejeita(e.criarProduto({ ean: '444', nome: 'Outro', sku: 'masc-1' }, 'ana'), 'SKU_EXISTE');
  await rejeita(e.criarProduto({ ean: '111', nome: 'Repetido' }, 'ana'), 'EAN_EXISTE');
  await rejeita(e.criarProduto({ ean: 'KIT-A', nome: 'Conflito' }, 'ana'), 'CODIGO_EM_USO');
  await rejeita(e.excluirProduto('111'), 'PRODUTO_EM_KIT');
  await e.atualizarProduto('333', { nome: 'Máscara 2', sku: 'MASC-1', estoque_minimo: 1, saldo: 8, preco_custo: '12,50' }, 'ana');
  const p = (await e.listarProdutos(true)).find((x) => x.ean === '333');
  assert.deepEqual([p.nome, p.saldo, p.preco_custo_centavos, p.valor_estoque_centavos], ['Máscara 2', 8, 1250, 10000]);
  await e.excluirKit('kit-a');
  await e.excluirProduto('111');
  assert.equal((await e.listarProdutos()).length, 2);
});

test('resumo: valor do estoque e alertas do dia', async () => {
  const e = await novo();
  await e.atualizarProduto('111', { nome: 'Shampoo', estoque_minimo: 3, preco_custo: '10,00' }, 'ana');
  await e.movimentar({ tipo: 'saida', codigo: '111', quantidade: 7, usuario: 'ana' });
  await e.movimentar({ tipo: 'saida', codigo: '222', quantidade: 2, usuario: 'ana' });
  const r = await e.resumoEstoque(true);
  assert.equal(r.valor_total_custo_centavos, 3000);
  assert.deepEqual(r.alertas_hoje.map((x) => [x.ean, x.alerta]), [['222', 'zerado'], ['111', 'baixo']]);
  assert.equal('valor_total_custo_centavos' in (await e.resumoEstoque(false)), false);
});

test('ranking conta saídas, desconta estornos e agrupa por dia no fuso de Brasília', async () => {
  const e = await novo();
  const a = await e.movimentar({ tipo: 'saida', codigo: '111', quantidade: 3, usuario: 'ana' });
  await e.movimentar({ tipo: 'saida', codigo: '333', quantidade: 1, usuario: 'ana' });
  await e.estornar(a.movimentacao, 'erro', 'ana');
  const r = await e.ranking('mes', true);
  assert.equal(r.unidades, 1);
  assert.equal(r.produtos[0].ean, '333');
  const hoje = new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 10);
  assert.deepEqual(r.por_dia, [{ dia: hoje, unidades: 1 }]);
});

test('fuso: o dia começa à meia-noite de Brasília, não à meia-noite UTC', () => {
  // 15/10/2026 01:30 UTC = 14/10/2026 22:30 em Brasília
  const agora = Date.UTC(2026, 9, 15, 1, 30);
  assert.equal(new Date(inicioDoDia(agora, -180)).toISOString(), '2026-10-14T03:00:00.000Z');
  const s = periodosRanking('semana', agora, -180); // 14/10/2026 é quarta: semana começa segunda 12/10
  assert.equal(new Date(s.inicio).toISOString(), '2026-10-12T03:00:00.000Z');
  const m = periodosRanking('mes', agora, -180);
  assert.equal(new Date(m.inicio).toISOString(), '2026-10-01T03:00:00.000Z');
});

test('histórico filtra por tipo, data e texto', async () => {
  const e = await novo();
  await e.movimentar({ tipo: 'saida', codigo: '111', quantidade: 1, referencia: 'Shopee #9', usuario: 'ana' });
  assert.ok((await e.listarMovimentacoes({ tipo: 'saida' })).every((m) => m.tipo === 'saida'));
  assert.equal((await e.listarMovimentacoes({ busca: 'shopee' })).length, 1);
  assert.equal((await e.listarMovimentacoes({ desde: Date.now() + 60_000 })).length, 0);
  await rejeita(e.listarMovimentacoes({ tipo: 'outro' }), 'DADO_INVALIDO');
});

test('ranking dos últimos 7 e 30 dias: janela corrida com hoje incluído', async () => {
  const agora = Date.UTC(2026, 11, 15, 15, 0, 0); // 15/12/2026 12:00 em Brasília
  const s = periodosRanking('7d', agora, -180);
  assert.equal(new Date(s.inicio).toISOString(), '2026-12-09T03:00:00.000Z'); // 09/12 00:00 Brasília
  assert.equal(s.anteriorInicio, s.inicio - 7 * 86_400_000);
  const t = periodosRanking('30d', agora, -180);
  assert.equal(new Date(t.inicio).toISOString(), '2026-11-16T03:00:00.000Z'); // 16/11 00:00 Brasília
  assert.equal(t.anteriorInicio, t.inicio - 30 * 86_400_000);
  assert.ok(t.anteriorFim <= t.inicio);
  const db = d1Simulado();
  const e = criarEstoque(db);
  await e.criarProduto({ ean: '1', nome: 'A', saldo: 50 }, 'ana');
  await e.movimentar({ tipo: 'saida', codigo: '1', quantidade: 3, usuario: 'ana' });
  for (const per of ['7d', '30d']) assert.equal((await e.ranking(per)).unidades, 3);
  await assert.rejects(e.ranking('15d'), (x) => x.codigo === 'DADO_INVALIDO');
});

test('ranking: totais contam todos os produtos, não só os 100 da lista', async () => {
  const db = d1Simulado();
  const e = criarEstoque(db);
  for (let i = 1; i <= 105; i++) {
    await e.criarProduto({ ean: String(1000 + i), nome: 'P' + i, saldo: 5, preco_custo: '1,00' }, 'ana');
    await e.movimentar({ tipo: 'saida', codigo: String(1000 + i), quantidade: 1, usuario: 'ana' });
  }
  const r = await e.ranking('30d', true);
  assert.equal(r.produtos.length, 100);
  assert.equal(r.produtos_vendidos, 105);
  assert.equal(r.unidades, 105);
  assert.equal(r.valor_total_custo_centavos, 105 * 100);
  assert.equal((await e.ranking('30d', false)).valor_total_custo_centavos, undefined);
});

test('semana passada e mês passado: períodos fechados', () => {
  const agora = Date.UTC(2026, 11, 15, 15, 0, 0); // terça 15/12/2026, 12:00 em Brasília
  const s = periodosRanking('semana-passada', agora, -180);
  assert.equal(new Date(s.inicio).toISOString(), '2026-12-07T03:00:00.000Z'); // segunda 07/12 00:00
  assert.equal(new Date(s.fim).toISOString(), '2026-12-14T03:00:00.000Z');    // segunda 14/12 00:00
  assert.equal(s.anteriorFim, s.inicio);
  assert.equal(new Date(s.anteriorInicio).toISOString(), '2026-11-30T03:00:00.000Z');
  const m = periodosRanking('mes-passado', agora, -180);
  assert.equal(new Date(m.inicio).toISOString(), '2026-11-01T03:00:00.000Z');
  assert.equal(new Date(m.fim).toISOString(), '2026-12-01T03:00:00.000Z');
  assert.equal(new Date(m.anteriorInicio).toISOString(), '2026-10-01T03:00:00.000Z');
});
