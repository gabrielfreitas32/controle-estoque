// Produto zerado: lembra de pausar os anúncios nas lojas e, quando o estoque volta, de reativar.
// Entra na lista o produto com saldo zero que vendeu nos últimos 90 dias (ou que tem estoque mínimo):
// produto parado que zerou há meses não é alerta. Kits que usam o produto aparecem junto, porque também não fecham.
import { invalido } from './erros.js';

const DIA = 86_400_000;
// Mais vendidos (curva A) acabando: aviso com 10 ou menos, urgente com 5 ou menos.
export const LIMITE_ATENCAO = 10;
export const LIMITE_URGENTE = 5;

export function criarAlertas(db) {
  const st = (sql, ...a) => db.prepare(sql).bind(...a);
  const todos = async (sql, ...a) => (await st(sql, ...a).all()).results;

  // Atualiza a tabela de alertas com o estoque de agora.
  async function sincronizar(agora) {
    const ini90 = agora - 90 * DIA;
    const zerados = await todos(`SELECT p.ean,
        (SELECT MAX(m.criado_em) FROM movimentacoes m WHERE m.produto_ean = p.ean AND m.saldo_apos <= 0) AS zerou
      FROM produtos p
      WHERE p.saldo <= 0 AND (p.estoque_minimo > 0 OR EXISTS (SELECT 1 FROM movimentacoes m
        WHERE m.produto_ean = p.ean AND m.tipo = 'saida' AND m.estornado_por IS NULL AND m.criado_em >= ?))`, ini90);
    const cmds = zerados.map((z) => st(`INSERT INTO alertas_zerados (ean, zerou_em) VALUES (?, ?)
      ON CONFLICT (ean) DO UPDATE SET voltou_em = NULL`, z.ean, z.zerou ?? agora));
    // Voltou a ter estoque: se os anúncios foram pausados, fica para reativar; se não, o alerta some.
    cmds.push(st(`DELETE FROM alertas_zerados WHERE pausado_em IS NULL
      AND ean IN (SELECT ean FROM produtos WHERE saldo > 0)`));
    cmds.push(st(`UPDATE alertas_zerados SET voltou_em = ? WHERE pausado_em IS NOT NULL AND voltou_em IS NULL
      AND ean IN (SELECT ean FROM produtos WHERE saldo > 0)`, agora));
    // Produto apagado do cadastro: sai da lista.
    cmds.push(st('DELETE FROM alertas_zerados WHERE ean NOT IN (SELECT ean FROM produtos)'));
    await db.batch(cmds);
  }

  return {
    // itensReposicao: os itens da Reposição (com curva ABC e média de venda), para o aviso dos mais vendidos acabando.
    async listar(agora = Date.now(), itensReposicao = []) {
      await sincronizar(agora);
      const linhas = await todos(`SELECT a.*, p.nome, p.sku, p.saldo, p.fornecedor, p.localizacao,
          (SELECT COALESCE(SUM(-m.quantidade), 0) FROM movimentacoes m WHERE m.produto_ean = p.ean AND m.tipo = 'saida'
             AND m.estornado_por IS NULL AND m.criado_em >= ?) AS vendidos_30
        FROM alertas_zerados a JOIN produtos p ON p.ean = a.ean
        ORDER BY a.zerou_em DESC`, agora - 30 * DIA);
      // Kits que levam cada produto, e SKUs de anúncio ligados a ele (direto ou pelo kit) na conferência de pedidos.
      const kits = await todos(`SELECT ki.produto_ean AS ean, k.codigo, k.nome FROM kit_itens ki JOIN kits k ON k.codigo = ki.kit_codigo`);
      const vinc = await todos("SELECT chave, tipo, alvo FROM vinculos WHERE tipo IN ('produto','kit')");
      const kitsDe = {};
      for (const k of kits) (kitsDe[k.ean] ||= []).push({ codigo: k.codigo, nome: k.nome });
      const anunciosDe = (ean) => {
        const alvos = new Set([ean, ...(kitsDe[ean] || []).map((k) => k.codigo)]);
        return [...new Set(vinc.filter((v) => alvos.has(v.alvo)).map((v) => v.chave.split('|')[0]))];
      };
      const item = (l) => ({
        ean: l.ean, nome: l.nome, sku: l.sku || '', saldo: l.saldo, fornecedor: l.fornecedor || '', localizacao: l.localizacao || '',
        vendidos_30: l.vendidos_30, zerou_em: l.zerou_em, pausado_em: l.pausado_em, pausado_por: l.pausado_por, voltou_em: l.voltou_em,
        kits: kitsDe[l.ean] || [], anuncios: anunciosDe(l.ean),
      });
      const zerados = linhas.filter((l) => l.voltou_em === null).map(item);
      const voltaram = linhas.filter((l) => l.voltou_em !== null).map(item);

      // Kits com alguma peça faltando, mas sem peça zerada (ex.: o kit leva 2 e só tem 1).
      const curtos = await todos(`SELECT k.codigo, k.nome, p.nome AS produto, p.saldo, ki.quantidade
        FROM kits k JOIN kit_itens ki ON ki.kit_codigo = k.codigo JOIN produtos p ON p.ean = ki.produto_ean
        WHERE p.saldo > 0 AND p.saldo < ki.quantidade`);
      const kitsIncompletos = Object.values(curtos.reduce((acc, c) => {
        (acc[c.codigo] ||= { codigo: c.codigo, nome: c.nome, faltando: [] }).faltando.push({ nome: c.produto, saldo: c.saldo, precisa: c.quantidade });
        return acc;
      }, {}));

      const acabando = itensReposicao
        .filter((i) => i.curva === 'A' && i.saldo > 0 && i.saldo <= LIMITE_ATENCAO)
        .map((i) => ({
          ean: i.ean, nome: i.nome, sku: i.sku || '', saldo: i.saldo, media_dia: i.media_dia, dias_restantes: i.dias_restantes,
          vendidos_30: i.vendidos_periodo, a_caminho: i.a_caminho || 0, nivel: i.saldo <= LIMITE_URGENTE ? 'urgente' : 'atencao', kits: kitsDe[i.ean] || [],
        }))
        .sort((a, b) => a.saldo - b.saldo || (b.media_dia || 0) - (a.media_dia || 0));

      return {
        zerados, voltaram, kits_incompletos: kitsIncompletos, acabando,
        curva_a: itensReposicao.filter((i) => i.curva === 'A').map((i) => i.ean),
        limites: { atencao: LIMITE_ATENCAO, urgente: LIMITE_URGENTE },
        pendentes: zerados.filter((z) => !z.pausado_em).length + voltaram.length + acabando.filter((a) => a.nivel === 'urgente').length,
      };
    },

    // "Já pausei os anúncios" / "Já reativei" / desfazer o "já pausei".
    async marcar(ean, acao, usuario, agora = Date.now()) {
      if (acao === 'pausado') {
        const r = await st('UPDATE alertas_zerados SET pausado_em = ?, pausado_por = ? WHERE ean = ? AND pausado_em IS NULL', agora, usuario, ean).run();
        if (!r.meta.changes) throw invalido('Esse produto não está na lista de zerados.');
      } else if (acao === 'reativado') {
        const r = await st('DELETE FROM alertas_zerados WHERE ean = ? AND voltou_em IS NOT NULL', ean).run();
        if (!r.meta.changes) throw invalido('Esse produto não está na lista para reativar.');
      } else if (acao === 'desfazer') {
        await st("UPDATE alertas_zerados SET pausado_em = NULL, pausado_por = '' WHERE ean = ? AND voltou_em IS NULL", ean).run();
      } else throw invalido('Ação desconhecida.');
      return { ok: true };
    },
  };
}
