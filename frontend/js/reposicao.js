// Tela Reposição (administrador): quanto cada produto vende por dia, quantos dias o saldo ainda dura,
// o que está parado na prateleira, a curva ABC e o pedido de compra pronto, separado por fornecedor.
let repJanela = 30;
let repCobertura = 30;
let repVista = 'repor';
let repDados = null;
const repPedido = {}; // ean -> quantidade escolhida (produto marcado para comprar)
let repPadraoAplicado = false; // marca os urgentes só na primeira carga

const REP_SIT = { repor: ['Repor', 'low'], zerado: ['Zerado', 'zero'], parado: ['Parado', 'parado'], inativo: ['Sem venda', 'inativo'], ok: ['', ''] };
const SEM_FORN = 'Sem fornecedor';
const dataCurta = (ms) => new Date(ms).toLocaleDateString('pt-BR');

async function reposicao() {
  marcarGrupo('#repJanela', repJanela);
  marcarGrupo('#repCob', repCobertura);
  marcarGrupo('#repVista', repVista);
  try {
    repDados = await api('GET', `/reposicao?janela=${repJanela}&cobertura=${repCobertura}&alerta=15&parado=60`);
  } catch (e) {
    $('#repTab').innerHTML = `<tr><td class="note">${esc(e.message)}</td></tr>`;
    return;
  }
  if (tab !== 'repo') return;
  // Na primeira vez, já deixa marcados os que precisam de compra agora, com a quantidade sugerida.
  if (!repPadraoAplicado) {
    repDados.itens.filter((i) => (i.status === 'repor' || i.status === 'zerado') && i.sugestao > 0).forEach((i) => { repPedido[i.ean] = i.sugestao; });
    repPadraoAplicado = true;
  }
  repKpis();
  repDesenhar();
}

function marcarGrupo(sel, valor) {
  document.querySelectorAll(sel + ' button').forEach((b) => b.classList.toggle('on', b.dataset.v === String(valor)));
}

function repKpis() {
  const r = repDados.resumo;
  const urgentes = r.repor + r.zerados;
  $('#repKpis').innerHTML =
    `<div class="kpi"><div class="k">Precisam de compra agora</div><div class="n">${urgentes}</div><span class="var">${r.zerados} zerado${r.zerados === 1 ? '' : 's'} · ${r.repor} acabando (até 15 dias ou abaixo do mínimo)</span></div>` +
    (r.valor_parado_centavos !== undefined ? `<div class="kpi"><div class="k">Dinheiro parado na prateleira</div><div class="n">${reais(r.valor_parado_centavos)}</div><span class="var">${r.parados} produto${r.parados === 1 ? '' : 's'} sem venda há 60 dias ou mais</span></div>` : '') +
    (r.valor_sugerido_centavos !== undefined ? `<div class="kpi"><div class="k">Pedido marcado (preço de custo)</div><div class="n" id="repKpiPedido">${reais(valorPedido())}</div><span class="var" id="repKpiPedidoSub"></span></div>` : '');
  atualizarKpiPedido();
}

function valorPedido() {
  if (!repDados) return 0;
  return repDados.itens.reduce((s, i) => s + (repPedido[i.ean] || 0) * (i.preco_custo_centavos || 0), 0);
}
function atualizarKpiPedido() {
  const el = $('#repKpiPedido');
  if (!el) return;
  el.textContent = reais(valorPedido());
  const un = Object.values(repPedido).reduce((s, q) => s + q, 0);
  const n = Object.keys(repPedido).length;
  $('#repKpiPedidoSub').textContent = n ? `${un} unidades em ${n} produto${n === 1 ? '' : 's'}` : 'marque produtos na lista para montar o pedido';
}

function repFiltrados() {
  const q = $('#repQ').value.trim().toLowerCase();
  let lista = repDados.itens.filter((i) => i.status !== 'inativo' || repVista === 'todos');
  if (repVista === 'repor') lista = lista.filter((i) => i.status === 'repor' || i.status === 'zerado' || repPedido[i.ean] !== undefined);
  if (repVista === 'parados') lista = lista.filter((i) => i.status === 'parado');
  if (repVista === 'abc') lista = lista.filter((i) => i.curva);
  if (q) lista = lista.filter((i) => [i.nome, i.ean, i.sku, i.fornecedor].join(' ').toLowerCase().includes(q));
  const ordem = { zerado: 0, repor: 1, ok: 2, parado: 3, inativo: 4 };
  if (repVista === 'parados') return lista.sort((a, b) => (b.valor_estoque_centavos || 0) - (a.valor_estoque_centavos || 0) || b.dias_sem_venda - a.dias_sem_venda);
  if (repVista === 'abc') return lista.sort((a, b) => a.curva.localeCompare(b.curva) || b.vendidos_90 * (b.preco_custo_centavos || 0) - a.vendidos_90 * (a.preco_custo_centavos || 0));
  return lista.sort((a, b) => ordem[a.status] - ordem[b.status] || (a.dias_restantes ?? 1e9) - (b.dias_restantes ?? 1e9) || a.nome.localeCompare(b.nome));
}

const duracao = (i) => {
  if (i.saldo <= 0) return '<span class="sit zero">acabou</span>';
  if (i.dias_restantes === null) return '<span class="note">sem venda</span>';
  const cls = i.dias_restantes <= 7 ? 'zero' : i.dias_restantes <= 15 ? 'low' : '';
  return `<span class="sit ${cls}">${i.dias_restantes} dia${i.dias_restantes === 1 ? '' : 's'}</span>`;
};
const porDia = (m) => (m >= 10 ? Math.round(m) : m.toLocaleString('pt-BR', { maximumFractionDigits: 1 }));

function repDesenhar() {
  const r = repDados.resumo;
  const lista = repFiltrados();
  const desde = r.historico_desde ? ' Histórico de saídas desde ' + dataCurta(r.historico_desde) + '.' : '';
  const NOTAS = {
    repor: `Zerados e os que acabam em até 15 dias (ou estão abaixo do mínimo). "Comprar" é o que falta para durar ${repCobertura} dias, pela média dos últimos ${repJanela} dias.`,
    todos: 'Todos os produtos. Marque qualquer um para incluir no pedido.',
    parados: 'Produtos com saldo e sem nenhuma saída há 60 dias ou mais, do maior valor parado para o menor. Bons candidatos a promoção ou kit.',
    abc: 'Curva ABC dos últimos 90 dias, pelo valor de custo do que saiu: A = produtos que somam 80% do valor, B = os próximos 15%, C = o resto.',
  };
  $('#repNota').textContent = NOTAS[repVista] + desde + (r.vendidos_sem_custo ? ` ${r.vendidos_sem_custo} produto(s) vendidos estão sem preço de custo e ficam fora da curva ABC.` : '');

  // Resumo da curva ABC
  $('#repAbc').innerHTML = repVista === 'abc' && r.abc ? (() => {
    const total = r.abc.A.valor_centavos + r.abc.B.valor_centavos + r.abc.C.valor_centavos || 1;
    return '<div class="abc">' + ['A', 'B', 'C'].map((k) => `<div class="abc-c abc-${k}"><b>${k}</b><span>${r.abc[k].produtos} produto${r.abc[k].produtos === 1 ? '' : 's'}</span><span>${Math.round((r.abc[k].valor_centavos / total) * 100)}% do valor · ${reais(r.abc[k].valor_centavos)}</span></div>`).join('') + '</div>';
  })() : '';

  const adm = ehAdmin();
  let cab, linha;
  if (repVista === 'parados') {
    cab = '<tr><th class="ck"></th><th>Produto</th><th class="num">Saldo</th><th class="num">Sem venda há</th>' + (adm ? '<th class="num">Valor parado</th>' : '') + '</tr>';
    linha = (i) => `<td><span class="p">${esc(i.nome)}</span><span class="sub">${esc(i.fornecedor || SEM_FORN)} · ${esc(i.ean)}</span></td><td class="num">${i.saldo}</td><td class="num">${i.dias_sem_venda} dias</td>` +
      (adm ? `<td class="num">${i.sem_custo ? '<span class="semcusto">sem custo</span>' : reais(i.valor_estoque_centavos)}</td>` : '');
  } else if (repVista === 'abc') {
    cab = '<tr><th class="ck"></th><th>Produto</th><th>Curva</th><th class="num">Saiu (90 dias)</th>' + (adm ? '<th class="num">Valor (custo)</th>' : '') + '<th class="num m-oculta">Dura</th></tr>';
    linha = (i) => `<td><span class="p">${esc(i.nome)}</span><span class="sub">${esc(i.fornecedor || SEM_FORN)}</span></td><td><span class="curva c${i.curva}">${i.curva}</span></td><td class="num">${i.vendidos_90}</td>` +
      (adm ? `<td class="num">${reais(i.vendidos_90 * i.preco_custo_centavos)}</td>` : '') + `<td class="num m-oculta">${duracao(i)}</td>`;
  } else {
    cab = '<tr><th class="ck"></th><th>Produto</th><th class="num">Saldo</th><th class="num m-oculta">Vende/dia</th><th class="num">Dura</th><th class="num">Comprar</th></tr>';
    linha = (i) => {
      const sit = REP_SIT[i.status];
      const q = repPedido[i.ean];
      return `<td><span class="p">${esc(i.nome)}${i.curva ? ` <span class="curva c${i.curva}" title="Curva ${i.curva}">${i.curva}</span>` : ''}</span>` +
        `<span class="sub">${esc(i.fornecedor || SEM_FORN)}${sit[0] && i.status !== 'zerado' && i.status !== 'repor' ? ' · <span class="sit ' + sit[1] + '">' + sit[0] + '</span>' : ''}${i.estoque_minimo ? ' · mín. ' + i.estoque_minimo : ''}${i.a_caminho ? ' · <span class="sit acaminho">' + i.a_caminho + ' a caminho</span>' : ''}</span></td>` +
        `<td class="num">${i.saldo}</td><td class="num m-oculta">${porDia(i.media_dia)}</td><td class="num">${duracao(i)}</td>` +
        `<td class="num"><input class="qtd-comprar" type="number" min="0" inputmode="numeric" data-q="${esc(i.ean)}" value="${q !== undefined ? q : i.sugestao}" aria-label="Quantidade para comprar de ${esc(i.nome)}"></td>`;
    };
  }
  const colunas = (cab.match(/<th/g) || []).length;
  $('#repTab').innerHTML = cab + (lista.map((i) => `<tr class="${repPedido[i.ean] !== undefined ? 'marcado' : ''}"><td class="ck"><input type="checkbox" data-m="${esc(i.ean)}" ${repPedido[i.ean] !== undefined ? 'checked' : ''} aria-label="Marcar ${esc(i.nome)}"></td>${linha(i)}</tr>`).join('')
    || `<tr><td colspan="${colunas}" class="note">${repVista === 'repor' ? 'Nenhum produto precisa de compra agora.' : 'Nenhum produto aqui.'}</td></tr>`);

  repLote();
  repPedidoDesenhar();
}

function repLote() {
  const n = Object.keys(repPedido).length;
  $('#repLote').hidden = !n || !ehAdmin();
  $('#repLoteTit').textContent = `${n} produto${n === 1 ? '' : 's'} marcado${n === 1 ? '' : 's'}`;
}

// Pedido de compra: marcados com quantidade > 0, agrupados por fornecedor.
function repGrupos() {
  const grupos = {};
  repDados.itens.forEach((i) => {
    const q = repPedido[i.ean];
    if (!q) return;
    const f = i.fornecedor || SEM_FORN;
    (grupos[f] = grupos[f] || []).push({ ...i, q });
  });
  return Object.entries(grupos).sort(([a], [b]) => (a === SEM_FORN) - (b === SEM_FORN) || a.localeCompare(b));
}

function repPedidoDesenhar() {
  const grupos = repGrupos();
  const adm = ehAdmin();
  if (!grupos.length) { $('#repPedido').innerHTML = '<p class="note">Nenhum produto marcado.</p>'; return; }
  $('#repPedido').innerHTML = grupos.map(([f, itens], gi) => {
    const un = itens.reduce((s, i) => s + i.q, 0);
    const val = itens.reduce((s, i) => s + i.q * (i.preco_custo_centavos || 0), 0);
    const semCusto = itens.some((i) => i.sem_custo);
    return `<div class="card pedido"><div class="pedido-topo"><div><b>${esc(f)}</b><span class="note"> · ${itens.length} produto${itens.length === 1 ? '' : 's'}, ${un} unidades${adm ? ' · ' + reais(val) + (semCusto ? ' (há itens sem custo)' : '') : ''}</span></div>` +
      `<button class="b g mini" type="button" data-copiar="${gi}">Copiar pedido</button></div>` +
      `<ul>${itens.map((i) => `<li><span>${esc(i.nome)}</span><b>${i.q}</b></li>`).join('')}</ul>` +
      (f === SEM_FORN ? '<p class="note">Marque estes produtos e use "Definir fornecedor dos marcados" para separar o pedido certo.</p>' : '') + '</div>';
  }).join('') + '<button class="b g" type="button" id="repCsv">Baixar pedido (.csv)</button>';
}

function textoPedido(f, itens) {
  const linhas = itens.map((i) => `• ${i.q}x ${i.nome}${i.ean ? ' (EAN ' + i.ean + ')' : ''}`);
  const un = itens.reduce((s, i) => s + i.q, 0);
  return `Pedido de compra${f === SEM_FORN ? '' : ' – ' + f} – ${new Date().toLocaleDateString('pt-BR')}\n\n${linhas.join('\n')}\n\nTotal: ${un} unidades`;
}

async function copiarTexto(t) {
  try { await navigator.clipboard.writeText(t); return true; } catch (e) {
    const a = document.createElement('textarea');
    a.value = t; a.style.position = 'fixed'; a.style.opacity = '0';
    document.body.appendChild(a); a.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch (x) { /* ignora */ }
    a.remove();
    return ok;
  }
}

// ---------- Eventos ----------
const repTrocar = (sel, fn) => { $(sel).onclick = (e) => { const b = e.target.closest('button[data-v]'); if (b) fn(b.dataset.v); }; };
repTrocar('#repJanela', (v) => { repJanela = Number(v); reposicao(); });
repTrocar('#repCob', (v) => { repCobertura = Number(v); reposicao(); });
repTrocar('#repVista', (v) => { repVista = v; marcarGrupo('#repVista', v); if (repDados) repDesenhar(); });
$('#repQ').oninput = () => { if (repDados) repDesenhar(); };

$('#repTab').addEventListener('change', (e) => {
  const ean = e.target.dataset.m || e.target.dataset.q;
  if (!ean || !repDados) return;
  const it = repDados.itens.find((i) => i.ean === ean);
  const linha = e.target.closest('tr');
  const campo = linha.querySelector('[data-q]');
  const marca = linha.querySelector('[data-m]');
  if (e.target.dataset.m !== undefined) {
    if (e.target.checked) repPedido[ean] = campo ? Math.max(0, parseInt(campo.value, 10) || 0) || it.sugestao || 1 : (it.sugestao || 1);
    else delete repPedido[ean];
    if (campo && e.target.checked) campo.value = repPedido[ean];
  } else {
    const q = Math.max(0, parseInt(e.target.value, 10) || 0);
    e.target.value = q;
    if (q > 0) { repPedido[ean] = q; marca.checked = true; } else { delete repPedido[ean]; marca.checked = false; }
  }
  linha.classList.toggle('marcado', repPedido[ean] !== undefined);
  atualizarKpiPedido();
  repLote();
  repPedidoDesenhar();
});

$('#repPedido').onclick = async (e) => {
  const b = e.target.closest('[data-copiar]');
  if (b) {
    const [f, itens] = repGrupos()[Number(b.dataset.copiar)];
    const ok = await copiarTexto(textoPedido(f, itens));
    b.textContent = ok ? 'Copiado ✓' : 'Não deu para copiar';
    setTimeout(() => { b.textContent = 'Copiar pedido'; }, 2500);
    return;
  }
  if (e.target.id === 'repCsv') {
    const aspas = (v) => '"' + String(v ?? '').replace(/"/g, '""') + '"';
    const num = (c) => (c / 100).toFixed(2).replace('.', ',');
    const linhas = ['Fornecedor;EAN;Produto;Quantidade;Saldo atual;Vende por dia;Custo unitario;Custo total'];
    repGrupos().forEach(([f, itens]) => itens.forEach((i) => linhas.push([f, i.ean, i.nome, i.q, i.saldo, String(i.media_dia).replace('.', ','),
      num(i.preco_custo_centavos || 0), num(i.q * (i.preco_custo_centavos || 0))].map(aspas).join(';'))));
    baixar('pedido-compra-' + new Date().toISOString().slice(0, 10) + '.csv', '﻿' + linhas.join('\n'));
  }
};

$('#repLoteOk').onclick = async () => {
  const eans = Object.keys(repPedido);
  const f = $('#repLoteForn').value.trim();
  if (!f) { fb($('#repLoteFb'), 'Digite o nome do fornecedor.', 0); return; }
  try {
    const r = await api('POST', '/fornecedor/lote', { eans, fornecedor: f });
    fb($('#repLoteFb'), `${r.atualizados} produto(s) agora são de ${esc(r.fornecedor)}.`, 1);
    $('#repLoteForn').value = '';
    await carregar();
    listaFornecedores();
    await reposicao();
  } catch (err) { fb($('#repLoteFb'), esc(err.message), 0); }
};
$('#repLoteLimpar').onclick = () => { Object.keys(repPedido).forEach((k) => delete repPedido[k]); repDesenhar(); atualizarKpiPedido(); };
