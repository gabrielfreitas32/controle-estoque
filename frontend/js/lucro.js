// Tela Lucro (administrador): lucro real de cada venda a partir do export de pedidos do UpSeller.
// Receita do pedido − taxas da plataforma − imposto − insumos − custo dos produtos.
// Taxas: as que o UpSeller informar (pedidos já concluídos); senão, estimadas pela tabela da tela Preços.
// A planilha é lida só aqui no navegador: para o servidor vão apenas os SKUs, para buscar o custo.
// Carregar depois do precos.js.
(() => {
  const COLUNAS = {
    id: ['n de pedido da plataforma', 'numero do pedido da plataforma'],
    plataforma: ['plataformas', 'plataforma'],
    loja: ['nome da loja no upseller', 'loja'],
    estado: ['estado do pedido'],
    posvenda: ['pos venda cancelado devolvido'],
    data: ['hora do pedido'],
    valor: ['valor total de produtos'],
    descontos: ['descontos e cupons'],
    comissao: ['comissao total'],
    frete: ['total de frete'],
    sku: ['sku', 'sku do anuncio', 'sku da plataforma'],
    anuncio: ['nome do anuncio', 'nome do produto da plataforma'],
    variacao: ['variacao'],
    quantidade: ['qtd do produto', 'quantidade do produto'],
    preco: ['preco de produto', 'preco do produto'],
  };
  const centavos = (v) => { const t = String(v ?? '').trim().replace(/\s/g, ''); if (!t) return null; const n = Number(t.includes(',') ? t.replace(/\./g, '').replace(',', '.') : t); return Number.isFinite(n) ? Math.round(n * 100) : null; };
  const canalDe = (p) => (/shopee/i.test(p) ? 'shopee' : /tiktok/i.test(p) ? 'tiktok' : /mercado/i.test(p) ? 'ml' : '');
  const NOME_CANAL = { shopee: 'Shopee', tiktok: 'TikTok Shop', ml: 'Mercado Livre' };
  const pct = (l, r) => (r ? Math.round((l / r) * 1000) / 10 : 0);
  const fmtPct = (v) => `${String(v).replace('.', ',')}%`;

  let dados = null;   // resultado da última planilha
  let vista = 'pedidos';

  // ---------- Leitura da planilha ----------
  function lerPedidos(linhas) {
    const cab = (linhas[0] || []).map(xlsxNorm);
    const idx = {};
    for (const [campo, nomes] of Object.entries(COLUNAS)) idx[campo] = cab.findIndex((c) => nomes.includes(c));
    const faltam = ['id', 'sku', 'quantidade', 'preco'].filter((c) => idx[c] < 0);
    if (faltam.length) throw new Error('A planilha não tem as colunas do produto (SKU, quantidade e preço). No UpSeller, exporte os pedidos com as colunas de produto e de valores.');
    const pega = (l, c) => (idx[c] >= 0 ? String(l[idx[c]] ?? '').trim() : '');
    const porId = new Map();
    let cancelados = 0;
    for (const l of linhas.slice(1)) {
      const id = pega(l, 'id');
      if (!id) continue;
      if (/cancel/i.test(pega(l, 'estado')) || /cancel|devol|reembols/i.test(pega(l, 'posvenda'))) {
        if (!porId.has(id) || porId.get(id).cancelado) { porId.set(id, { id, cancelado: true }); }
        continue;
      }
      let p = porId.get(id);
      if (!p || p.cancelado) {
        if (p && p.cancelado) continue;
        p = { id, plataforma: pega(l, 'plataforma'), loja: pega(l, 'loja'), data: pega(l, 'data'), valor: null, descontos: null, comissao: null, frete: null, linhas: [] };
        porId.set(id, p);
      }
      // Os valores do pedido vêm só numa das linhas (as outras linhas do mesmo pedido ficam em branco).
      for (const c of ['valor', 'descontos', 'comissao', 'frete']) if (p[c] === null) p[c] = centavos(pega(l, c));
      const sku = pega(l, 'sku');
      if (!sku && !pega(l, 'quantidade')) continue;
      p.linhas.push({ sku, anuncio: pega(l, 'anuncio'), variacao: pega(l, 'variacao'), quantidade: Math.max(1, Math.round(Number(pega(l, 'quantidade')) || 1)), preco: centavos(pega(l, 'preco')) || 0 });
    }
    const todos = [...porId.values()];
    cancelados += todos.filter((p) => p.cancelado).length;
    return { pedidos: todos.filter((p) => !p.cancelado && p.linhas.length), cancelados };
  }

  // ---------- Conta ----------
  function calcular(pedidos, custos) {
    const calc = window.precosCalc;
    const a = calc.config();
    let k = 0;
    for (const p of pedidos) {
      const canal = canalDe(p.plataforma);
      const bruto = p.linhas.reduce((s, l) => s + l.preco * l.quantidade, 0);
      const receitaProdutos = p.valor ?? bruto;
      p.receita = Math.max(0, receitaProdutos + Math.min(0, p.descontos || 0));
      p.taxaReal = p.comissao !== null;
      for (const l of p.linhas) {
        const c = custos[k++];
        l.tipo = c.tipo; l.custo = c.custo_centavos; l.semCusto = c.sem_custo; l.produtos = c.produtos;
        l.bruto = l.preco * l.quantidade;
        const peso = (l.produtos[0] && a.pesos[l.produtos[0].ean]) ?? a.peso;
        l.taxaEst = canal && l.preco ? calc.taxas(canal, l.preco, a, peso) * l.quantidade : 0;
      }
      p.taxas = p.taxaReal ? Math.abs(p.comissao) + Math.abs(Math.min(0, p.frete || 0)) : p.linhas.reduce((s, l) => s + l.taxaEst, 0);
      p.imposto = Math.round((p.receita * a.imposto) / 100);
      p.insumos = Math.round(a.insumos * 100);
      p.custo = p.linhas.reduce((s, l) => s + l.custo, 0);
      p.lucro = p.receita - p.taxas - p.imposto - p.insumos - p.custo;
      p.margem = pct(p.lucro, p.receita);
      p.incompleto = p.linhas.some((l) => l.semCusto);
      p.canal = canal;
      // Rateio do pedido entre as linhas (pela receita de cada uma), para o lucro por anúncio.
      const base = bruto || 1;
      for (const l of p.linhas) {
        const parte = l.bruto / base;
        l.receita = Math.round(p.receita * parte);
        l.lucro = l.receita - Math.round(p.taxaReal ? p.taxas * parte : l.taxaEst) - Math.round(p.imposto * parte) - Math.round(p.insumos * parte) - l.custo;
      }
    }
    const validos = pedidos.filter((p) => !p.incompleto);
    const soma = (lista, c) => lista.reduce((s, p) => s + p[c], 0);
    return {
      pedidos, validos,
      resumo: { pedidos: validos.length, receita: soma(validos, 'receita'), lucro: soma(validos, 'lucro'), prejuizo: validos.filter((p) => p.lucro < 0).length, incompletos: pedidos.length - validos.length, reais: validos.filter((p) => p.taxaReal).length },
      config: a,
    };
  }

  // ---------- Tela ----------
  const tela = document.createElement('section');
  tela.id = 't-lucro';
  tela.hidden = true;
  tela.innerHTML = `<div class="card nota-abrir"><div><b>Lucro por pedido</b><p class="note">Exporte os pedidos no UpSeller (o mesmo arquivo da Conferência, com as colunas de produto e de valores) e abra aqui. O sistema desconta de cada venda as taxas da plataforma, o imposto, os insumos e o custo dos produtos. Nada da planilha fica guardado; nome e endereço do comprador não saem do seu computador.</p></div>
<label class="b" for="lcArq">Abrir export (.xlsx)</label><input type="file" id="lcArq" accept=".xlsx" hidden></div>
<div id="lcFb" class="fb" hidden></div><div id="lcArea"></div>`;
  $('#t-precos').after(tela);

  document.querySelectorAll('#nav [data-t="precos"], #dMais [data-t="precos"]').forEach((b) => {
    const n = b.cloneNode(true);
    n.dataset.t = 'lucro';
    n.classList.remove('on');
    n.removeAttribute('aria-current');
    n.querySelector('svg').innerHTML = '<path d="M4 19.5h16"/><path d="M6.5 16V11m5 5V7m5 9v-6.5"/><path d="M5 8.5l5-4 4 3 5-4"/>';
    n.querySelector('svg').setAttribute('viewBox', '0 0 24 24');
    const rot = n.querySelector('span');
    if (rot) rot.textContent = 'Lucro'; else n.lastChild.textContent = 'Lucro';
    n.hidden = !ehAdmin();
    b.after(n);
  });

  function configTexto(a) {
    const ml = a.mlTipo === 'premium' ? `Premium ${a.mlPremium}%` : `Clássico ${a.mlClassico}%`;
    return `Usando os ajustes da tela Preços: imposto ${String(a.imposto).replace('.', ',')}%, insumos ${reais(Math.round(a.insumos * 100))} por pedido, Mercado Livre ${ml}, frete do TikTok ${a.ttFrete ? 'sim' : 'não'}, afiliado do TikTok ${String(a.ttAfiliado || 0).replace('.', ',')}% (nas taxas estimadas). Para mudar, ajuste em Preços e abra o arquivo de novo.`;
  }

  function desenhar() {
    if (!dados) { $('#lcArea').innerHTML = ''; return; }
    const r = dados.resumo;
    const kpi = (rot, val, sub, cls = '') => `<div class="lc-kpi ${cls}"><span>${rot}</span><b>${val}</b>${sub ? `<small>${sub}</small>` : ''}</div>`;
    let corpo = '';
    if (vista === 'pedidos') {
      const lista = [...dados.pedidos].sort((x, y) => (x.incompleto - y.incompleto) || x.lucro - y.lucro);
      corpo = '<tr><th>Pedido</th><th class="num">Receita</th><th class="num m-oculta">Taxas</th><th class="num m-oculta">Custo</th><th class="num">Lucro</th><th class="num">Margem</th></tr>' +
        lista.map((p) => `<tr class="${p.incompleto ? 'fora' : ''}"><td><span class="p">${esc(NOME_CANAL[p.canal] || p.plataforma)} · ${esc(p.loja)}</span>` +
          `<span class="sub">${esc(p.id)}${p.data ? ' · ' + esc(p.data.slice(0, 16).split(' ').map((x, i) => (i ? x : x.split('-').reverse().join('/'))).join(' ')) : ''}</span>` +
          `<span class="sub">${p.linhas.map((l) => `${l.quantidade}× ${esc(l.anuncio || l.sku)}${l.variacao ? ' (' + esc(l.variacao) + ')' : ''}${l.semCusto ? ' <span class="zer-resta">sem custo</span>' : ''}`).join('<br>')}</span></td>` +
          `<td class="num">${reais(p.receita)}</td><td class="num m-oculta">${reais(p.taxas)}<span class="sub">${p.taxaReal ? 'real' : 'estimada'}</span></td><td class="num m-oculta">${p.incompleto ? '?' : reais(p.custo)}</td>` +
          `<td class="num ${p.lucro < 0 && !p.incompleto ? 'lc-neg' : ''}"><b>${p.incompleto ? '?' : reais(p.lucro)}</b></td><td class="num ${p.lucro < 0 && !p.incompleto ? 'lc-neg' : ''}">${p.incompleto ? '?' : fmtPct(p.margem)}</td></tr>`).join('');
    } else if (vista === 'anuncios') {
      const g = new Map();
      for (const p of dados.validos) for (const l of p.linhas) {
        const ch = `${l.sku}|${l.variacao}`;
        const x = g.get(ch) || { sku: l.sku, anuncio: l.anuncio, variacao: l.variacao, un: 0, receita: 0, lucro: 0, prej: 0, canais: new Set() };
        x.un += l.quantidade; x.receita += l.receita; x.lucro += l.lucro; if (l.lucro < 0) x.prej += 1; x.canais.add(NOME_CANAL[p.canal] || p.plataforma);
        g.set(ch, x);
      }
      const lista = [...g.values()].sort((a, b) => pct(a.lucro, a.receita) - pct(b.lucro, b.receita));
      corpo = '<tr><th>Anúncio</th><th class="num">Vendidos</th><th class="num m-oculta">Receita</th><th class="num">Lucro</th><th class="num">Margem</th></tr>' +
        lista.map((x) => `<tr><td><span class="p">${esc(x.anuncio || x.sku)}</span><span class="sub">${esc(x.sku)}${x.variacao ? ' · ' + esc(x.variacao) : ''} · ${[...x.canais].map(esc).join(', ')}${x.prej ? ` · <span class="lc-neg">${x.prej} venda(s) com prejuízo</span>` : ''}</span></td>` +
          `<td class="num">${x.un}</td><td class="num m-oculta">${reais(x.receita)}</td><td class="num ${x.lucro < 0 ? 'lc-neg' : ''}"><b>${reais(x.lucro)}</b></td><td class="num ${x.lucro < 0 ? 'lc-neg' : ''}">${fmtPct(pct(x.lucro, x.receita))}</td></tr>`).join('');
    } else {
      const g = new Map();
      for (const p of dados.validos) {
        const ch = `${p.canal}|${p.loja}`;
        const x = g.get(ch) || { canal: NOME_CANAL[p.canal] || p.plataforma, loja: p.loja, n: 0, receita: 0, taxas: 0, lucro: 0 };
        x.n += 1; x.receita += p.receita; x.taxas += p.taxas; x.lucro += p.lucro;
        g.set(ch, x);
      }
      const lista = [...g.values()].sort((a, b) => b.lucro - a.lucro);
      corpo = '<tr><th>Loja</th><th class="num">Pedidos</th><th class="num">Receita</th><th class="num m-oculta">Taxas</th><th class="num">Lucro</th><th class="num">Margem</th></tr>' +
        lista.map((x) => `<tr><td><span class="p">${esc(x.loja)}</span><span class="sub">${esc(x.canal)}</span></td><td class="num">${x.n}</td><td class="num">${reais(x.receita)}</td><td class="num m-oculta">${reais(x.taxas)} <span class="sub">${fmtPct(pct(x.taxas, x.receita))} da receita</span></td>` +
          `<td class="num ${x.lucro < 0 ? 'lc-neg' : ''}"><b>${reais(x.lucro)}</b></td><td class="num">${fmtPct(pct(x.lucro, x.receita))}</td></tr>`).join('');
    }
    const semCusto = new Map();
    for (const p of dados.pedidos) for (const l of p.linhas) if (l.semCusto) {
      const motivo = l.tipo === null ? 'anúncio sem vínculo com o estoque' : l.tipo === 'ignorar' ? 'marcado como "não controlar" (sem custo)' : 'produto sem preço de custo no Cadastro';
      semCusto.set(`${l.sku}|${motivo}`, { sku: l.sku, anuncio: l.anuncio, motivo });
    }
    $('#lcArea').innerHTML =
      `<div class="lc-kpis">${kpi('Pedidos', r.pedidos, r.reais ? `${r.reais} com taxa real do UpSeller` : 'taxas estimadas')}${kpi('Receita', reais(r.receita))}${kpi('Lucro', reais(r.lucro), '', r.lucro < 0 ? 'neg' : 'pos')}` +
      `${kpi('Margem', fmtPct(pct(r.lucro, r.receita)))}${kpi('Com prejuízo', r.prejuizo, r.prejuizo ? 'veja no topo da lista' : '', r.prejuizo ? 'neg' : '')}</div>` +
      `<p class="note lc-cfg">${esc(configTexto(dados.config))}${dados.cancelados ? ` ${dados.cancelados} pedido(s) cancelado(s) ou devolvido(s) ficaram de fora.` : ''}</p>` +
      (r.incompletos ? `<p class="nota-aviso">${r.incompletos} pedido(s) ficaram fora dos totais porque têm item sem custo. Resolva abaixo e abra o arquivo de novo.</p>` : '') +
      `<div class="lc-vista"><div class="periodos" role="group" aria-label="Ver por">${[['pedidos', 'Pedidos'], ['anuncios', 'Anúncios'], ['lojas', 'Lojas']].map(([v, n]) => `<button type="button" data-v="${v}" class="${vista === v ? 'on' : ''}">${n}</button>`).join('')}</div>` +
      `<button class="b g mini" type="button" id="lcCsv">Baixar .csv</button></div>` +
      `<div class="tw log"><table id="lcTab">${corpo || '<tr><td class="note">Nada para mostrar.</td></tr>'}</table></div>` +
      (semCusto.size ? `<div class="card zer-bloco kits"><div class="zer-cab"><h3>Itens sem custo</h3><span class="zer-n">${semCusto.size}</span></div>` +
        '<p class="note">Sem o custo não dá para saber o lucro. Anúncio sem vínculo: vincule em Conferir pedidos. Produto sem custo: informe no Cadastro (ou dê entrada por nota, que preenche sozinho).</p>' +
        [...semCusto.values()].map((x) => `<div class="zer-item"><div class="zer-txt"><b>${esc(x.anuncio || x.sku)}</b><span class="sub">SKU ${esc(x.sku || '(vazio)')} · ${esc(x.motivo)}</span></div></div>`).join('') + '</div>' : '');
  }

  function baixarCsv() {
    const linhas = [['Pedido', 'Data', 'Plataforma', 'Loja', 'Receita', 'Taxas', 'Taxa', 'Imposto', 'Insumos', 'Custo', 'Lucro', 'Margem %', 'Itens']];
    const n = (c) => (c / 100).toFixed(2).replace('.', ',');
    for (const p of dados.pedidos) {
      linhas.push([p.id, p.data, NOME_CANAL[p.canal] || p.plataforma, p.loja, n(p.receita), n(p.taxas), p.taxaReal ? 'real' : 'estimada', n(p.imposto), n(p.insumos),
        p.incompleto ? '' : n(p.custo), p.incompleto ? '' : n(p.lucro), p.incompleto ? '' : String(p.margem).replace('.', ','), p.linhas.map((l) => `${l.quantidade}x ${l.sku}`).join(' + ')]);
    }
    const csv = '﻿' + linhas.map((l) => l.map((c) => `"${String(c ?? '').replace(/"/g, '""')}"`).join(';')).join('\r\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const el = document.createElement('a');
    el.href = url; el.download = `lucro-por-pedido-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(el); el.click(); el.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }

  $('#lcArq').onchange = async (e) => {
    const f = e.target.files[0];
    e.target.value = '';
    if (!f) return;
    const fbEl = $('#lcFb');
    fb(fbEl, 'Calculando…', 1, true);
    try {
      if (!window.precosCalc) throw new Error('A tela Preços não carregou. Atualize a página.');
      await window.precosCalc.carregar();
      const { pedidos, cancelados } = lerPedidos(await lerPlanilhaXlsx(await f.arrayBuffer()));
      if (!pedidos.length) throw new Error('Nenhum pedido com produto nessa planilha.');
      const linhas = pedidos.flatMap((p) => p.linhas.map((l) => ({ sku: l.sku, variacao: l.variacao, quantidade: l.quantidade })));
      const custos = [];
      for (let i = 0; i < linhas.length; i += 5000) custos.push(...await api('POST', '/lucro/custos', { linhas: linhas.slice(i, i + 5000) }));
      dados = { ...calcular(pedidos, custos), cancelados };
      fbEl.hidden = true;
      desenhar();
    } catch (err) { dados = null; desenhar(); fb(fbEl, esc(err.message), 0, true); }
  };

  $('#lcArea').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.id === 'lcCsv') { baixarCsv(); return; }
    if (b.dataset.v) { vista = b.dataset.v; desenhar(); }
  });

  ABAS.push('lucro');
  TITULOS.lucro = 'Lucro por pedido';
  const irPara = go;
  go = async function (t) { // eslint-disable-line no-global-assign
    if (t === 'lucro' && !ehAdmin()) t = 'bipar';
    await irPara(t);
    if (t === 'lucro' && tab === 'lucro') $('#bMais').classList.add('on');
  };
  if (typeof module !== 'undefined') module.exports = { lerPedidos, calcular };
})();
