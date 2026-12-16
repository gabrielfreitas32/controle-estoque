import test from 'node:test';
import assert from 'node:assert/strict';
import { d1Simulado } from './d1-simulado.js';
import { garantirEsquema } from '../src/estoque.js';
import { criarTaxas, validarTaxas } from '../src/taxas.js';

const base = () => ({
  shopee: [{ ate: 7999, pct: 20, fixo: 450 }, { ate: 9999, pct: 14, fixo: 1600 }, { ate: 99999999, pct: 14, fixo: 2600 }],
  tiktok: [{ ate: 4999, pct: 10, fixo: 400 }, { ate: 99999999, pct: 6, fixo: 600 }],
  tiktokFrete: { pct: 6, teto: 5000 },
  mlAte: [7899, 99999999],
  mlEnvio: [['Até 300 g', [565, 1295]], ['300 a 500 g', [595, 1385]]],
  conferidas_em: '2026-12-16',
  ajustes: { imposto: 6, insumos: 1, lucro: 20, mlTipo: 'classico', mlClassico: 14, mlPremium: 19, ttFrete: true, ttAfiliado: 5, peso: 1, pesos: { 7891: 0 } },
});

test('salva e lê a tabela de taxas (vale para todos os aparelhos)', async () => {
  const db = d1Simulado();
  await garantirEsquema(db);
  const t = criarTaxas(db);
  assert.equal((await t.ler()).taxas, null);
  await t.salvar(base(), 'ana');
  const r = await t.ler();
  assert.equal(r.usuario, 'ana');
  assert.equal(r.taxas.ajustes.ttAfiliado, 5);
  assert.equal(r.taxas.shopee[2].ate, 99999999);
  const outra = base(); outra.shopee[0].fixo = 500;
  await t.salvar(outra, 'bia');
  assert.equal((await t.ler()).taxas.shopee[0].fixo, 500);
});

test('recusa tabela errada', () => {
  const x = base(); x.shopee[1].ate = 5000; // faixa fora de ordem
  assert.throws(() => validarTaxas(x), /Shopee/);
  const y = base(); y.mlEnvio[0][1] = [1];
  assert.throws(() => validarTaxas(y), /envio/);
  const z = base(); z.tiktok[0].pct = 90;
  assert.throws(() => validarTaxas(z), /porcentagem/);
  assert.throws(() => validarTaxas({ ...base(), mlAte: null }));
});
