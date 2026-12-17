// Tela Preços: preço mínimo de venda por marketplace, a partir do preço de custo.
// Carregar depois do main.js. Só administradores veem. Os ajustes ficam salvos neste navegador.
(() => {
  // ---- Taxas (conferidas em 15/12/2026). Quando um marketplace mudar a tabela, altere aqui. ----
  // Valores em centavos; "ate" é o último preço da faixa.
  const SEM_LIMITE = 99999999;
  // Padrão de fábrica. A tabela em uso vem do servidor (editável na tela, vale para todos os aparelhos).
  const SHOPEE = [{ ate: 7999, pct: 20, fixo: 450 }, { ate: 9999, pct: 14, fixo: 1600 }, { ate: 19999, pct: 14, fixo: 2000 }, { ate: SEM_LIMITE, pct: 14, fixo: 2600 }];
  const TIKTOK = [{ ate: 4999, pct: 10, fixo: 400 }, { ate: SEM_LIMITE, pct: 6, fixo: 600 }];
  const TIKTOK_FRETE = { pct: 6, teto: 5000 };
  const ML_ATE = [1899, 4899, 7899, 9999, 11999, 14999, 19999, SEM_LIMITE];
  const ML_ENVIO = [
    ['Até 300 g', [565, 685, 815, 1295, 1495, 1695, 1905, 2165]],
    ['300 a 500 g', [595, 695, 825, 1385, 1615, 1815, 2045, 2325]],
    ['500 g a 1 kg', [605, 715, 845, 1445, 1685, 1905, 2135, 2445]],
    ['1 a 1,5 kg', [615, 735, 865, 1475, 1715, 1945, 2175, 2545]],
    ['1,5 a 2 kg', [625, 745, 875, 1505, 1765, 1985, 2225, 2555]],
    ['2 a 3 kg', [635, 865, 915, 1645, 1915, 2165, 2435, 2705]],
  ];
  const TAB_PADRAO = { shopee: SHOPEE, tiktok: TIKTOK, tiktokFrete: TIKTOK_FRETE, mlAte: ML_ATE, mlEnvio: ML_ENVIO, conferidas_em: '2026-12-15' };
  let T = JSON.parse(JSON.stringify(TAB_PADRAO));
  const PADRAO = { imposto: 6, insumos: 1, lucro: 20, mlTipo: 'classico', mlClassico: 14, mlPremium: 19, ttFrete: true, ttAfiliado: 5, peso: 2, pesos: {} };
  const CHAVE = 'estoque_precos';

  // ---- Cálculo ----
  // Valor digitado → número. Vírgula e ponto valem igual (45,90 = 45.90); se tiver os dois, o último é o dos centavos (1.250,90 = 1,250.90).
  const numBr = (v) => {
    let t = String(v ?? '').trim().replace(/\s|R\$/g, '').replace(/,/g, '.');
    const i = t.lastIndexOf('.');
    if (i >= 0) t = t.slice(0, i).replace(/\./g, '') + t.slice(i);
    return t === '' ? NaN : Number(t);
  };
  const parte = (p, pct) => Math.round((p * pct) / 100);
  function faixas(canal, a, peso) {
    if (canal === 'shopee') return T.shopee;
    if (canal === 'tiktok') return T.tiktok;
    const pct = a.mlTipo === 'premium' ? a.mlPremium : a.mlClassico;
    const linha = T.mlEnvio[Math.min(peso, T.mlEnvio.length - 1)][1];
    return T.mlAte.map((ate, i) => ({ ate, pct, fixo: linha[i] }));
  }
  function taxas(canal, p, a, peso) {
    const f = faixas(canal, a, peso).find((x) => p <= x.ate);
    // Itens muito baratos: a parte fixa é no máximo metade do preço (Shopee e Mercado Livre).
    const fixo = canal === 'tiktok' ? f.fixo : Math.min(f.fixo, Math.round(p / 2));
    const frete = canal === 'tiktok' && a.ttFrete ? Math.min(parte(p, T.tiktokFrete.pct), T.tiktokFrete.teto) : 0;
    return parte(p, f.pct) + fixo + frete + afiliado(canal, p, a);
  }
  // Comissão do afiliado no TikTok Shop (sobre o preço do produto). 0 = venda sem afiliado.
  function afiliado(canal, p, a) { return canal === 'tiktok' ? parte(p, a.ttAfiliado || 0) : 0; }
  const lucroEm = (canal, p, custo, a, peso) => p - taxas(canal, p, a, peso) - parte(p, a.imposto) - custo - Math.round(a.insumos * 100);

  // Menor preço que atinge o lucro desejado, e as faixas acima dele em que a taxa sobe e o lucro volta a ficar abaixo.
  function precoMinimo(canal, custo, a, peso) {
    const alvo = Math.round((custo * a.lucro) / 100);
    const serve = (p) => lucroEm(canal, p, custo, a, peso) >= alvo;
    let min = null;
    const evitar = [];
    let ini = 1;
    for (const f of faixas(canal, a, peso)) {
      const pct = f.pct + a.imposto + (canal === 'tiktok' ? (a.ttFrete ? T.tiktokFrete.pct : 0) + (a.ttAfiliado || 0) : 0);
      if (pct >= 95) return null;
      let p = Math.max(ini, Math.floor((custo + Math.round(a.insumos * 100) + alvo) / (1 - pct / 100)));
      // Começa perto da resposta (sem a parte fixa) e sobe até servir.
      while (p <= f.ate && !serve(p)) p++;
      if (p <= f.ate) { while (p > ini && serve(p - 1)) p--; }
      if (min === null) { if (p <= f.ate) min = p; } else if (p > ini) evitar.push([ini, Math.min(p - 1, f.ate)]);
      if (f.ate === SEM_LIMITE) break;
      ini = f.ate + 1;
    }
    return min === null ? null : { min, evitar, lucro: lucroEm(canal, min, custo, a, peso) };
  }

  if (typeof document === 'undefined') { module.exports = { precoMinimo, lucroEm, PADRAO }; return; }

  // ---- Tela ----
  let a = { ...PADRAO };
  try { a = { ...PADRAO, ...JSON.parse(localStorage.getItem(CHAVE) || '{}') }; } catch (e) { /* usa o padrão */ }
  let meta = null;        // quem salvou e quando
  let doServidor = false; // já leu a tabela do servidor
  let espera = null;
  const pacote = () => ({ ...T, ajustes: a });
  async function enviar() {
    try { const r = await api('PUT', '/taxas', pacote()); meta = r; mostrarMeta(); } catch (e) { fb($('#prTaxFb'), 'Não salvou no sistema: ' + esc(e.message), 0, true); }
  }
  // Ajustes valem para todos os aparelhos: guarda no servidor (e uma cópia neste navegador, para abrir rápido).
  const salvar = () => {
    try { localStorage.setItem(CHAVE, JSON.stringify(a)); } catch (e) { /* sem armazenamento */ }
    if (!doServidor) return;
    clearTimeout(espera);
    espera = setTimeout(enviar, 700);
  };
  // Lê a tabela do servidor. Na primeira vez (nada salvo ainda), sobe a deste navegador.
  async function carregarTaxas() {
    try {
      const r = await api('GET', '/taxas');
      if (r.taxas) {
        T = { shopee: r.taxas.shopee, tiktok: r.taxas.tiktok, tiktokFrete: r.taxas.tiktokFrete, mlAte: r.taxas.mlAte, mlEnvio: r.taxas.mlEnvio, conferidas_em: r.taxas.conferidas_em };
        a = { ...PADRAO, ...r.taxas.ajustes };
        meta = r;
        doServidor = true;
      } else {
        doServidor = true;
        await enviar();
      }
    } catch (e) { /* sem conexão: usa a cópia deste navegador */ }
    if (document.querySelector('#prImposto')) { $('#prPeso').innerHTML = pesos(a.peso); preencher(); mostrarMeta(); }
  }
  // A tela Lucro usa as mesmas taxas e os mesmos ajustes (imposto, insumos, Mercado Livre, frete do TikTok).
  window.precosCalc = { taxas, afiliado, faixas, lucroEm, precoMinimo, config: () => a, carregar: () => carregarTaxas() };
  const pesos = (sel) => T.mlEnvio.map(([n], i) => `<option value="${i}"${i === sel ? ' selected' : ''}>${n}</option>`).join('');
  const num = (id, rot) => `<div><label for="${id}">${rot}</label><input id="${id}" inputmode="decimal" autocomplete="off"></div>`;

  document.head.insertAdjacentHTML('beforeend', `<style>
.pr-kitv{display:block;font-size:13.5px;font-weight:600;margin-top:4px}#prDetArea{margin-top:4px}.pr-kitcampos{margin-top:14px;max-width:560px}.pr-kitsoma{display:block;margin-top:6px;font-size:13px;color:var(--mut)}.pr-kitres{margin-top:14px!important}.pr-kitpeso{margin:14px 0 0}.pr-kitpeso>div{max-width:340px}.pr-kitres{display:grid;grid-template-columns:repeat(2,1fr);gap:12px;margin-top:4px}.pr-kitres .pr-kitml{grid-column:1/-1}
.pr-kitbox{border:1px solid var(--line2);border-radius:12px;padding:12px 14px}.pr-kitn{display:block;color:var(--mut);font-size:13px}
.pr-kitp{display:block;font-size:24px;font-weight:700;margin:2px 0}.pr-kitbox .sub{display:block;font-size:12px;color:var(--mut)}.pr-kitbox .evita{color:var(--warn)}
.pr-kitres .pr-kitobs{grid-column:1/-1;margin:2px 0 0}@media (max-width:760px){.pr-kitres{grid-template-columns:1fr}}
#prDet{margin:0 0 14px}.pr-ajtop{margin-top:10px}
#prTab td{vertical-align:top}#prTab .p{white-space:normal;min-width:11em;display:block;font-weight:550}
#prTab .sub{display:block;font-size:12px;color:var(--mut);margin-top:2px}#prTab .preco{font-size:15.5px;font-weight:650}
#prTab .evita{color:var(--warn)}#prTab select{width:auto;padding:5px 8px;font-size:13px}
#t-precos .so-alerta{margin-top:14px}.pr-sim .note{margin:4px 0 10px}.pr-sim .row{margin-bottom:10px}.pr-sim-prod{flex:2}
#prSimTab td:first-child{color:var(--mut)}#prSimTab .pr-total td{border-top:1px solid var(--line2);font-size:15px}#prSimTab .pr-total td:first-child{color:var(--tx)}
.pr-taxgrid{display:grid;grid-template-columns:1fr 1fr;gap:18px;margin:10px 0 14px}.pr-taxtab{margin:8px 0}.pr-taxtab td,.pr-taxtab th{padding:6px 8px}
#prTaxEd{margin-top:14px;padding-top:14px;border-top:1px solid var(--line)}#prTaxEditar{margin-top:10px}.pr-taxfim{align-items:end;margin-top:12px}
@media (max-width:760px){.pr-taxgrid{grid-template-columns:1fr}}.pr-frete{display:flex;align-items:flex-end}.pr-frete .so-alerta{margin:0 0 12px}.pr-neg{color:var(--err)}.pr-pos{color:var(--ok)}#prQ{margin-bottom:12px}#t-precos .card .row+.note{margin:14px 0 0}</style>`);

  const tela = document.createElement('section');
  tela.id = 't-precos';
  tela.hidden = true;
  tela.innerHTML = `<div class="card pr-kit"><div class="periodos" id="prKitCanal" role="group" aria-label="Plataforma"><button type="button" data-c="todas" class="on">Todas</button><button type="button" data-c="shopee">Shopee</button><button type="button" data-c="tiktok">TikTok Shop</button><button type="button" data-c="ml">Mercado Livre</button></div><div class="pr-kitcampos"><label for="prKitCusto">Custo dos produtos (R$)</label><input id="prKitCusto" autocomplete="off" placeholder="Um produto: 45,90   ·   Kit: 12,50 + 8,90 + 20"><span class="sub pr-kitsoma" id="prKitSoma"></span></div>
<div id="prKitRes" class="pr-kitres" aria-live="polite"></div><div class="row pr-kitpeso" id="prKitPesoLin"><div><label for="prKitPeso">Peso com embalagem (frete do Mercado Livre)</label><select id="prKitPeso"></select></div></div></div>
<button class="b g mini" type="button" id="prDet" aria-expanded="false">Detalhes</button>
<div id="prDetArea" hidden>
<div class="card pr-sim"><b>Simulador: vou vender por quanto?</b><p class="note">Escolha o produto (ou digite o custo) e o preço de venda: aparece quanto sobra em cada plataforma.</p>
<div class="row"><div class="pr-sim-prod"><label for="prSimProd">Produto</label><input id="prSimProd" list="prSimLista" autocomplete="off" placeholder="Nome, SKU ou EAN"><datalist id="prSimLista"></datalist></div>
${num('prSimCusto', 'Custo (R$)')}${num('prSimPreco', 'Preço de venda (R$)')}</div>
<div class="periodos" id="prSimCanal" role="group" aria-label="Plataforma"><button type="button" data-c="todas" class="on">Todas</button><button type="button" data-c="shopee">Shopee</button><button type="button" data-c="tiktok">TikTok Shop</button><button type="button" data-c="ml">Mercado Livre</button></div><div class="tw"><table id="prSimTab"></table></div></div>
<div class="card" id="prAjustes"><b>Custos e taxas usados nas contas</b><div class="row pr-ajtop">${num('prImposto', 'Imposto (% da venda)')}${num('prInsumos', 'Insumos por venda (R$)')}${num('prLucro', 'Lucro sobre o custo (%)')}</div>
<div class="row"><div><label for="prTipo">Anúncio no Mercado Livre</label><select id="prTipo"><option value="classico">Clássico</option><option value="premium">Premium</option></select></div>
${num('prMl', 'Comissão do Mercado Livre (%)')}<div><label for="prPeso">Peso padrão com embalagem</label><select id="prPeso">${pesos(a.peso)}</select></div></div>
<div class="row">${num('prAfiliado', 'Comissão de afiliado no TikTok (%)')}<div class="pr-frete"><label class="so-alerta"><input type="checkbox" id="prFrete"> Participo do programa de frete do TikTok Shop (mais 6%)</label></div></div>
<p class="note">Já inclui comissão, taxa fixa, no Mercado Livre o envio por Coleta, Agência ou Full com reputação verde e, no TikTok, a comissão do afiliado (coloque 0 para calcular venda sem afiliado). Não inclui cupom, anúncio pago nem taxa de campanha. <span id="prTaxMeta"></span></p>
<button class="b g mini" type="button" id="prTaxEditar">Ver e editar a tabela de taxas</button><div id="prTaxEd" hidden></div><div id="prTaxFb" class="fb" hidden></div></div>
<input id="prQ" type="search" placeholder="Buscar por nome, EAN ou SKU" aria-label="Buscar produto"><div class="tw"><table id="prTab"></table></div></div>`;
  $('#t-repo').after(tela);

  // Botões do menu: copia o de Reposição e troca nome e ícone.
  document.querySelectorAll('#nav [data-t="repo"], #dMais [data-t="repo"]').forEach((b) => {
    const n = b.cloneNode(true);
    n.dataset.t = 'precos';
    n.classList.remove('on');
    n.removeAttribute('aria-current');
    n.querySelector('svg').innerHTML = '<path d="M3 11.2V4.5A1.5 1.5 0 0 1 4.5 3h6.7a2 2 0 0 1 1.4.6l7.8 7.8a2 2 0 0 1 0 2.8l-6.2 6.2a2 2 0 0 1-2.8 0l-7.8-7.8a2 2 0 0 1-.6-1.4z"/><circle cx="7.8" cy="7.8" r="1.2"/>';
    n.querySelector('svg').setAttribute('viewBox', '0 0 24 24');
    const rot = n.querySelector('span');
    if (rot) rot.textContent = 'Preços'; else n.lastChild.textContent = 'Preços';
    n.hidden = !ehAdmin();
    b.after(n);
  });

  const br = (v) => String(v).replace('.', ',');
  const rs = (c) => (c / 100).toFixed(2).replace('.', ',');
  const dataBr = (iso) => (iso || '').split('-').reverse().join('/');
  function mostrarMeta() {
    const el = $('#prTaxMeta');
    if (!el) return;
    el.textContent = ` Taxas conferidas em ${dataBr(T.conferidas_em)}` + (meta && meta.usuario ? `; tabela salva por ${meta.usuario} em ${new Date(meta.atualizado_em).toLocaleDateString('pt-BR')}.` : '.');
  }

  // ---- Editor da tabela de taxas ----
  const inp = (attrs, val, w = 90) => `<input ${attrs} value="${esc(val)}" inputmode="decimal" autocomplete="off" style="width:${w}px;margin:0">`;
  const tabFaixas = (id, lista) => `<table class="pr-taxtab" data-faixas="${id}"><tr><th>Preço até (R$)</th><th class="num">Comissão (%)</th><th class="num">Taxa fixa (R$)</th></tr>` +
    lista.map((f, i) => `<tr><td>${i === lista.length - 1 ? 'acima disso' : inp('data-c="ate"', rs(f.ate))}</td><td class="num">${inp('data-c="pct"', br(f.pct), 70)}</td><td class="num">${inp('data-c="fixo"', rs(f.fixo))}</td></tr>`).join('') +
    '</table>';
  function abrirEditor() {
    const ed = $('#prTaxEd');
    ed.innerHTML = `<p class="note">Quando uma plataforma mudar as taxas, altere aqui e salve: vale na hora para todos os aparelhos, nos preços mínimos, no simulador e na tela Lucro. Valores em reais; a última faixa vale para qualquer preço acima da anterior.</p>
<div class="pr-taxgrid"><div><b>Shopee</b>${tabFaixas('shopee', T.shopee)}</div>
<div><b>TikTok Shop</b>${tabFaixas('tiktok', T.tiktok)}<p class="note">Programa de frete: ${inp('id="prTtPct"', br(T.tiktokFrete.pct), 60)} % com teto de R$ ${inp('id="prTtTeto"', rs(T.tiktokFrete.teto), 80)}</p></div></div>
<b>Mercado Livre: custo de envio por peso (R$)</b><p class="note">A comissão do anúncio Clássico ou Premium fica nos campos de cima.</p>
<div class="tw"><table class="pr-taxtab" id="prMlTab"><tr><th>Peso</th>${T.mlAte.map((ate, i) => `<th class="num">${i === T.mlAte.length - 1 ? 'acima' : 'até ' + inp('data-ml-ate', rs(ate), 70)}</th>`).join('')}</tr>` +
      T.mlEnvio.map(([nome, vals], r) => `<tr data-r="${r}"><td>${esc(nome)}</td>${vals.map((v) => `<td class="num">${inp('data-ml', rs(v), 70)}</td>`).join('')}</tr>`).join('') + `</table></div>
<div class="row pr-taxfim"><div><label for="prTaxData">Conferidas em</label><input type="date" id="prTaxData" value="${esc(T.conferidas_em)}"></div>
<div class="cp-acoes"><button class="b" type="button" id="prTaxSalvar">Salvar taxas</button><button class="b g" type="button" id="prTaxCancelar">Cancelar</button><button class="b g mini" type="button" id="prTaxPadrao">Voltar às taxas de 15/12/2026</button></div></div>`;
    ed.hidden = false;
    $('#prTaxEditar').hidden = true;
  }
  const centavos = (v) => { const n = numBr(v); return Number.isFinite(n) ? Math.round(n * 100) : NaN; };
  const numero = (v) => numBr(v);
  function lerEditor() {
    const faixasDe = (id) => [...document.querySelectorAll(`[data-faixas="${id}"] tr`)].slice(1).map((tr, i, todas) => ({
      ate: i === todas.length - 1 ? 99999999 : centavos(tr.querySelector('[data-c="ate"]').value),
      pct: numero(tr.querySelector('[data-c="pct"]').value),
      fixo: centavos(tr.querySelector('[data-c="fixo"]').value),
    }));
    const mlAte = [...document.querySelectorAll('[data-ml-ate]')].map((x) => centavos(x.value)).concat(99999999);
    const mlEnvio = T.mlEnvio.map(([nome], r) => [nome, [...document.querySelectorAll(`#prMlTab tr[data-r="${r}"] [data-ml]`)].map((x) => centavos(x.value))]);
    return { shopee: faixasDe('shopee'), tiktok: faixasDe('tiktok'), tiktokFrete: { pct: numero($('#prTtPct').value), teto: centavos($('#prTtTeto').value) }, mlAte, mlEnvio, conferidas_em: $('#prTaxData').value };
  }
  $('#prTaxEditar').onclick = abrirEditor;
  $('#prTaxEd').addEventListener('click', async (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.id === 'prTaxCancelar') { $('#prTaxEd').hidden = true; $('#prTaxEditar').hidden = false; return; }
    if (b.id === 'prTaxPadrao') { T = { ...JSON.parse(JSON.stringify(TAB_PADRAO)), conferidas_em: T.conferidas_em }; abrirEditor(); return; }
    if (b.id !== 'prTaxSalvar') return;
    b.disabled = true;
    try {
      const r = await api('PUT', '/taxas', { ...lerEditor(), ajustes: a });
      T = { shopee: r.taxas.shopee, tiktok: r.taxas.tiktok, tiktokFrete: r.taxas.tiktokFrete, mlAte: r.taxas.mlAte, mlEnvio: r.taxas.mlEnvio, conferidas_em: r.taxas.conferidas_em };
      meta = r;
      $('#prTaxEd').hidden = true; $('#prTaxEditar').hidden = false;
      mostrarMeta(); precos(); simular();
      fb($('#prTaxFb'), 'Taxas salvas. Já valem em todos os aparelhos.', 1);
    } catch (err) { b.disabled = false; fb($('#prTaxFb'), esc(err.message), 0, true); }
  });
  function preencher() {
    $('#prImposto').value = br(a.imposto); $('#prInsumos').value = br(a.insumos); $('#prLucro').value = br(a.lucro);
    $('#prTipo').value = a.mlTipo; $('#prMl').value = br(a.mlTipo === 'premium' ? a.mlPremium : a.mlClassico);
    $('#prPeso').value = a.peso; $('#prFrete').checked = a.ttFrete; $('#prAfiliado').value = br(a.ttAfiliado || 0);
  }
  function celula(canal, p, peso) {
    const r = precoMinimo(canal, p.cost, a, peso);
    if (!r) return '<td class="num">—</td>';
    return `<td class="num"><span class="preco">${reais(r.min)}</span><span class="sub">lucro ${reais(r.lucro)}</span>` +
      r.evitar.map(([i, f]) => `<span class="sub evita">evite ${reais(i)} a ${reais(f)}</span>`).join('') + '</td>';
  }
  function precos() {
    const q = $('#prQ').value.trim().toLowerCase();
    const lista = Object.values(S.products).filter((p) => !q || [p.name, p.ean, p.sku].join(' ').toLowerCase().includes(q)).sort((x, y) => x.name.localeCompare(y.name));
    $('#prTab').innerHTML = '<tr><th>Produto</th><th class="num">Custo</th><th class="num">Shopee</th><th class="num">TikTok Shop</th><th class="num">Mercado Livre</th><th>Peso (Mercado Livre)</th></tr>' +
      (lista.map((p) => {
        const peso = a.pesos[p.ean] ?? a.peso;
        return `<tr><td><span class="p">${esc(p.name)}</span><span class="sub">${esc(p.sku || p.ean)}</span></td>` + (p.cost
          ? `<td class="num">${reais(p.cost)}</td>${celula('shopee', p, peso)}${celula('tiktok', p, peso)}${celula('ml', p, peso)}<td><select data-e="${esc(p.ean)}" aria-label="Peso de ${esc(p.name)}">${pesos(peso)}</select></td>`
          : '<td class="num"><span class="semcusto">sem custo</span></td><td colspan="4" class="note">Informe o preço de custo no Cadastro.</td>') + '</tr>';
      }).join('') || '<tr><td colspan="6" class="note">Nenhum produto encontrado.</td></tr>');
  }

  const ligarNumero = (id, max, gravar) => {
    $(id).oninput = () => {
      const t = $(id).value.trim().replace(',', '.');
      const v = Number(t);
      const ok = t !== '' && v >= 0 && v <= max;
      $(id).setAttribute('aria-invalid', String(!ok));
      $(id).style.borderColor = ok ? '' : 'var(--err)';
      if (ok) { gravar(v); salvar(); precos(); simular(); }
    };
  };
  ligarNumero('#prImposto', 40, (v) => { a.imposto = v; });
  ligarNumero('#prInsumos', 1000, (v) => { a.insumos = v; });
  ligarNumero('#prLucro', 1000, (v) => { a.lucro = v; });
  ligarNumero('#prAfiliado', 50, (v) => { a.ttAfiliado = v; });
  ligarNumero('#prMl', 40, (v) => { a[a.mlTipo === 'premium' ? 'mlPremium' : 'mlClassico'] = v; });
  $('#prTipo').onchange = (e) => { a.mlTipo = e.target.value; salvar(); preencher(); precos(); simular(); };
  $('#prPeso').onchange = (e) => { a.peso = Number(e.target.value); salvar(); precos(); simular(); };
  $('#prFrete').onchange = (e) => { a.ttFrete = e.target.checked; salvar(); precos(); simular(); };
  $('#prQ').oninput = precos;
  $('#prTab').onchange = (e) => { const s = e.target.closest('select[data-e]'); if (s) { a.pesos = { ...a.pesos, [s.dataset.e]: Number(s.value) }; salvar(); precos(); } };

  // ---- Simulador: um preço de venda → quanto sobra em cada plataforma ----
  const lerReais = (id) => { const v = numBr($(id).value); return Number.isFinite(v) && v >= 0 ? Math.round(v * 100) : null; };
  let simEan = null;
  let simCanal = 'todas';
  function simular() {
    calcKit();
    const custo = lerReais('#prSimCusto');
    const preco = lerReais('#prSimPreco');
    if (custo === null || !preco) { $('#prSimTab').innerHTML = '<tr><td class="note">Informe o custo e o preço de venda.</td></tr>'; return; }
    const peso = (simEan && a.pesos[simEan]) ?? a.peso;
    const ins = Math.round(a.insumos * 100);
    const imp = parte(preco, a.imposto);
    const col = (canal) => {
      const tx = taxas(canal, preco, a, peso);
      const lucro = preco - tx - imp - ins - custo;
      const margem = Math.round((lucro / preco) * 1000) / 10;
      const min = custo ? precoMinimo(canal, custo, a, peso) : null;
      return { tx, af: afiliado(canal, preco, a), lucro, margem, min };
    };
    const cs = [['shopee', 'Shopee'], ['tiktok', 'TikTok Shop'], ['ml', 'Mercado Livre']].filter(([c]) => simCanal === 'todas' || c === simCanal).map(([c, n]) => [n, col(c)]);
    const linha = (rot, f, cls = 'pr-det') => `<tr class="${cls}"><td>${rot}</td>${cs.map(([, r]) => `<td class="num">${f(r)}</td>`).join('')}</tr>`;
    $('#prSimTab').innerHTML = `<tr><th></th>${cs.map(([n]) => `<th class="num">${n}</th>`).join('')}</tr>` +
      linha('Venda', () => reais(preco), '') +
      linha('Taxas da plataforma', (r) => '− ' + reais(r.tx - r.af)) +
      (cs.some(([n]) => n === 'TikTok Shop') && a.ttAfiliado ? linha(`Afiliado TikTok (${br(a.ttAfiliado)}%)`, (r) => (r.af ? '− ' + reais(r.af) : '—')) : '') +
      linha(`Imposto (${br(a.imposto)}%)`, () => '− ' + reais(imp)) +
      linha('Insumos', () => '− ' + reais(ins)) +
      linha('Custo do produto', () => '− ' + reais(custo)) +
      linha('<b>Sobra (lucro)</b>', (r) => `<b class="${r.lucro < 0 ? 'pr-neg' : 'pr-pos'}">${reais(r.lucro)}</b>`, 'pr-total pr-tot') +
      linha('Margem sobre a venda', (r) => `<span class="${r.lucro < 0 ? 'pr-neg' : ''}">${br(r.margem)}%</span>`, '') +
      (custo ? linha(`Preço mínimo (lucro de ${br(a.lucro)}% do custo)`, (r) => (r.min ? reais(r.min.min) : '—'), '') : '');
  }
  $('#prSimProd').oninput = () => {
    const v = $('#prSimProd').value.trim();
    const p = v ? find(v.includes('·') ? v.split('·').pop().trim() : v) : null;
    simEan = p ? p.ean : null;
    if (p && p.cost) $('#prSimCusto').value = br((p.cost / 100).toFixed(2));
    simular();
  };
  $('#prSimCanal').onclick = (e) => {
    const b = e.target.closest('[data-c]');
    if (!b) return;
    simCanal = b.dataset.c;
    document.querySelectorAll('#prSimCanal button').forEach((x) => x.classList.toggle('on', x === b));
    simular();
  };
  $('#prSimCusto').oninput = simular;
  $('#prSimPreco').oninput = simular;
  const listaSim = () => { $('#prSimLista').innerHTML = Object.values(S.products).filter((p) => p.cost).sort((x, y) => x.name.localeCompare(y.name)).map((p) => `<option value="${esc(p.name)} · ${esc(p.ean)}">`).join(''); };
  // ---- Calculadora de kit: custo → preço de venda em cada plataforma ----
  let kitPeso = null;
  let kitCanal = 'todas';
  function calcKit() {
    const sel = $('#prKitPeso');
    const peso = kitPeso ?? a.peso;
    if (sel.options.length !== T.mlEnvio.length || Number(sel.value) !== peso) sel.innerHTML = pesos(peso);
    $('#prKitPesoLin').hidden = kitCanal === 'shopee' || kitCanal === 'tiktok';
    // Aceita um valor só ou vários somados com "+" (kit).
    const partes = $('#prKitCusto').value.split('+').map((x) => x.trim()).filter(Boolean);
    const vals = partes.map((x) => { const v = numBr(x); return Number.isFinite(v) && v >= 0 ? Math.round(v * 100) : null; });
    const custo = vals.length && !vals.includes(null) ? vals.reduce((t, v) => t + v, 0) : null;
    $('#prKitSoma').textContent = custo && vals.length > 1 ? `Custo do kit: ${reais(custo)}` : '';
    if (!custo) { $('#prKitRes').innerHTML = ''; return; }
    const cs = [['shopee', 'Shopee'], ['tiktok', 'TikTok Shop'], ['ml', 'Mercado Livre']].filter(([c]) => kitCanal === 'todas' || c === kitCanal);
    $('#prKitRes').style.gridTemplateColumns = cs.length === 1 ? '1fr' : '';
    $('#prKitRes').innerHTML = cs.map(([c, n]) => {
      const r = precoMinimo(c, custo, a, peso);
      return `<div class="pr-kitbox${c === 'ml' ? ' pr-kitml' : ''}"><span class="pr-kitn">Vender ${c === 'shopee' ? 'na' : 'no'} ${n} por</span><span class="pr-kitp">${r ? reais(r.min) : '—'}</span>${r ? `<span class="sub">lucro de ${reais(r.lucro)}</span>` : ''}</div>`;
    }).join('') + `<p class="note pr-kitobs">Já com taxas, imposto, insumos e afiliado, e ${br(a.lucro)}% de lucro sobre o custo.</p>`;
  }
  $('#prDet').onclick = () => {
    const abre = $('#prDetArea').hidden;
    $('#prDetArea').hidden = !abre;
    $('#prDet').setAttribute('aria-expanded', String(abre));
    $('#prDet').textContent = abre ? 'Esconder detalhes' : 'Detalhes';
  };
  $('#prKitCusto').oninput = calcKit;
  $('#prKitCanal').onclick = (e) => {
    const b = e.target.closest('[data-c]');
    if (!b) return;
    kitCanal = b.dataset.c;
    document.querySelectorAll('#prKitCanal button').forEach((x) => x.classList.toggle('on', x === b));
    calcKit();
  };
  $('#prKitPeso').onchange = (e) => { kitPeso = Number(e.target.value); calcKit(); };

  preencher();

  ABAS.push('precos');
  TITULOS.precos = 'Preços';
  const irPara = go;
  go = async function (t) { // eslint-disable-line no-global-assign
    if (t === 'precos' && !ehAdmin()) t = 'bipar';
    await irPara(t);
    if (t === 'precos' && tab === 'precos') { $('#bMais').classList.add('on'); await carregarTaxas(); precos(); listaSim(); simular(); }
  };
})();
