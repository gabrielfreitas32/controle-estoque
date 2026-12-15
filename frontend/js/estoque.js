// Tela Estoque: alertas do dia, valor (administrador), lista de produtos e kits possíveis.
// No computador a lista é uma tabela; no celular vira cartões com o saldo grande à direita.
const situacao = (p) => (st(p) === 'zero' ? 'Zerado' : st(p) === 'low' ? 'Abaixo do mínimo' : '');

function stock() {
  const q = $('#q').value.toLowerCase();
  const so = $('#low').checked;
  const todos = Object.values(S.products).sort((a, b) => a.name.localeCompare(b.name));
  const lista = todos.filter((p) => (!so || st(p)) && (!q || [p.name, p.ean, p.sku, p.loc].join(' ').toLowerCase().includes(q)));
  const baixos = todos.filter((p) => st(p) === 'low').length;
  const zerados = todos.filter((p) => st(p) === 'zero').length;

  $('#sum').innerHTML = `<span><b>${todos.length}</b> produto${todos.length === 1 ? '' : 's'}</span><span><b>${todos.reduce((s, p) => s + p.qty, 0)}</b> unidades</span>` +
    `<button type="button" class="low" data-filtro><b>${baixos}</b> abaixo do mínimo</button><button type="button" class="zero" data-filtro><b>${zerados}</b> zerado${zerados === 1 ? '' : 's'}</button>`;

  resumoEstoque();

  const adm = ehAdmin();
  $('#stock').innerHTML = '<tr><th>Produto</th><th>EAN</th><th>SKU</th><th>Local</th><th class="num">Saldo</th><th class="num">Mín.</th>' + (adm ? '<th class="num">Custo un.</th><th class="num">Valor em estoque</th>' : '') + '<th>Situação</th></tr>' +
    (lista.map((p) => `<tr class="${adm ? 'click' : ''}" data-e="${esc(p.ean)}"><td>${esc(p.name)}</td><td>${esc(p.ean)}</td><td>${esc(p.sku)}</td><td>${esc(p.loc)}</td><td class="num"><b>${p.qty}</b></td><td class="num">${p.min}</td>` +
      (adm ? `<td class="num">${p.cost ? reais(p.cost) : '<span class="semcusto">sem custo</span>'}</td><td class="num">${p.cost ? reais(p.val) : '—'}</td>` : '') +
      `<td>${st(p) ? `<span class="sit ${st(p)}">${st(p) === 'zero' ? 'Zerado' : 'Baixo'}</span>` : ''}</td></tr>`).join('')
      || `<tr><td colspan="${adm ? 9 : 7}" class="note">Nenhum produto encontrado.</td></tr>`);

  $('#stockCartoes').innerHTML = lista.map((p) => `<div class="cartao ${st(p)} ${adm ? 'click' : ''}" data-e="${esc(p.ean)}">` +
    `<div class="c-txt"><p class="c-nome">${esc(p.name)}</p><p class="c-sub">${[p.loc && 'Local ' + esc(p.loc), esc(p.ean), p.min ? 'mín. ' + p.min : ''].filter(Boolean).join(', ')}</p>` +
    (st(p) ? `<p class="c-sit">${situacao(p)}</p>` : '') + (adm && p.qty && !p.cost ? '<p class="semcusto">Sem preço de custo</p>' : '') + '</div>' +
    `<div class="c-num">${p.qty}</div></div>`).join('') || '<p class="note">Nenhum produto encontrado.</p>';

  $('#kstock').innerHTML = Object.values(S.kits).map((k) => {
    const n = Math.min(...k.items.map((i) => (S.products[i.ean] ? Math.floor(S.products[i.ean].qty / i.q) : 0)));
    // o componente que limita o kit aparece marcado
    const limite = k.items.map((i) => ({ i, n: S.products[i.ean] ? Math.floor(S.products[i.ean].qty / i.q) : 0 })).sort((a, b) => a.n - b.n)[0];
    const comp = k.items.map((i) => `<li class="${limite && i === limite.i && n <= 1 ? 'limita' : ''}">${i.q}× ${esc(S.products[i.ean]?.name || '(excluído)')}</li>`).join('');
    return `<div class="cartao ${n <= 0 ? 'zero' : ''}"><div class="c-txt"><p class="c-nome">${esc(k.name)}</p><p class="c-sub">Código ${esc(k.code)}</p><ul class="c-comp">${comp}</ul></div>` +
      `<div class="c-num">${n}<span>kit${n === 1 ? '' : 's'}</span></div></div>`;
  }).join('') || '<p class="note">Nenhum kit cadastrado.</p>';
}

// Um só pedido ao servidor: alertas do dia (todos veem) e valor do estoque (só administrador).
async function resumoEstoque() {
  let r;
  try { r = await api('GET', '/resumo'); } catch (e) { return; }
  const a = r.alertas_hoje || [];
  $('#alertas').hidden = !a.length;
  $('#alertas').innerHTML = a.length ? `<h3>Entraram em alerta hoje</h3><p class="note">Confira os anúncios destes produtos nas contas dos marketplaces.</p>` +
    `<ul>${a.map((p) => `<li class="${p.alerta === 'zerado' ? 'zero' : 'low'}"><span>${esc(p.nome)}</span><b>${p.alerta === 'zerado' ? 'Zerado' : `${p.saldo} (mín. ${p.estoque_minimo})`}</b></li>`).join('')}</ul>` : '';

  if (!ehAdmin() || r.valor_total_custo_centavos === undefined) return;
  const aviso = r.produtos_sem_custo_com_saldo
    ? `<p class="aviso">${r.produtos_sem_custo_com_saldo} ${r.produtos_sem_custo_com_saldo === 1 ? 'produto com saldo está sem preço de custo e não entra' : 'produtos com saldo estão sem preço de custo e não entram'} neste valor. Toque no produto para informar o custo.</p>` : '';
  const top = r.maiores_valores.length
    ? `<h4>Onde está o dinheiro</h4><ul class="top">${r.maiores_valores.map((m) => `<li style="--p:${r.valor_total_custo_centavos > 0 ? Math.max(1, Math.round(m.valor_centavos * 100 / r.valor_total_custo_centavos)) : 0}%"><span>${esc(m.nome)}</span><b>${reais(m.valor_centavos)}</b></li>`).join('')}</ul>` : '';
  $('#valor').hidden = false;
  $('#valor').innerHTML = `<p class="l">Valor do estoque a preço de custo</p><p class="n">${reais(r.valor_total_custo_centavos)}</p><p class="l2">${r.unidades} unidades em ${r.produtos} produtos</p>${aviso}${top}`;
}
const valorTotal = resumoEstoque; // nome antigo, caso alguma tela ainda chame

$('#q').oninput = stock;
$('#low').onchange = stock;
$('#sum').onclick = (e) => { if (e.target.closest('[data-filtro]')) { $('#low').checked = !$('#low').checked; stock(); } };
const editarProduto = (e) => {
  const el = e.target.closest('[data-e]');
  if (el && ehAdmin()) { go('cadastro'); fillForm(S.products[el.dataset.e]); }
};
$('#stock').onclick = editarProduto;
$('#stockCartoes').onclick = editarProduto;
