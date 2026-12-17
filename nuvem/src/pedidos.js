// Conferência de pedidos: importa os pedidos do dia (export do UpSeller), abre o pedido pela etiqueta,
// diz quais produtos devem ir no pacote e, quando tudo foi bipado certo, dá a baixa de uma vez.
// O anúncio chega pelo SKU da plataforma. Ele vira produto do estoque por um "vínculo" ensinado uma vez
// (ou direto, quando o SKU do anúncio já é o EAN, o SKU interno ou o código de um kit).
import { ErroNegocio, invalido } from './erros.js';

const texto = (v) => String(v ?? '').trim();
const DIA = 86_400_000;
const violouSaldo = (e) => /CHECK constraint failed/i.test(String(e && e.message));
const violouUnico = (e) => /UNIQUE constraint failed/i.test(String(e && e.message));
const chaveVinculo = (sku, variacao) => (variacao ? `${sku}|${variacao}` : sku);

export function criarPedidos(db) {
  const st = (sql, ...a) => db.prepare(sql).bind(...a);
  const um = (sql, ...a) => st(sql, ...a).first();
  const todos = async (sql, ...a) => (await st(sql, ...a).all()).results;

  // Tudo o que é preciso para traduzir SKU de anúncio em produtos, carregado uma vez por pedido/lista.
  async function mapas() {
    const [produtos, kits, itensKit, vinculos] = await Promise.all([
      todos('SELECT ean, nome, sku, saldo FROM produtos'),
      todos('SELECT codigo, nome FROM kits'),
      todos('SELECT kit_codigo, produto_ean, quantidade FROM kit_itens'),
      todos('SELECT * FROM vinculos'),
    ]);
    const porEan = new Map(produtos.map((p) => [p.ean, p]));
    const porSku = new Map(produtos.filter((p) => p.sku).map((p) => [p.sku.toLowerCase(), p]));
    const kit = new Map(kits.map((k) => [k.codigo.toUpperCase(), { ...k, itens: [] }]));
    itensKit.forEach((i) => kit.get(i.kit_codigo.toUpperCase())?.itens.push(i));
    const vinc = new Map(vinculos.map((v) => [v.chave.toLowerCase(), v]));
    return { porEan, porSku, kit, vinc };
  }

  // Uma linha do pedido → { tipo: 'produto'|'kit'|'ignorar'|null, produtos: [{ean, quantidade}] }
  function resolver(linha, m) {
    const sku = texto(linha.sku);
    const v = m.vinc.get(chaveVinculo(sku, texto(linha.variacao)).toLowerCase()) || m.vinc.get(sku.toLowerCase());
    const doKit = (k, vezes) => k.itens.map((i) => ({ ean: i.produto_ean, quantidade: i.quantidade * vezes }));
    if (v) {
      if (v.tipo === 'ignorar') return { tipo: 'ignorar', produtos: [], vinculo: v.chave };
      if (v.tipo === 'kit') { const k = m.kit.get(v.alvo.toUpperCase()); if (k) return { tipo: 'kit', nome: k.nome, produtos: doKit(k, linha.quantidade * v.quantidade), vinculo: v.chave }; }
      if (v.tipo === 'produto' && m.porEan.has(v.alvo)) return { tipo: 'produto', produtos: [{ ean: v.alvo, quantidade: linha.quantidade * v.quantidade }], vinculo: v.chave };
      return { tipo: null, produtos: [], aviso: 'O vínculo aponta para um produto ou kit que não existe mais.' };
    }
    if (!sku) return { tipo: null, produtos: [] };
    const k = m.kit.get(sku.toUpperCase());
    if (k) return { tipo: 'kit', nome: k.nome, produtos: doKit(k, linha.quantidade) };
    const p = m.porEan.get(sku) || m.porSku.get(sku.toLowerCase());
    if (p) return { tipo: 'produto', produtos: [{ ean: p.ean, quantidade: linha.quantidade }] };
    const c = composto(sku, m);
    if (c) return { tipo: 'kit', nome: sku, produtos: c.map((x) => ({ ean: x.ean, quantidade: x.quantidade * linha.quantidade })) };
    return { tipo: null, produtos: [] };
  }

  // Um código simples (sem hífen): vínculo sem variação, código de kit, EAN ou SKU interno do produto.
  function parte(cod, m) {
    const v = m.vinc.get(cod.toLowerCase());
    if (v) {
      if (v.tipo === 'ignorar') return [];
      if (v.tipo === 'kit') { const k = m.kit.get(v.alvo.toUpperCase()); return k ? k.itens.map((i) => ({ ean: i.produto_ean, quantidade: i.quantidade * v.quantidade })) : null; }
      return m.porEan.has(v.alvo) ? [{ ean: v.alvo, quantidade: v.quantidade }] : null;
    }
    const k = m.kit.get(cod.toUpperCase());
    if (k) return k.itens.map((i) => ({ ean: i.produto_ean, quantidade: i.quantidade }));
    const p = m.porEan.get(cod) || m.porSku.get(cod.toLowerCase());
    return p ? [{ ean: p.ean, quantidade: 1 }] : null;
  }

  // Padrão de SKU de kit da loja: itens separados por "-" ou "+" (PCHH-BSCHH, EAN+EAN) e quantidade na frente
  // do item repetido (2BSCK, 2xBSCK, 2x7891000000110). Só vale se TODAS as partes forem reconhecidas; senão o anúncio pede vínculo.
  function composto(sku, m) {
    const partes = sku.split(/[-+]/).map((x) => x.trim());
    if (partes.length > 20 || partes.some((x) => !x)) return null;
    if (partes.length === 1 && !/^\d{1,2}\D/.test(sku)) return null;
    const total = new Map();
    for (const pt of partes) {
      let itens = parte(pt, m);
      if (!itens) {
        // 2BSCK, 2xBSCK, 2x7891000000110 ou 2 x 7891000000110
        const q = pt.match(/^(\d{1,2})\s*[xX*]\s*(.+)$/) || pt.match(/^(\d{1,2})(\D.*)$/);
        if (!q || Number(q[1]) < 1) return null;
        const base = parte(q[2], m);
        if (!base) return null;
        itens = base.map((x) => ({ ean: x.ean, quantidade: x.quantidade * Number(q[1]) }));
      }
      itens.forEach((x) => total.set(x.ean, (total.get(x.ean) || 0) + x.quantidade));
    }
    return total.size ? [...total].map(([ean, quantidade]) => ({ ean, quantidade })) : null;
  }

  // Monta o que deve ir no pacote: produtos somados por EAN, linhas ignoradas e linhas sem vínculo.
  function montar(pedido, linhas, m) {
    const esperado = new Map();
    const ignorados = [];
    const semVinculo = [];
    for (const l of linhas) {
      const r = resolver(l, m);
      const linha = { sku: l.sku, anuncio: l.anuncio, variacao: l.variacao, quantidade: l.quantidade };
      if (r.tipo === 'ignorar') { ignorados.push(linha); continue; }
      if (!r.tipo) { semVinculo.push({ ...linha, aviso: r.aviso || '' }); continue; }
      for (const p of r.produtos) {
        const atual = esperado.get(p.ean) || { ean: p.ean, quantidade: 0, origens: [] };
        atual.quantidade += p.quantidade;
        atual.origens.push(r.tipo === 'kit' ? (/^kit\b/i.test(r.nome) ? r.nome : `kit ${r.nome}`) : l.anuncio);
        esperado.set(p.ean, atual);
      }
    }
    const itens = [...esperado.values()].map((e) => {
      const p = m.porEan.get(e.ean);
      return { ean: e.ean, sku: p?.sku || '', nome: p?.nome || e.ean, saldo: p?.saldo ?? 0, quantidade: e.quantidade, origens: [...new Set(e.origens)] };
    }).sort((a, b) => a.nome.localeCompare(b.nome));
    return { pedido, itens, ignorados, sem_vinculo: semVinculo, total_unidades: itens.reduce((s, i) => s + i.quantidade, 0) };
  }

  const linhasDe = (id) => todos('SELECT * FROM pedido_itens WHERE pedido_id = ? ORDER BY linha', id);

  return {
    // Lucro por pedido: o custo de cada linha vendida (SKU do anúncio → produtos do estoque → preço de custo).
    async custoDasLinhas(linhas) {
      if (!Array.isArray(linhas) || !linhas.length) throw invalido('Nenhuma linha para calcular.');
      if (linhas.length > 5000) throw invalido('Envie no máximo 5000 linhas por vez.');
      const m = await mapas();
      const custos = new Map((await todos('SELECT ean, preco_custo_centavos FROM produtos')).map((p) => [p.ean, p.preco_custo_centavos]));
      return linhas.map((l) => {
        const q = Math.max(1, Math.round(Number(l.quantidade) || 1));
        const r = resolver({ sku: l.sku, variacao: l.variacao, quantidade: q }, m);
        const produtos = r.produtos.map((p) => ({ ean: p.ean, nome: m.porEan.get(p.ean)?.nome || p.ean, quantidade: p.quantidade, custo_unit: custos.get(p.ean) || 0 }));
        return {
          tipo: r.tipo, // 'produto' | 'kit' | 'ignorar' (não controlado, ex.: decante) | null (sem vínculo)
          produtos,
          custo_centavos: produtos.reduce((s, p) => s + p.quantidade * p.custo_unit, 0),
          sem_custo: r.tipo === null || r.tipo === 'ignorar' || produtos.some((p) => !p.custo_unit),
        };
      });
    },

    // Recebe os pedidos já lidos da planilha (o navegador lê o .xlsx e manda só as colunas necessárias).
    async importar(lista, usuario, agora = Date.now()) {
      if (!Array.isArray(lista) || !lista.length) throw invalido('Nenhum pedido no arquivo.');
      if (lista.length > 500) throw invalido('Envie no máximo 500 pedidos por vez.');
      const limpos = lista.map((p) => {
        const id = texto(p.id).slice(0, 60);
        if (!id) throw invalido('Há pedido sem número.');
        const itens = (Array.isArray(p.itens) ? p.itens : []).slice(0, 60).map((i) => {
          const q = Math.round(Number(String(i.quantidade).replace(',', '.')));
          if (!Number.isFinite(q) || q < 1 || q > 999) throw invalido(`Quantidade inválida no pedido ${id}.`);
          return { sku: texto(i.sku).slice(0, 80), anuncio: texto(i.anuncio).slice(0, 200), variacao: texto(i.variacao).slice(0, 120), quantidade: q };
        });
        if (!itens.length) throw invalido(`O pedido ${id} veio sem produtos. Exporte com as colunas de SKU e quantidade.`);
        return { id, rastreio: texto(p.rastreio).slice(0, 60), plataforma: texto(p.plataforma).slice(0, 40), loja: texto(p.loja).slice(0, 80),
          prazo: texto(p.prazo).slice(0, 30), nota: texto(p.nota).slice(0, 300), itens };
      });
      const existentes = new Map();
      for (let i = 0; i < limpos.length; i += 90) {
        const ids = limpos.slice(i, i + 90).map((p) => p.id);
        (await todos(`SELECT id, status FROM pedidos WHERE id IN (${ids.map(() => '?').join(',')})`, ...ids)).forEach((r) => existentes.set(r.id, r.status));
      }
      const stmts = [];
      const r = { novos: 0, atualizados: 0, ja_conferidos: 0 };
      for (const p of limpos) {
        const status = existentes.get(p.id);
        if (status === 'conferido') { r.ja_conferidos += 1; continue; }
        r[status ? 'atualizados' : 'novos'] += 1;
        stmts.push(st(`INSERT INTO pedidos (id, rastreio, plataforma, loja, prazo, nota, status, importado_em) VALUES (?, ?, ?, ?, ?, ?, 'pendente', ?)
          ON CONFLICT (id) DO UPDATE SET rastreio = excluded.rastreio, plataforma = excluded.plataforma, loja = excluded.loja, prazo = excluded.prazo, nota = excluded.nota`,
        p.id, p.rastreio, p.plataforma, p.loja, p.prazo, p.nota, agora));
        stmts.push(st('DELETE FROM pedido_itens WHERE pedido_id = ?', p.id));
        p.itens.forEach((i, n) => stmts.push(st('INSERT INTO pedido_itens (pedido_id, linha, sku, anuncio, variacao, quantidade) VALUES (?, ?, ?, ?, ?, ?)', p.id, n + 1, i.sku, i.anuncio, i.variacao, i.quantidade)));
      }
      // Conferidos há mais de 90 dias saem do banco (o histórico de movimentações continua).
      stmts.push(st("DELETE FROM pedidos WHERE status = 'conferido' AND conferido_em < ?", agora - 90 * DIA));
      if (stmts.length) await db.batch(stmts);
      r.sem_vinculo = (await this.semVinculo()).length;
      return r;
    },

    // Pedidos pendentes (e os conferidos hoje), cada um dizendo se já dá para conferir.
    async listar(agora = Date.now()) {
      const m = await mapas();
      const pedidos = await todos(`SELECT * FROM pedidos WHERE status = 'pendente' OR conferido_em >= ? ORDER BY status DESC, prazo, importado_em, id LIMIT 1000`, agora - DIA);
      const linhas = await todos(`SELECT i.* FROM pedido_itens i JOIN pedidos p ON p.id = i.pedido_id WHERE p.status = 'pendente' OR p.conferido_em >= ?`, agora - DIA);
      const porPedido = new Map();
      linhas.forEach((l) => { if (!porPedido.has(l.pedido_id)) porPedido.set(l.pedido_id, []); porPedido.get(l.pedido_id).push(l); });
      return pedidos.map((p) => {
        const mt = montar(p, porPedido.get(p.id) || [], m);
        return { ...p, unidades: mt.total_unidades, produtos: mt.itens.length, ignorados: mt.ignorados.length, sem_vinculo: mt.sem_vinculo.length };
      });
    },

    // Lista de separação: soma o que precisa sair dos pedidos a conferir (opcional: só os com prazo até `ate`,
    // AAAA-MM-DD), por produto, com a localização na prateleira. Pedido travado (sem vínculo) fica de fora e é contado.
    async separacao(ate = '') {
      ate = texto(ate).slice(0, 10);
      if (ate && !/^\d{4}-\d{2}-\d{2}$/.test(ate)) throw invalido('Data inválida.');
      const m = await mapas();
      const filtro = ate ? " AND (prazo = '' OR substr(prazo, 1, 10) <= ?)" : '';
      const pedidos = await todos(`SELECT * FROM pedidos WHERE status = 'pendente'${filtro}`, ...(ate ? [ate] : []));
      const linhas = await todos(`SELECT i.* FROM pedido_itens i JOIN pedidos p ON p.id = i.pedido_id WHERE p.status = 'pendente'${filtro.replace(/prazo/g, 'p.prazo')}`, ...(ate ? [ate] : []));
      const locais = new Map((await todos('SELECT ean, localizacao FROM produtos')).map((p) => [p.ean, p.localizacao || '']));
      const porPedido = new Map();
      linhas.forEach((l) => { if (!porPedido.has(l.pedido_id)) porPedido.set(l.pedido_id, []); porPedido.get(l.pedido_id).push(l); });
      const soma = new Map();
      let travados = 0;
      let usados = 0;
      for (const p of pedidos) {
        const mt = montar(p, porPedido.get(p.id) || [], m);
        if (mt.sem_vinculo.length) { travados += 1; continue; }
        if (!mt.itens.length) continue;
        usados += 1;
        for (const i of mt.itens) {
          const x = soma.get(i.ean) || { ean: i.ean, sku: i.sku, nome: i.nome, saldo: i.saldo, localizacao: locais.get(i.ean) || '', quantidade: 0, pedidos: 0 };
          x.quantidade += i.quantidade; x.pedidos += 1;
          soma.set(i.ean, x);
        }
      }
      const itens = [...soma.values()].map((x) => ({ ...x, falta: Math.max(0, x.quantidade - Math.max(0, x.saldo)) }))
        .sort((a, b) => (a.localizacao ? 0 : 1) - (b.localizacao ? 0 : 1) || a.localizacao.localeCompare(b.localizacao, 'pt-BR', { numeric: true }) || a.nome.localeCompare(b.nome));
      return { ate, pedidos: usados, travados, unidades: itens.reduce((s, i) => s + i.quantidade, 0), itens };
    },

    // Abre o pedido pelo código da etiqueta (rastreio) ou pelo número do pedido.
    async abrir(codigo) {
      codigo = texto(codigo);
      if (!codigo) throw invalido('Bipe a etiqueta ou digite o número do pedido.');
      let p = await um('SELECT * FROM pedidos WHERE id = ? OR rastreio = ? COLLATE NOCASE ORDER BY status DESC LIMIT 1', codigo, codigo);
      // QR Code da etiqueta: pode trazer mais que o rastreio (link, vários campos). Procura o pedido pelos pedaços.
      if (!p) {
        const pedacos = [...new Set((codigo.match(/[A-Za-z0-9]{8,}/g) || []).slice(0, 40))];
        if (pedacos.length) {
          const marcas = pedacos.map(() => '?').join(',');
          p = await um(`SELECT * FROM pedidos WHERE id IN (${marcas}) OR rastreio COLLATE NOCASE IN (${marcas}) ORDER BY status DESC LIMIT 1`, ...pedacos, ...pedacos);
        }
        if (!p && codigo.length >= 12) {
          p = await um("SELECT * FROM pedidos WHERE (length(rastreio) >= 8 AND instr(upper(?), upper(rastreio)) > 0) OR (length(id) >= 8 AND instr(?, id) > 0) ORDER BY status DESC LIMIT 1", codigo, codigo);
        }
      }
      if (!p) throw new ErroNegocio(`Pedido não encontrado: ${codigo}. Importe os pedidos do dia ou confira o código.`, { status: 404, codigo: 'PEDIDO_NAO_ENCONTRADO' });
      return montar(p, await linhasDe(p.id), await mapas());
    },

    // Fecha a conferência: os bipes têm de bater exatamente com o esperado. Então dá baixa em tudo, num lote só.
    async concluir(id, bipes, usuario, agora = Date.now()) {
      const p = await um('SELECT * FROM pedidos WHERE id = ?', texto(id));
      if (!p) throw new ErroNegocio('Pedido não encontrado.', { status: 404, codigo: 'PEDIDO_NAO_ENCONTRADO' });
      if (p.status === 'conferido') throw new ErroNegocio(`Esse pedido já foi conferido por ${p.conferido_por}.`, { status: 409, codigo: 'JA_CONFERIDO' });
      const mt = montar(p, await linhasDe(p.id), await mapas());
      if (mt.sem_vinculo.length) throw new ErroNegocio('Há produto do pedido sem vínculo com o estoque. Vincule antes de concluir.', { status: 409, codigo: 'SEM_VINCULO' });
      const lidos = bipes && typeof bipes === 'object' ? bipes : {};
      for (const i of mt.itens) {
        if (Number(lidos[i.ean] || 0) !== i.quantidade) throw new ErroNegocio(`Conferência incompleta: ${i.nome} (bipado ${Number(lidos[i.ean] || 0)} de ${i.quantidade}).`, { status: 409, codigo: 'CONFERENCIA_DIFERENTE' });
      }
      const extra = Object.keys(lidos).find((ean) => Number(lidos[ean]) > 0 && !mt.itens.some((i) => i.ean === ean));
      if (extra) throw new ErroNegocio(`Produto bipado que não é do pedido: ${extra}.`, { status: 409, codigo: 'CONFERENCIA_DIFERENTE' });

      const grupo = `ped-${agora}-${Math.random().toString(36).slice(2, 8)}`;
      const referencia = `${p.plataforma} ${p.id}`.trim().slice(0, 80);
      const obs = `Conferência ${p.loja}`.trim();
      const stmts = [
        // Trava: o mesmo pedido não baixa duas vezes, nem com dois computadores concluindo ao mesmo tempo.
        st('INSERT INTO bipes_recebidos (id_cliente, resposta, criado_em) VALUES (?, ?, ?)', 'pedido:' + p.id, '{}', agora),
        st("UPDATE pedidos SET status = 'conferido', conferido_em = ?, conferido_por = ? WHERE id = ?", agora, usuario || '', p.id),
        ...mt.itens.flatMap((i) => [
          st('UPDATE produtos SET saldo = saldo - ? WHERE ean = ?', i.quantidade, i.ean),
          st(`INSERT INTO movimentacoes (produto_ean, produto_nome, tipo, quantidade, saldo_apos, referencia, observacao, usuario, criado_em, grupo)
              SELECT ean, nome, 'saida', ?, saldo, ?, ?, ?, ?, ? FROM produtos WHERE ean = ?`, -i.quantidade, referencia, obs, usuario || '', agora, grupo, i.ean),
        ]),
      ];
      try {
        await db.batch(stmts);
      } catch (e) {
        if (violouUnico(e)) throw new ErroNegocio('Esse pedido acabou de ser conferido em outro aparelho.', { status: 409, codigo: 'JA_CONFERIDO' });
        if (violouSaldo(e)) {
          const falta = mt.itens.find((i) => i.saldo < i.quantidade);
          throw new ErroNegocio(falta ? `Sem saldo no sistema: ${falta.nome} (saldo ${falta.saldo}, pedido ${falta.quantidade}). Dê entrada ou ajuste no inventário.` : 'Sem saldo para essa baixa.', { status: 409, codigo: 'SEM_SALDO' });
        }
        throw e;
      }
      return { ok: true, pedido: p.id, baixas: mt.itens.map((i) => ({ ean: i.ean, nome: i.nome, quantidade: i.quantidade, saldo: i.saldo - i.quantidade })), ignorados: mt.ignorados.length };
    },

    // SKUs de anúncio dos pedidos pendentes que o sistema ainda não sabe o que são.
    async semVinculo() {
      const m = await mapas();
      const linhas = await todos("SELECT i.* FROM pedido_itens i JOIN pedidos p ON p.id = i.pedido_id WHERE p.status = 'pendente'");
      const grupos = new Map();
      for (const l of linhas) {
        if (resolver(l, m).tipo) continue;
        const k = `${l.sku}\u0000${l.variacao}`;
        const g = grupos.get(k) || { sku: l.sku, variacao: l.variacao, anuncio: l.anuncio, pedidos: new Set(), unidades: 0 };
        g.pedidos.add(l.pedido_id); g.unidades += l.quantidade;
        grupos.set(k, g);
      }
      return [...grupos.values()].map((g) => ({ ...g, pedidos: g.pedidos.size })).sort((a, b) => b.pedidos - a.pedidos || a.sku.localeCompare(b.sku));
    },

    // Tira da lista os pedidos ainda não conferidos (ex.: já enviados e baixados pela tela Bipar).
    // Só apaga os pedidos importados: NÃO mexe no estoque, nas movimentações nem nos vínculos.
    async removerPendentes() {
      const n = (await um("SELECT COUNT(*) AS n FROM pedidos WHERE status = 'pendente'")).n;
      await db.batch([
        st("DELETE FROM pedido_itens WHERE pedido_id IN (SELECT id FROM pedidos WHERE status = 'pendente')"),
        st("DELETE FROM pedidos WHERE status = 'pendente'"),
      ]);
      return { removidos: n };
    },

    // Números da conferência num período (para o relatório).
    async resumo(inicio, fim, agora = Date.now()) {
      const c = await um("SELECT COUNT(*) AS n FROM pedidos WHERE status = 'conferido' AND conferido_em >= ? AND conferido_em < ?", inicio, fim);
      const pend = (await this.listar(agora)).filter((p) => p.status === 'pendente');
      return { conferidos: c.n, pendentes: pend.length, travados: pend.filter((p) => p.sem_vinculo > 0).length, anuncios_sem_vinculo: (await this.semVinculo()).length };
    },

    listarVinculos: () => todos('SELECT * FROM vinculos ORDER BY chave COLLATE NOCASE'),

    // Ensina ao sistema o que um SKU de anúncio é. "so_variacao" separa variações com o mesmo SKU (ex.: aromas).
    async vincular({ sku, variacao, so_variacao: soVariacao, tipo, alvo, quantidade }, usuario, agora = Date.now()) {
      sku = texto(sku).slice(0, 80);
      variacao = texto(variacao).slice(0, 120);
      if (!sku) throw invalido('Informe o SKU do anúncio.');
      if (!['produto', 'kit', 'ignorar'].includes(tipo)) throw invalido('Escolha produto, kit ou "não controlar".');
      const q = Math.round(Number(quantidade ?? 1));
      if (!Number.isFinite(q) || q < 1 || q > 100) throw invalido('Quantidade por anúncio deve ser de 1 a 100.');
      alvo = texto(alvo);
      if (tipo === 'produto') {
        const p = (await um('SELECT ean FROM produtos WHERE ean = ?', alvo)) || (await um('SELECT ean FROM produtos WHERE sku = ?', alvo));
        if (!p) throw new ErroNegocio('Produto não encontrado. Escolha um produto da lista.', { status: 404, codigo: 'NAO_CADASTRADO' });
        alvo = p.ean;
      } else if (tipo === 'kit') {
        const k = await um('SELECT codigo FROM kits WHERE codigo = ?', alvo.toUpperCase());
        if (!k) throw new ErroNegocio('Kit não encontrado. Cadastre o kit antes de vincular.', { status: 404, codigo: 'KIT_NAO_ENCONTRADO' });
        alvo = k.codigo;
      } else alvo = '';
      if (soVariacao && !variacao) throw invalido('Esse anúncio não tem variação.');
      const chave = chaveVinculo(sku, soVariacao ? variacao : '');
      await st(`INSERT INTO vinculos (chave, tipo, alvo, quantidade, criado_por, criado_em) VALUES (?, ?, ?, ?, ?, ?)
        ON CONFLICT (chave) DO UPDATE SET tipo = excluded.tipo, alvo = excluded.alvo, quantidade = excluded.quantidade, criado_por = excluded.criado_por, criado_em = excluded.criado_em`,
      chave, tipo, alvo, tipo === 'ignorar' ? 1 : q, usuario || '', agora).run();
      return { chave, tipo, alvo, quantidade: q };
    },

    async desvincular(chave) {
      const r = await st('DELETE FROM vinculos WHERE chave = ?', texto(chave)).run();
      if (!r.meta.changes) throw new ErroNegocio('Vínculo não encontrado.', { status: 404, codigo: 'NAO_ENCONTRADO' });
      return { ok: true };
    },
  };
}
