// Regras de negócio do estoque na nuvem (Cloudflare D1). Mesmas regras e respostas do servidor local.
// O D1 não tem transação aberta: cada operação que grava vira um "lote" (batch), que grava tudo ou nada.
// Saldo negativo é impedido pelo próprio banco (CHECK saldo >= 0): se faltar estoque, o lote inteiro é desfeito.
import { ErroNegocio, invalido } from './erros.js';
import { ESQUEMA_PEDIDOS } from './esquema-pedidos.js';
import { COLUNAS_NOTAS } from './notas.js';
import { inicioDoDia, periodosRanking } from './hora.js';

export const JANELA_DESFAZER_MS = 2 * 60_000; // o operador pode desfazer o próprio bipe por até 2 minutos

const texto = (v) => String(v ?? '').trim();

function inteiro(valor, rotulo, minimo = 0) {
  const n = typeof valor === 'string' && valor.trim() !== '' ? Number(valor) : valor;
  if (!Number.isInteger(n) || n < minimo) throw invalido(`${rotulo} deve ser um número inteiro maior ou igual a ${minimo}.`);
  if (n > 1_000_000) throw invalido(`${rotulo} é grande demais.`);
  return n;
}

// Valores em reais viram centavos inteiros: aceita 12,5  12.50  "1.234,56"  "R$ 12,50".
function centavos(valor, rotulo = 'Preço de custo') {
  if (valor === undefined || valor === null || valor === '') return 0;
  let t = typeof valor === 'number' ? String(valor) : String(valor).replace(/R\$|\s/g, '');
  if (t.includes(',')) t = t.replace(/\./g, '').replace(',', '.');
  if (!/^\d+(\.\d{1,2})?$/.test(t)) throw invalido(`${rotulo} inválido. Use o formato 12,50.`);
  const c = Math.round(Number(t) * 100);
  if (c > 100_000_000) throw invalido(`${rotulo} é grande demais.`);
  return c;
}

// Fornecedor ou marca de quem se compra o produto (agrupa o pedido de compra). Texto livre, curto.
function fornecedorValido(v) {
  const t = texto(v).replace(/\s+/g, ' ');
  if (t.length > 80) throw invalido('O nome do fornecedor é longo demais (máximo 80 caracteres).');
  return t;
}

// Coluna criada depois da primeira versão do banco: o servidor a adiciona sozinho (uma vez por processo).
let esquemaConferido = false;
export async function garantirEsquema(db) {
  if (esquemaConferido) return;
  try {
    await db.prepare("ALTER TABLE produtos ADD COLUMN fornecedor TEXT NOT NULL DEFAULT ''").run();
  } catch (e) {
    if (!/duplicate column/i.test(String(e && e.message))) throw e;
  }
  // Tabelas da conferência de pedidos (o publicar também cria; aqui é garantia para quem só atualizou o código).
  await db.batch(ESQUEMA_PEDIDOS.map((c) => db.prepare(c)));
  // Colunas novas das notas (nota a caminho): ignora as que já existem.
  for (const c of COLUNAS_NOTAS) {
    try { await db.prepare(c).run(); } catch (e) { if (!/duplicate column/i.test(String(e && e.message))) throw e; }
  }
  esquemaConferido = true;
}

const DIA = 86_400_000;

const alerta = (p) => (p.saldo <= 0 ? 'zerado' : p.estoque_minimo > 0 && p.saldo <= p.estoque_minimo ? 'baixo' : '');
const paraProduto = (p, comCusto = false) => ({
  ean: p.ean, nome: p.nome, sku: p.sku || '', localizacao: p.localizacao,
  estoque_minimo: p.estoque_minimo, saldo: p.saldo, criado_em: p.criado_em, fornecedor: p.fornecedor || '',
  ...(comCusto ? { preco_custo_centavos: p.preco_custo_centavos, valor_estoque_centavos: p.preco_custo_centavos * p.saldo } : {}),
});
const resumo = (p) => ({ ean: p.ean, nome: p.nome, saldo: p.saldo, estoque_minimo: p.estoque_minimo, alerta: alerta(p) });

const violouSaldo = (e) => /CHECK constraint failed/i.test(String(e && e.message));
const violouUnico = (e, coluna) => new RegExp(`UNIQUE constraint failed: ${coluna}`, 'i').test(String(e && e.message));

export function criarEstoque(db, { fuso = -180 } = {}) {
  const st = (sql, ...a) => db.prepare(sql).bind(...a);
  const um = (sql, ...a) => st(sql, ...a).first();
  const todos = async (sql, ...a) => (await st(sql, ...a).all()).results;

  const produto = (ean) => um('SELECT * FROM produtos WHERE ean = ?', ean);
  const localizar = async (codigo) => (await produto(codigo)) || um('SELECT * FROM produtos WHERE sku = ?', codigo);
  const kit = (codigo) => um('SELECT * FROM kits WHERE codigo = ?', codigo);

  // Os dois comandos que alteram saldo e registram o histórico (sempre juntos, no mesmo lote).
  const aplicar = (ean, delta, tipo, referencia, observacao, usuario, grupo = null, estornoDe = null) => [
    st('UPDATE produtos SET saldo = saldo + ? WHERE ean = ?', delta, ean),
    st(`INSERT INTO movimentacoes (produto_ean, produto_nome, tipo, quantidade, saldo_apos, referencia, observacao, usuario, criado_em, grupo, estorno_de)
        SELECT ean, nome, ?, ?, saldo, ?, ?, ?, ?, ?, ? FROM produtos WHERE ean = ?`,
    tipo, delta, referencia || '', observacao || '', usuario || '', Date.now(), grupo, estornoDe, ean),
  ];

  // Executa o lote; se faltou saldo em algum produto, nada é gravado e o erro diz qual produto.
  async function lote(stmts, eansParaMensagem = []) {
    try {
      return await db.batch(stmts);
    } catch (e) {
      if (violouSaldo(e)) {
        for (const ean of eansParaMensagem) {
          const p = await produto(ean);
          if (p) throw new ErroNegocio(`Sem saldo: ${p.nome} (saldo ${p.saldo})`, { status: 409, codigo: 'SEM_SALDO' });
        }
        throw new ErroNegocio('Sem saldo para essa operação.', { status: 409, codigo: 'SEM_SALDO' });
      }
      throw e;
    }
  }

  async function garantirCodigoLivreParaProduto(ean, sku, eanAtual) {
    if (await kit(ean.toUpperCase())) throw new ErroNegocio('Esse EAN coincide com o código de um kit.', { status: 409, codigo: 'CODIGO_EM_USO' });
    if (sku && await kit(sku.toUpperCase())) throw new ErroNegocio('Esse SKU coincide com o código de um kit.', { status: 409, codigo: 'CODIGO_EM_USO' });
    const outro = sku && await um('SELECT ean FROM produtos WHERE sku = ?', sku);
    if (outro && outro.ean !== eanAtual) throw new ErroNegocio('Esse SKU já pertence a outro produto.', { status: 409, codigo: 'SKU_EXISTE' });
  }

  const estoque = {
    // ---------- Movimentações (bipar) ----------
    async movimentar({ tipo, codigo, quantidade, referencia, usuario, idCliente }) {
      if (tipo !== 'entrada' && tipo !== 'saida') throw invalido('Tipo deve ser "entrada" ou "saida".');
      const qtd = inteiro(quantidade, 'Quantidade', 1);
      codigo = texto(codigo);
      if (!codigo) throw invalido('Informe o EAN ou o código do kit.');
      referencia = texto(referencia).slice(0, 80);
      idCliente = texto(idCliente).slice(0, 64);

      // Bipe reenviado (ex.: guardado sem internet): devolve a mesma resposta, sem contar de novo.
      const repetido = async () => {
        const ja = await um('SELECT resposta FROM bipes_recebidos WHERE id_cliente = ?', idCliente);
        if (!ja) return null;
        return ja.resposta ? { ...JSON.parse(ja.resposta), repetido: true } : { repetido: true, produtos: [], mensagem: 'Bipe já registrado.' };
      };
      if (idCliente) { const r = await repetido(); if (r) return r; }
      // A marca do bipe entra no mesmo lote: se o mesmo bipe chegar duas vezes ao mesmo tempo, só um grava.
      const marca = idCliente ? [st('INSERT INTO bipes_recebidos (id_cliente, resposta, criado_em) VALUES (?, ?, ?)', idCliente, '', Date.now())] : [];
      const executar = async (stmts, eans) => {
        try { return await lote([...marca, ...stmts], eans); } catch (e) {
          if (idCliente && violouUnico(e, 'bipes_recebidos')) { const r = await repetido(); if (r) return { repetidoResp: r }; }
          throw e;
        }
      };
      const guardar = async (r) => { if (idCliente) await st('UPDATE bipes_recebidos SET resposta = ? WHERE id_cliente = ?', JSON.stringify(r), idCliente).run(); return r; };

      const k = await kit(codigo.toUpperCase());
      if (k) {
        if (tipo !== 'saida') throw new ErroNegocio('Kit só pode ser usado na saída. Dê entrada nos produtos individuais.', { codigo: 'KIT_SO_SAIDA' });
        const itens = await todos('SELECT i.produto_ean AS ean, i.quantidade AS quantidade, p.nome AS nome, p.saldo AS saldo FROM kit_itens i JOIN produtos p ON p.ean = i.produto_ean WHERE i.kit_codigo = ? ORDER BY p.nome', k.codigo);
        for (const it of itens) {
          const preciso = it.quantidade * qtd;
          if (it.saldo < preciso) throw new ErroNegocio(`Sem saldo para o kit: ${it.nome} (saldo ${it.saldo}, precisa ${preciso})`, { status: 409, codigo: 'SEM_SALDO' });
        }
        const grupo = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
        const stmts = itens.flatMap((it) => aplicar(it.ean, -it.quantidade * qtd, 'saida', referencia, `Kit ${k.codigo}`, usuario, grupo));
        const res = await executar(stmts, itens.map((i) => i.ean));
        if (res.repetidoResp) return res.repetidoResp;
        const primeiraMov = res[marca.length + 1].meta.last_row_id;
        const afetados = await todos(`SELECT * FROM produtos WHERE ean IN (${itens.map(() => '?').join(',')}) ORDER BY nome`, ...itens.map((i) => i.ean));
        return guardar({ alvo: 'kit', movimentacao: primeiraMov, produtos: afetados.map(resumo), mensagem: `Saída do kit ${k.nome} ×${qtd}, baixa em ${afetados.length} produto(s)` });
      }

      const p = await localizar(codigo);
      if (!p) throw new ErroNegocio(`EAN não cadastrado: ${codigo}`, { status: 404, codigo: 'NAO_CADASTRADO' });
      if (tipo === 'saida' && p.saldo < qtd) throw new ErroNegocio(`Sem saldo: ${p.nome} (saldo ${p.saldo})`, { status: 409, codigo: 'SEM_SALDO' });
      const res = await executar(aplicar(p.ean, tipo === 'saida' ? -qtd : qtd, tipo, referencia, '', usuario), [p.ean]);
      if (res.repetidoResp) return res.repetidoResp;
      const novo = await produto(p.ean);
      const aviso = alerta(novo) ? ' ⚠ estoque baixo' : '';
      return guardar({ alvo: 'produto', movimentacao: res[marca.length + 1].meta.last_row_id, produtos: [resumo(novo)], mensagem: `${tipo === 'saida' ? 'Saída' : 'Entrada'}: ${novo.nome} ×${qtd}, saldo ${novo.saldo}${aviso}` });
    },

    // ---------- Produtos ----------
    listarProdutos: async (comCusto = false) => (await todos('SELECT * FROM produtos ORDER BY nome COLLATE NOCASE')).map((p) => paraProduto(p, comCusto)),

    async resumoEstoque(comCusto = false, agora = Date.now()) {
      const t = await um(`SELECT COUNT(*) AS produtos, COALESCE(SUM(saldo), 0) AS unidades,
        COALESCE(SUM(saldo * preco_custo_centavos), 0) AS valor,
        COALESCE(SUM(CASE WHEN preco_custo_centavos = 0 THEN 1 ELSE 0 END), 0) AS sem_custo,
        COALESCE(SUM(CASE WHEN preco_custo_centavos = 0 AND saldo > 0 THEN 1 ELSE 0 END), 0) AS sem_custo_com_saldo,
        COALESCE(SUM(CASE WHEN saldo <= 0 THEN 1 ELSE 0 END), 0) AS zerados,
        COALESCE(SUM(CASE WHEN saldo > 0 AND estoque_minimo > 0 AND saldo <= estoque_minimo THEN 1 ELSE 0 END), 0) AS baixos
        FROM produtos`);
      const r = { produtos: t.produtos, unidades: t.unidades, zerados: t.zerados, baixos: t.baixos };
      r.alertas_hoje = (await todos(`SELECT p.* FROM produtos p
        WHERE (p.saldo <= 0 OR (p.estoque_minimo > 0 AND p.saldo <= p.estoque_minimo))
          AND EXISTS (SELECT 1 FROM movimentacoes m WHERE m.produto_ean = p.ean AND m.criado_em >= ?)
        ORDER BY p.saldo, p.nome COLLATE NOCASE`, inicioDoDia(agora, fuso))).map(resumo);
      if (comCusto) {
        r.valor_total_custo_centavos = t.valor;
        r.produtos_sem_custo = t.sem_custo;
        r.produtos_sem_custo_com_saldo = t.sem_custo_com_saldo;
        r.maiores_valores = (await todos('SELECT ean, nome, saldo, preco_custo_centavos, saldo * preco_custo_centavos AS valor FROM produtos WHERE saldo * preco_custo_centavos > 0 ORDER BY valor DESC LIMIT 5'))
          .map((m) => ({ ean: m.ean, nome: m.nome, saldo: m.saldo, preco_custo_centavos: m.preco_custo_centavos, valor_centavos: m.valor }));
      }
      return r;
    },

    // Ranking de saídas por período, no fuso da empresa. Saídas estornadas não contam.
    async ranking(periodo, comCusto = false, agora = Date.now()) {
      const lim = periodosRanking(periodo, agora, fuso);
      if (!lim) throw invalido('Período inválido. Use hoje, 7d, 30d, semana, mes, semana-passada ou mes-passado.');
      const anterior = await um("SELECT COALESCE(SUM(-quantidade), 0) AS unidades FROM movimentacoes WHERE tipo = 'saida' AND estornado_por IS NULL AND criado_em >= ? AND criado_em < ?", lim.anteriorInicio, lim.anteriorFim);
      const produtos = await todos(`SELECT m.produto_ean AS ean, m.produto_nome AS nome, SUM(-m.quantidade) AS unidades, COALESCE(p.preco_custo_centavos, 0) AS custo
        FROM movimentacoes m LEFT JOIN produtos p ON p.ean = m.produto_ean
        WHERE m.tipo = 'saida' AND m.estornado_por IS NULL AND m.criado_em >= ? AND m.criado_em < ?
        GROUP BY m.produto_ean ORDER BY unidades DESC, nome COLLATE NOCASE LIMIT 100`, lim.inicio, lim.fim);
      // Totais sobre TODAS as saídas do período (a lista acima mostra só os 100 primeiros).
      const tot = await um(`SELECT COALESCE(SUM(-m.quantidade), 0) AS unidades, COUNT(DISTINCT m.produto_ean) AS produtos,
          COALESCE(SUM(-m.quantidade * COALESCE(p.preco_custo_centavos, 0)), 0) AS valor,
          COUNT(DISTINCT CASE WHEN COALESCE(p.preco_custo_centavos, 0) = 0 THEN m.produto_ean END) AS sem_custo
        FROM movimentacoes m LEFT JOIN produtos p ON p.ean = m.produto_ean
        WHERE m.tipo = 'saida' AND m.estornado_por IS NULL AND m.criado_em >= ? AND m.criado_em < ?`, lim.inicio, lim.fim);
      const porDia = await todos(`SELECT strftime('%Y-%m-%d', criado_em / 1000, 'unixepoch', ?) AS dia, SUM(-quantidade) AS unidades
        FROM movimentacoes WHERE tipo = 'saida' AND estornado_por IS NULL AND criado_em >= ? AND criado_em < ? GROUP BY dia ORDER BY dia`,
      `${fuso} minutes`, lim.inicio, lim.fim);
      return {
        periodo: lim.periodo, inicio: lim.inicio, fim: lim.fim,
        unidades: tot.unidades,
        produtos_vendidos: tot.produtos,
        ...(comCusto ? { valor_total_custo_centavos: tot.valor, produtos_sem_custo: tot.sem_custo } : {}),
        anterior: { unidades: anterior.unidades },
        produtos: produtos.map((p) => ({ ean: p.ean, nome: p.nome, unidades: p.unidades, ...(comCusto ? { valor_custo_centavos: p.unidades * p.custo, sem_custo: p.custo === 0 } : {}) })),
        por_dia: porDia,
      };
    },

    async criarProduto(dados, usuario) {
      const ean = texto(dados.ean);
      const nome = texto(dados.nome);
      if (!ean || !nome) throw invalido('Informe EAN e nome.');
      if (ean.length > 60 || nome.length > 200) throw invalido('EAN ou nome grande demais.');
      const sku = texto(dados.sku) || null;
      const minimo = inteiro(dados.estoque_minimo ?? 0, 'Estoque mínimo');
      const saldo = inteiro(dados.saldo ?? 0, 'Saldo');
      const custo = centavos(dados.preco_custo);
      const forn = fornecedorValido(dados.fornecedor);
      if (await produto(ean)) throw new ErroNegocio('Já existe um produto com esse EAN.', { status: 409, codigo: 'EAN_EXISTE' });
      await garantirCodigoLivreParaProduto(ean, sku, null);
      try {
        await lote([
          st('INSERT INTO produtos (ean, nome, sku, localizacao, estoque_minimo, saldo, preco_custo_centavos, criado_em, fornecedor) VALUES (?, ?, ?, ?, ?, 0, ?, ?, ?)', ean, nome, sku, texto(dados.localizacao), minimo, custo, Date.now(), forn),
          ...(saldo > 0 ? aplicar(ean, saldo, 'entrada', '', 'Saldo inicial', usuario) : []),
        ]);
      } catch (e) {
        if (violouUnico(e, 'produtos.ean')) throw new ErroNegocio('Já existe um produto com esse EAN.', { status: 409, codigo: 'EAN_EXISTE' });
        if (violouUnico(e, 'produtos.sku')) throw new ErroNegocio('Esse SKU já pertence a outro produto.', { status: 409, codigo: 'SKU_EXISTE' });
        throw e;
      }
      return paraProduto(await produto(ean), true);
    },

    async atualizarProduto(ean, dados, usuario) {
      const nome = texto(dados.nome);
      if (!nome) throw invalido('Informe o nome do produto.');
      const sku = texto(dados.sku) || null;
      const minimo = inteiro(dados.estoque_minimo ?? 0, 'Estoque mínimo');
      const saldo = dados.saldo === undefined ? undefined : inteiro(dados.saldo, 'Saldo');
      const custoNovo = dados.preco_custo === undefined ? undefined : centavos(dados.preco_custo);
      const p = await produto(ean);
      if (!p) throw new ErroNegocio('Produto não encontrado.', { status: 404, codigo: 'NAO_ENCONTRADO' });
      await garantirCodigoLivreParaProduto(ean, sku, ean);
      const forn = dados.fornecedor === undefined ? (p.fornecedor || '') : fornecedorValido(dados.fornecedor);
      try {
        await lote([
          st('UPDATE produtos SET nome = ?, sku = ?, localizacao = ?, estoque_minimo = ?, preco_custo_centavos = ?, fornecedor = ? WHERE ean = ?', nome, sku, texto(dados.localizacao), minimo, custoNovo ?? p.preco_custo_centavos, forn, ean),
          ...(saldo !== undefined && saldo !== p.saldo ? aplicar(ean, saldo - p.saldo, 'ajuste', '', 'Ajuste manual', usuario) : []),
        ], [ean]);
      } catch (e) {
        if (violouUnico(e, 'produtos.sku')) throw new ErroNegocio('Esse SKU já pertence a outro produto.', { status: 409, codigo: 'SKU_EXISTE' });
        throw e;
      }
      return paraProduto(await produto(ean), true);
    },

    async excluirProduto(ean) {
      if (!await produto(ean)) throw new ErroNegocio('Produto não encontrado.', { status: 404, codigo: 'NAO_ENCONTRADO' });
      const usados = (await todos('SELECT DISTINCT kit_codigo FROM kit_itens WHERE produto_ean = ?', ean)).map((k) => k.kit_codigo);
      if (usados.length) throw new ErroNegocio(`Produto usado nos kits: ${usados.join(', ')}. Remova-o dos kits antes.`, { status: 409, codigo: 'PRODUTO_EM_KIT' });
      await db.batch([st('DELETE FROM contagem_inventario WHERE produto_ean = ?', ean), st('DELETE FROM produtos WHERE ean = ?', ean)]);
      return { ok: true };
    },

    // Define o mesmo fornecedor para vários produtos de uma vez (marcados na tela Reposição).
    async definirFornecedor(eans, fornecedor) {
      if (!Array.isArray(eans) || !eans.length || eans.length > 3000) throw invalido('Marque de 1 a 3000 produtos.');
      const forn = fornecedorValido(fornecedor);
      const lista = [...new Set(eans.map(texto).filter(Boolean))];
      // Um comando por produto: o D1 aceita no máximo 100 valores por comando.
      const res = await db.batch(lista.map((ean) => st('UPDATE produtos SET fornecedor = ? WHERE ean = ?', forn, ean)));
      return { atualizados: res.reduce((n, r) => n + (r.meta?.changes || 0), 0), fornecedor: forn };
    },

    // ---------- Reposição ----------
    // Para cada produto: quanto vende por dia, quantos dias o saldo ainda dura, quanto comprar,
    // curva ABC (pelo valor de custo do que saiu nos últimos 90 dias) e se está parado na prateleira.
    // Só contam saídas não estornadas (venda bipada no envio; saída de kit conta cada componente).
    async reposicao({ janela = 30, cobertura = 30, alerta: alertaDias = 15, parado: paradoDias = 60 } = {}, comCusto = false, agora = Date.now()) {
      janela = inteiro(janela, 'Período de vendas', 7);
      cobertura = inteiro(cobertura, 'Dias de estoque desejados', 1);
      alertaDias = inteiro(alertaDias, 'Dias para alerta', 1);
      paradoDias = inteiro(paradoDias, 'Dias sem venda', 7);
      if (janela > 365 || cobertura > 365 || alertaDias > 365 || paradoDias > 365) throw invalido('Use no máximo 365 dias.');

      const ini90 = agora - 90 * DIA;
      const iniJanela = agora - janela * DIA;
      const produtos = await todos('SELECT * FROM produtos ORDER BY nome COLLATE NOCASE');
      const vendas = await todos(`SELECT produto_ean AS ean,
          COALESCE(SUM(CASE WHEN criado_em >= ? THEN -quantidade ELSE 0 END), 0) AS janela,
          COALESCE(SUM(CASE WHEN criado_em >= ? THEN -quantidade ELSE 0 END), 0) AS v90,
          MAX(criado_em) AS ultima
        FROM movimentacoes WHERE tipo = 'saida' AND estornado_por IS NULL GROUP BY produto_ean`, iniJanela, ini90);
      const porEan = Object.fromEntries(vendas.map((v) => [v.ean, v]));
      // O histórico só existe desde que o sistema começou a ser usado: a média não conta dias antes disso.
      const comeco = (await um('SELECT MIN(criado_em) AS t FROM movimentacoes')).t ?? agora;

      const itens = produtos.map((p) => {
        const v = porEan[p.ean] || { janela: 0, v90: 0, ultima: null };
        const desde = Math.max(p.criado_em || 0, comeco);
        const diasBase = Math.min(janela, Math.max(7, Math.round((agora - desde) / DIA)));
        // Sem venda no período escolhido (ex.: ficou zerado), mas vendeu nos últimos 90 dias: usa a média dos 90.
        const media = v.janela > 0 ? v.janela / diasBase : v.v90 / Math.min(90, Math.max(7, Math.round((agora - desde) / DIA)));
        const diasRestantes = media > 0 ? Math.floor(p.saldo / media) : null;
        const alvo = Math.max(Math.ceil(media * cobertura), p.estoque_minimo);
        const sugestao = Math.max(0, alvo - p.saldo);
        const semMovimentoDesde = v.ultima ?? desde;
        let status = 'ok';
        if (p.saldo <= 0) status = v.v90 > 0 || p.estoque_minimo > 0 ? 'zerado' : 'inativo';
        else if ((diasRestantes !== null && diasRestantes <= alertaDias) || (p.estoque_minimo > 0 && p.saldo <= p.estoque_minimo)) status = 'repor';
        else if (agora - semMovimentoDesde >= paradoDias * DIA) status = 'parado';
        return {
          ean: p.ean, nome: p.nome, sku: p.sku || '', fornecedor: p.fornecedor || '', saldo: p.saldo, estoque_minimo: p.estoque_minimo,
          vendidos_periodo: v.janela, vendidos_90: v.v90, dias_base: diasBase,
          media_dia: Math.round(media * 100) / 100, dias_restantes: diasRestantes,
          sugestao: status === 'parado' || status === 'inativo' ? 0 : sugestao,
          status, ultima_saida: v.ultima, dias_sem_venda: Math.floor((agora - semMovimentoDesde) / DIA),
          curva: null, sem_custo: p.preco_custo_centavos === 0,
          _custo: p.preco_custo_centavos,
        };
      });

      // Curva ABC: A = produtos que somam os primeiros 80% do valor vendido, B = até 95%, C = o resto.
      const vendidos = itens.filter((i) => i.vendidos_90 > 0 && i._custo > 0).sort((a, b) => b.vendidos_90 * b._custo - a.vendidos_90 * a._custo);
      const totalAbc = vendidos.reduce((s, i) => s + i.vendidos_90 * i._custo, 0);
      const abc = { A: { produtos: 0, valor_centavos: 0 }, B: { produtos: 0, valor_centavos: 0 }, C: { produtos: 0, valor_centavos: 0 } };
      let acumulado = 0;
      for (const i of vendidos) {
        const valor = i.vendidos_90 * i._custo;
        i.curva = acumulado < totalAbc * 0.8 ? 'A' : acumulado < totalAbc * 0.95 ? 'B' : 'C';
        acumulado += valor;
        abc[i.curva].produtos += 1;
        abc[i.curva].valor_centavos += valor;
      }

      const resumo = {
        repor: itens.filter((i) => i.status === 'repor').length,
        zerados: itens.filter((i) => i.status === 'zerado').length,
        parados: itens.filter((i) => i.status === 'parado').length,
        sem_fornecedor: itens.filter((i) => !i.fornecedor && i.sugestao > 0).length,
        vendidos_sem_custo: itens.filter((i) => i.vendidos_90 > 0 && i.sem_custo).length,
        unidades_sugeridas: itens.reduce((s, i) => s + i.sugestao, 0),
        historico_desde: comeco,
      };
      if (comCusto) {
        resumo.valor_parado_centavos = itens.filter((i) => i.status === 'parado').reduce((s, i) => s + i.saldo * i._custo, 0);
        resumo.valor_sugerido_centavos = itens.reduce((s, i) => s + i.sugestao * i._custo, 0);
        resumo.abc = abc;
      }
      return {
        parametros: { janela, cobertura, alerta: alertaDias, parado: paradoDias },
        resumo,
        itens: itens.map(({ _custo, ...i }) => (comCusto ? { ...i, preco_custo_centavos: _custo, valor_estoque_centavos: i.saldo * _custo } : i)),
      };
    },

    // ---------- Kits ----------
    async listarKits() {
      const kits = await todos('SELECT * FROM kits ORDER BY nome COLLATE NOCASE');
      const itens = await todos('SELECT i.kit_codigo AS kit, i.produto_ean AS ean, p.nome AS nome, i.quantidade AS quantidade FROM kit_itens i JOIN produtos p ON p.ean = i.produto_ean ORDER BY p.nome');
      return kits.map((k) => ({ codigo: k.codigo, nome: k.nome, itens: itens.filter((i) => i.kit === k.codigo).map((i) => ({ ean: i.ean, nome: i.nome, quantidade: i.quantidade })) }));
    },

    async criarKit({ codigo, nome, itens }) {
      const cod = texto(codigo).toUpperCase();
      const nm = texto(nome);
      if (!cod || !nm) throw invalido('Informe o código e o nome do kit.');
      if (!/^[A-Z0-9._-]{2,40}$/.test(cod)) throw invalido('O código do kit deve ter de 2 a 40 caracteres: letras, números, ponto, hífen ou sublinhado.');
      if (!Array.isArray(itens) || !itens.length || itens.length > 50) throw invalido('Informe de 1 a 50 componentes.');
      const lista = itens.map((i) => ({ ean: texto(i?.ean), quantidade: inteiro(i?.quantidade, 'Quantidade do componente', 1) }));
      if (new Set(lista.map((i) => i.ean)).size !== lista.length) throw invalido('Há componentes repetidos no kit.');
      if (await kit(cod)) throw new ErroNegocio('Já existe um kit com esse código.', { status: 409, codigo: 'KIT_EXISTE' });
      if (await localizar(cod)) throw new ErroNegocio('Esse código já é de um produto (EAN/SKU). Use outro código para o kit.', { status: 409, codigo: 'CODIGO_EM_USO' });
      for (const i of lista) if (!await produto(i.ean)) throw new ErroNegocio(`Componente não cadastrado: ${i.ean}`, { status: 400, codigo: 'DADO_INVALIDO' });
      await db.batch([
        st('INSERT INTO kits (codigo, nome, criado_em) VALUES (?, ?, ?)', cod, nm, Date.now()),
        ...lista.map((i) => st('INSERT INTO kit_itens (kit_codigo, produto_ean, quantidade) VALUES (?, ?, ?)', cod, i.ean, i.quantidade)),
      ]);
      const k = (await estoque.listarKits()).find((x) => x.codigo === cod);
      return { codigo: cod, nome: nm, itens: k.itens };
    },

    async excluirKit(codigo) {
      const cod = texto(codigo).toUpperCase();
      if (!await kit(cod)) throw new ErroNegocio('Kit não encontrado.', { status: 404, codigo: 'NAO_ENCONTRADO' });
      await db.batch([st('DELETE FROM kit_itens WHERE kit_codigo = ?', cod), st('DELETE FROM kits WHERE codigo = ?', cod)]);
      return { ok: true };
    },

    // ---------- Inventário ----------
    // Ajusta o saldo de cada produto para a quantidade contada (mantido do servidor local).
    async aplicarInventario(contagens, usuario) {
      if (!Array.isArray(contagens) || !contagens.length || contagens.length > 5000) throw invalido('Envie a lista de contagens.');
      const lista = [];
      for (const c of contagens) {
        const ean = texto(c?.ean);
        const p = await produto(ean);
        if (!p) throw new ErroNegocio(`Produto não cadastrado: ${ean}`, { status: 404, codigo: 'NAO_CADASTRADO' });
        lista.push({ p, contado: inteiro(c.quantidade, 'Quantidade contada') });
      }
      return estoque._ajustarPara(lista, usuario, []);
    },

    async _ajustarPara(lista, usuario, extras) {
      const muda = lista.filter((x) => x.contado !== x.p.saldo);
      const stmts = muda.flatMap(({ p, contado }) => [
        st(`INSERT INTO movimentacoes (produto_ean, produto_nome, tipo, quantidade, saldo_apos, referencia, observacao, usuario, criado_em)
            SELECT ean, nome, 'inventario', ? - saldo, ?, '', 'Contagem de inventário', ?, ? FROM produtos WHERE ean = ? AND saldo <> ?`, contado, contado, usuario || '', Date.now(), p.ean, contado),
        st('UPDATE produtos SET saldo = ? WHERE ean = ?', contado, p.ean),
      ]);
      if (stmts.length || extras.length) await db.batch([...stmts, ...extras]);
      const produtos = muda.length ? (await todos(`SELECT * FROM produtos WHERE ean IN (${muda.map(() => '?').join(',')})`, ...muda.map((x) => x.p.ean))).map(resumo) : [];
      return { ajustes: muda.length, produtos };
    },

    // Contagem salva no servidor: cada bipe soma 1 (ou corrige com -1). Só vira ajuste ao aplicar.
    contagemAtual: () => todos('SELECT c.produto_ean AS ean, p.nome AS nome, p.saldo AS saldo, c.quantidade AS contado, c.usuario AS usuario, c.atualizado_em AS t FROM contagem_inventario c JOIN produtos p ON p.ean = c.produto_ean ORDER BY c.atualizado_em DESC'),

    async contarItem({ codigo, delta = 1, usuario }) {
      codigo = texto(codigo);
      if (!codigo) throw invalido('Informe o EAN.');
      if (delta !== 1 && delta !== -1) throw invalido('A contagem só muda de 1 em 1.');
      const p = await localizar(codigo);
      if (!p) throw new ErroNegocio(`EAN não cadastrado: ${codigo}`, { status: 404, codigo: 'NAO_CADASTRADO' });
      await db.batch([
        st(`INSERT INTO contagem_inventario (produto_ean, quantidade, usuario, atualizado_em) VALUES (?, max(0, ?), ?, ?)
            ON CONFLICT (produto_ean) DO UPDATE SET quantidade = max(0, contagem_inventario.quantidade + ?), usuario = excluded.usuario, atualizado_em = excluded.atualizado_em`,
        p.ean, delta, usuario || '', Date.now(), delta),
        st('DELETE FROM contagem_inventario WHERE produto_ean = ? AND quantidade = 0', p.ean),
      ]);
      const c = await um('SELECT quantidade FROM contagem_inventario WHERE produto_ean = ?', p.ean);
      return { ean: p.ean, nome: p.nome, saldo: p.saldo, contado: c ? c.quantidade : 0 };
    },

    async zerarContagem() {
      await st('DELETE FROM contagem_inventario').run();
      return { ok: true };
    },

    // Aplica a contagem guardada e a apaga, no mesmo lote.
    async aplicarContagem(usuario) {
      const itens = await todos('SELECT c.quantidade AS contado, p.* FROM contagem_inventario c JOIN produtos p ON p.ean = c.produto_ean');
      if (!itens.length) throw invalido('Nenhum item contado.');
      const r = await estoque._ajustarPara(itens.map((x) => ({ p: x, contado: x.contado })), usuario, [st('DELETE FROM contagem_inventario')]);
      return { ...r, contados: itens.length };
    },

    // ---------- Estorno ----------
    async estornar(id, motivo, usuario) {
      id = Number(id);
      motivo = texto(motivo);
      if (motivo.length < 3) throw invalido('Informe o motivo do estorno (pelo menos 3 caracteres).');
      if (motivo.length > 200) throw invalido('O motivo do estorno é longo demais (máximo 200 caracteres).');
      const m = Number.isInteger(id) ? await um('SELECT * FROM movimentacoes WHERE id = ?', id) : null;
      if (!m) throw new ErroNegocio('Lançamento não encontrado.', { status: 404, codigo: 'NAO_ENCONTRADO' });
      if (m.estorno_de) throw new ErroNegocio('Esse lançamento já é um estorno e não pode ser estornado.', { status: 409, codigo: 'JA_ESTORNO' });
      if (m.estornado_por) throw new ErroNegocio('Esse lançamento já foi estornado.', { status: 409, codigo: 'JA_ESTORNADO' });
      if (m.tipo !== 'entrada' && m.tipo !== 'saida') {
        throw new ErroNegocio('Só entradas e saídas podem ser estornadas. Ajustes e inventários são corrigidos com uma nova contagem.', { status: 409, codigo: 'TIPO_NAO_ESTORNAVEL' });
      }
      const linhas = (m.grupo ? await todos('SELECT * FROM movimentacoes WHERE grupo = ? ORDER BY id', m.grupo) : [m]).filter((l) => !l.estorno_de && !l.estornado_por);
      const stmts = [];
      for (const l of linhas) {
        const p = await produto(l.produto_ean);
        if (!p) throw new ErroNegocio(`O produto ${l.produto_nome} foi excluído e o lançamento não pode ser estornado.`, { status: 409, codigo: 'PRODUTO_EXCLUIDO' });
        if (p.saldo - l.quantidade < 0) {
          throw new ErroNegocio(`Não dá para estornar: o saldo atual de ${p.nome} (${p.saldo}) é menor que o ${l.tipo === 'entrada' ? 'da entrada' : 'necessário'}. Confira a contagem antes.`, { status: 409, codigo: 'SEM_SALDO' });
        }
        stmts.push(...aplicar(l.produto_ean, -l.quantidade, 'ajuste', l.referencia, `Estorno do lançamento #${l.id}: ${motivo}`, usuario, null, l.id),
          st('UPDATE movimentacoes SET estornado_por = last_insert_rowid() WHERE id = ?', l.id));
      }
      await lote(stmts, linhas.map((l) => l.produto_ean));
      const eans = [...new Set(linhas.map((l) => l.produto_ean))];
      const afetados = (await todos(`SELECT * FROM produtos WHERE ean IN (${eans.map(() => '?').join(',')})`, ...eans)).map(resumo);
      const o = linhas.length > 1 ? `${linhas.length} linhas do kit` : `${m.produto_nome} ×${Math.abs(m.quantidade)}`;
      return { estornados: linhas.length, produtos: afetados, mensagem: `Estorno feito: ${o}` };
    },

    // O próprio operador desfaz um bipe que acabou de fazer.
    async desfazer(id, usuario, agora = Date.now()) {
      const m = Number.isInteger(Number(id)) ? await um('SELECT * FROM movimentacoes WHERE id = ?', Number(id)) : null;
      if (!m) throw new ErroNegocio('Lançamento não encontrado.', { status: 404, codigo: 'NAO_ENCONTRADO' });
      if (m.usuario !== usuario) throw new ErroNegocio('Você só pode desfazer os seus próprios bipes.', { status: 403, codigo: 'SEM_PERMISSAO' });
      if (agora - m.criado_em > JANELA_DESFAZER_MS) {
        throw new ErroNegocio('Passou o tempo para desfazer. Peça ao administrador para estornar pelo Histórico.', { status: 409, codigo: 'PRAZO_DESFAZER' });
      }
      return estoque.estornar(m.id, 'Desfeito pelo operador logo após o bipe', usuario);
    },

    // ---------- Histórico ----------
    async listarMovimentacoes({ busca, limite, desde, tipo } = {}) {
      const max = Math.min(Math.max(parseInt(limite, 10) || 100, 1), 500);
      const termo = texto(busca).toLowerCase();
      const onde = [];
      const args = [];
      const d = Number(desde);
      if (Number.isFinite(d) && d > 0) { onde.push('criado_em >= ?'); args.push(d); }
      const FILTRO_TIPO = { entrada: "tipo = 'entrada' AND estorno_de IS NULL", saida: "tipo = 'saida'", estorno: 'estorno_de IS NOT NULL', inventario: "tipo = 'inventario'" };
      if (tipo) {
        if (!FILTRO_TIPO[tipo]) throw invalido('Tipo inválido. Use entrada, saida, estorno ou inventario.');
        onde.push(FILTRO_TIPO[tipo]);
      }
      args.push(termo ? 3000 : max);
      const linhas = await todos(`SELECT * FROM movimentacoes ${onde.length ? 'WHERE ' + onde.join(' AND ') : ''} ORDER BY id DESC LIMIT ?`, ...args);
      const rotulo = { entrada: 'entrada', saida: 'saída saida', ajuste: 'ajuste estorno', inventario: 'inventário inventario' };
      return linhas
        .filter((m) => !termo || [m.produto_nome, m.produto_ean, m.referencia, m.observacao, m.usuario, rotulo[m.tipo]].join(' ').toLowerCase().includes(termo))
        .slice(0, max)
        .map((m) => ({
          id: m.id, t: m.criado_em, tipo: m.tipo, estorno_de: m.estorno_de, estornado_por: m.estornado_por, ean: m.produto_ean, nome: m.produto_nome,
          quantidade: m.quantidade, saldo_apos: m.saldo_apos, referencia: m.referencia, observacao: m.observacao, usuario: m.usuario,
        }));
    },
  };
  return estoque;
}
