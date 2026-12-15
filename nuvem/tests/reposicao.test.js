import test from 'node:test';
import assert from 'node:assert/strict';
import { d1Simulado } from './d1-simulado.js';
import { criarEstoque, garantirEsquema } from '../src/estoque.js';

const DIA = 86_400_000;
const AGORA = Date.UTC(2026, 11, 14, 15, 0, 0);

// Monta um banco com 60 dias de histórico, gravando as datas direto (como se as vendas tivessem acontecido no passado).
async function cenario() {
  const db = d1Simulado();
  const e = criarEstoque(db);
  const criar = (ean, nome, saldo, custo, extra = {}) => e.criarProduto({ ean, nome, saldo, preco_custo: custo, ...extra }, 'ana');
  await criar('1', 'Shampoo campeão', 40, '20,00', { fornecedor: 'Marca X' }); // vende 2/dia
  await criar('2', 'Máscara média', 30, '10,00', { fornecedor: 'Marca X' });  // vende 0,5/dia
  await criar('3', 'Perfume parado', 12, '50,00', { fornecedor: 'Perfumaria Y' }); // nunca vende
  await criar('4', 'Creme zerado', 6, '5,00');                                 // vendeu tudo há 40 dias
  await criar('5', 'Sem custo', 50, '');                                       // vende, mas sem custo
  db.sqlite.exec(`UPDATE produtos SET criado_em = ${AGORA - 60 * DIA}`);
  db.sqlite.exec(`UPDATE movimentacoes SET criado_em = ${AGORA - 60 * DIA}`);
  const vender = async (ean, qtd, diasAtras) => {
    await e.movimentar({ tipo: 'saida', codigo: ean, quantidade: qtd, usuario: 'ana' });
    db.sqlite.exec(`UPDATE movimentacoes SET criado_em = ${AGORA - diasAtras * DIA} WHERE id = (SELECT MAX(id) FROM movimentacoes)`);
  };
  for (let d = 1; d <= 15; d++) await vender('1', 2, d);   // 30 un. nos últimos 15 dias → saldo 10
  for (let d = 2; d <= 30; d += 2) await vender('2', 1, d); // 15 un. em 30 dias → saldo 15
  await vender('4', 6, 40);                                 // saldo 0
  await vender('5', 3, 5);                                  // 3 un. → saldo 47
  return { db, e };
}
const item = (r, ean) => r.itens.find((i) => i.ean === ean);

test('garantirEsquema não falha quando a coluna fornecedor já existe', async () => {
  const db = d1Simulado();
  await garantirEsquema(db);
  await garantirEsquema(db);
});

test('média diária, dias restantes e sugestão de compra', async () => {
  const { e } = await cenario();
  const r = await e.reposicao({ janela: 30, cobertura: 30, alerta: 15 }, true, AGORA);
  const s = item(r, '1');
  assert.equal(s.vendidos_periodo, 30);
  assert.equal(s.media_dia, 1);          // 30 un. / 30 dias
  assert.equal(s.saldo, 10);
  assert.equal(s.dias_restantes, 10);
  assert.equal(s.status, 'repor');
  assert.equal(s.sugestao, 20);          // precisa de 30 para 30 dias, tem 10
  const m = item(r, '2');
  assert.equal(m.media_dia, 0.5);
  assert.equal(m.dias_restantes, 30);
  assert.equal(m.status, 'ok');
  assert.equal(m.sugestao, 0);
});

test('zerado usa a média de 90 dias quando não vendeu no período', async () => {
  const { e } = await cenario();
  const r = await e.reposicao({ janela: 30, cobertura: 30 }, true, AGORA);
  const z = item(r, '4');
  assert.equal(z.status, 'zerado');
  assert.ok(z.sugestao > 0, 'deve sugerir compra para o zerado que vendia');
});

test('produto parado: sem venda há 60 dias, sem sugestão de compra e com valor parado', async () => {
  const { e } = await cenario();
  const r = await e.reposicao({ parado: 60 }, true, AGORA);
  const p = item(r, '3');
  assert.equal(p.status, 'parado');
  assert.equal(p.sugestao, 0);
  assert.equal(r.resumo.valor_parado_centavos, 12 * 5000);
});

test('curva ABC pelo valor de custo vendido; sem custo fica sem curva', async () => {
  const { e } = await cenario();
  const r = await e.reposicao({}, true, AGORA);
  assert.equal(item(r, '1').curva, 'A');
  assert.equal(item(r, '3').curva, null);
  assert.equal(item(r, '5').curva, null);
  assert.equal(r.resumo.vendidos_sem_custo, 1);
  const total = ['A', 'B', 'C'].reduce((s, k) => s + r.resumo.abc[k].produtos, 0);
  assert.equal(total, 3); // shampoo, máscara e creme
});

test('operador não recebe custos', async () => {
  const { e } = await cenario();
  const r = await e.reposicao({}, false, AGORA);
  assert.equal(r.resumo.valor_parado_centavos, undefined);
  assert.equal(item(r, '1').preco_custo_centavos, undefined);
});

test('estoque mínimo entra no alerta e na sugestão', async () => {
  const { e } = await cenario();
  await e.atualizarProduto('2', { nome: 'Máscara média', estoque_minimo: 20 }, 'ana');
  const r = await e.reposicao({}, true, AGORA);
  const m = item(r, '2');
  assert.equal(m.status, 'repor');
  assert.equal(m.sugestao, 5);
  assert.equal(m.fornecedor, 'Marca X', 'editar sem mandar fornecedor mantém o atual');
});

test('fornecedor em lote', async () => {
  const { e } = await cenario();
  const r = await e.definirFornecedor(['4', '5', '5'], '  Distribuidora   Z ');
  assert.equal(r.atualizados, 2);
  assert.equal(r.fornecedor, 'Distribuidora Z');
  const ps = await e.listarProdutos();
  assert.equal(ps.find((p) => p.ean === '4').fornecedor, 'Distribuidora Z');
  await assert.rejects(e.definirFornecedor([], 'X'), (x) => x.codigo === 'DADO_INVALIDO');
});

test('saída estornada não conta como venda', async () => {
  const { e } = await cenario();
  const antes = item(await e.reposicao({}, true, AGORA), '5').vendidos_90;
  const s = await e.movimentar({ tipo: 'saida', codigo: '5', quantidade: 4, usuario: 'ana' });
  await e.estornar(s.movimentacao, 'bipei errado', 'ana');
  const depois = item(await e.reposicao({}, true, Date.now() + 1000), '5').vendidos_90;
  assert.equal(depois, antes);
});
