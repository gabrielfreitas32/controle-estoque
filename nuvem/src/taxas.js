// Tabela de taxas dos marketplaces e ajustes da tela Preços, guardada no servidor para valer em todos os aparelhos.
// Quando a Shopee, o TikTok ou o Mercado Livre mudarem as taxas, um administrador altera na tela Preços.
import { invalido } from './erros.js';

const CHAVE = 'taxas';
const SEM_LIMITE = 99999999;
const inteiro = (v, min, max, nome) => {
  const n = Number(v);
  if (!Number.isInteger(n) || n < min || n > max) throw invalido(`${nome}: valor inválido.`);
  return n;
};
const pct = (v, nome) => {
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0 || n > 60) throw invalido(`${nome}: porcentagem inválida (0 a 60).`);
  return Math.round(n * 100) / 100;
};

// Faixas de preço: "ate" crescente (centavos), a última sem limite.
function faixas(lista, nome) {
  if (!Array.isArray(lista) || !lista.length || lista.length > 12) throw invalido(`${nome}: faixas inválidas.`);
  let ant = 0;
  return lista.map((f, i) => {
    const ate = i === lista.length - 1 ? SEM_LIMITE : inteiro(f.ate, ant + 1, SEM_LIMITE - 1, `${nome}, faixa ${i + 1}`);
    ant = ate;
    return { ate, pct: pct(f.pct, `${nome}, faixa ${i + 1}`), fixo: inteiro(f.fixo, 0, 100000, `${nome}, faixa ${i + 1}`) };
  });
}

export function validarTaxas(t) {
  if (!t || typeof t !== 'object') throw invalido('Tabela de taxas inválida.');
  if (!Array.isArray(t.mlAte)) throw invalido('Mercado Livre: faixas inválidas.');
  const mlAte = faixas(t.mlAte.map((ate) => ({ ate, pct: 0, fixo: 0 })), 'Mercado Livre').map((f) => f.ate);
  if (!Array.isArray(t.mlEnvio) || !t.mlEnvio.length || t.mlEnvio.length > 10) throw invalido('Mercado Livre: tabela de envio inválida.');
  const mlEnvio = t.mlEnvio.map(([nome, vals], i) => {
    if (!Array.isArray(vals) || vals.length !== mlAte.length) throw invalido(`Mercado Livre: a linha ${i + 1} do envio precisa de ${mlAte.length} valores.`);
    return [String(nome || '').trim().slice(0, 30) || `Peso ${i + 1}`, vals.map((v, j) => inteiro(v, 0, 100000, `Envio ${i + 1}, coluna ${j + 1}`))];
  });
  const a = t.ajustes || {};
  return {
    shopee: faixas(t.shopee, 'Shopee'),
    tiktok: faixas(t.tiktok, 'TikTok'),
    tiktokFrete: { pct: pct(t.tiktokFrete?.pct, 'Frete TikTok'), teto: inteiro(t.tiktokFrete?.teto, 0, 1000000, 'Teto do frete TikTok') },
    mlAte,
    mlEnvio,
    conferidas_em: /^\d{4}-\d{2}-\d{2}$/.test(t.conferidas_em || '') ? t.conferidas_em : new Date().toISOString().slice(0, 10),
    ajustes: {
      imposto: pct(a.imposto, 'Imposto'),
      insumos: Math.round(Math.min(1000, Math.max(0, Number(a.insumos) || 0)) * 100) / 100,
      lucro: Math.min(1000, Math.max(0, Number(a.lucro) || 0)),
      mlTipo: a.mlTipo === 'premium' ? 'premium' : 'classico',
      mlClassico: pct(a.mlClassico, 'Comissão ML Clássico'),
      mlPremium: pct(a.mlPremium, 'Comissão ML Premium'),
      ttFrete: !!a.ttFrete,
      ttAfiliado: pct(a.ttAfiliado ?? 0, 'Afiliado TikTok'),
      peso: inteiro(a.peso ?? 0, 0, mlEnvio.length - 1, 'Peso padrão'),
      pesos: Object.fromEntries(Object.entries(a.pesos || {}).filter(([e, v]) => /^[\w-]{1,40}$/.test(e) && Number.isInteger(v) && v >= 0 && v < mlEnvio.length).slice(0, 5000)),
    },
  };
}

export function criarTaxas(db) {
  return {
    async ler() {
      const r = await db.prepare('SELECT valor, usuario, atualizado_em FROM configuracoes WHERE chave = ?').bind(CHAVE).first();
      if (!r) return { taxas: null };
      return { taxas: JSON.parse(r.valor), usuario: r.usuario, atualizado_em: r.atualizado_em };
    },
    async salvar(dados, usuario, agora = Date.now()) {
      const t = validarTaxas(dados);
      const json = JSON.stringify(t);
      if (json.length > 200000) throw invalido('Tabela grande demais.');
      await db.prepare('INSERT INTO configuracoes (chave, valor, usuario, atualizado_em) VALUES (?, ?, ?, ?) ON CONFLICT (chave) DO UPDATE SET valor = excluded.valor, usuario = excluded.usuario, atualizado_em = excluded.atualizado_em')
        .bind(CHAVE, json, usuario || '', agora).run();
      return { taxas: t, usuario, atualizado_em: agora };
    },
  };
}
