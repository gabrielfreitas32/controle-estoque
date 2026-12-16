// Tela Cadastro (somente administrador): produtos e kits.
const PRODUTO_VAZIO = { ean: '', name: '', sku: '', loc: '', min: 0, qty: 0, cost: 0, forn: '' };

// Sugestões de fornecedor: os que já estão cadastrados (cadastro e Reposição usam a mesma lista).
function listaFornecedores() {
  const nomes = [...new Set(Object.values(S.products).map((p) => p.forn).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  $('#dlForn').innerHTML = nomes.map((n) => `<option value="${esc(n)}">`).join('');
}

function fillForm(p, isNew) {
  editing = isNew ? null : p.ean;
  delArm = false;
  $('#pTitle').textContent = editing ? 'Editar produto' : 'Novo produto';
  $('#pEan').value = p.ean; $('#pName').value = p.name; $('#pSku').value = p.sku || '';
  $('#pLoc').value = p.loc || ''; $('#pMin').value = p.min || 0; $('#pQty').value = p.qty || 0;
  $('#pCost').value = p.cost ? (p.cost / 100).toFixed(2).replace('.', ',') : '';
  $('#pForn').value = p.forn || '';
  listaFornecedores();
  $('#pDel').hidden = !editing;
  $('#pDel').textContent = 'Excluir';
  $('#pEan').readOnly = !!editing;
}

$('#pClear').onclick = () => { fillForm(PRODUTO_VAZIO, true); $('#pFb').hidden = true; };

$('#pSave').onclick = async () => {
  const f = $('#pFb');
  const dados = {
    ean: $('#pEan').value.trim(), nome: $('#pName').value.trim(), sku: $('#pSku').value.trim(),
    localizacao: $('#pLoc').value.trim(), estoque_minimo: $('#pMin').value, saldo: $('#pQty').value,
    preco_custo: $('#pCost').value.trim(), fornecedor: $('#pForn').value.trim(),
  };
  try {
    if (editing) await api('PUT', '/produtos/' + encodeURIComponent(editing), dados);
    else await api('POST', '/produtos', dados);
    await carregar();
    fb(f, 'Produto salvo: ' + esc(dados.nome), 1);
    fillForm(PRODUTO_VAZIO, true);
    kitRows();
  } catch (e) { fb(f, esc(e.message), 0); }
};

// Exclusão em duas etapas: o primeiro clique pede confirmação.
$('#pDel').onclick = async () => {
  if (!delArm) { delArm = true; $('#pDel').textContent = 'Confirmar exclusão'; return; }
  try {
    await api('DELETE', '/produtos/' + encodeURIComponent(editing));
    await carregar();
    fb($('#pFb'), 'Produto excluído.', 1);
    fillForm(PRODUTO_VAZIO, true);
  } catch (e) {
    delArm = false; $('#pDel').textContent = 'Excluir';
    fb($('#pFb'), esc(e.message), 0);
  }
};

/* ---------- Kits ---------- */
function linhasDoKit() {
  return [...$('#kItems').querySelectorAll('.kit')].map((r) => ({ ean: r.querySelector('select').value, q: r.querySelector('input').value }));
}

function kitRows(manter) {
  const atuais = manter || linhasDoKit();
  const linhas = atuais.length ? atuais : [{ ean: '', q: 1 }];
  const opcoes = Object.values(S.products).sort((a, b) => a.name.localeCompare(b.name))
    .map((p) => `<option value="${esc(p.ean)}">${esc(p.name)} (${esc(p.ean)})</option>`).join('');
  $('#kItems').innerHTML = linhas.map((l) =>
    `<div class="kit"><select aria-label="Produto"><option value="">Produto…</option>${opcoes}</select><input type="number" min="1" value="${l.q || 1}" aria-label="Quantidade"><button class="b g" type="button" data-x aria-label="Tirar do kit">Tirar</button></div>`).join('');
  $('#kItems').querySelectorAll('select').forEach((s, i) => { s.value = linhas[i].ean || ''; });
}

$('#kAdd').onclick = () => kitRows([...linhasDoKit(), { ean: '', q: 1 }]);

// Bipar o componente: soma 1 se ele já está no kit; senão, entra numa linha nova.
$('#kScan').addEventListener('keydown', (e) => {
  if (e.key !== 'Enter') return;
  e.preventDefault();
  const p = find(e.target.value);
  const aviso = $('#kScanFb');
  if (!p) { beep(0); aviso.className = 'note k-fb er'; aviso.textContent = 'EAN não cadastrado: ' + e.target.value.trim(); e.target.select(); return; }
  const linhas = linhasDoKit().filter((l) => l.ean);
  const ja = linhas.find((l) => l.ean === p.ean);
  if (ja) ja.q = (parseInt(ja.q, 10) || 0) + 1; else linhas.push({ ean: p.ean, q: 1 });
  kitRows(linhas);
  beep(1);
  aviso.className = 'note k-fb ok';
  aviso.textContent = `${p.name}: ${ja ? ja.q : 1} no kit`;
  e.target.value = '';
});
$('#kItems').onclick = (e) => {
  if (e.target.dataset.x === undefined) return;
  e.target.closest('.kit').remove();
  if (!$('#kItems').children.length) kitRows([]);
};

$('#kSave').onclick = async () => {
  const f = $('#kFb');
  const itens = linhasDoKit().filter((l) => l.ean).map((l) => ({ ean: l.ean, quantidade: l.q }));
  try {
    await api('POST', '/kits', { codigo: $('#kCode').value.trim(), nome: $('#kName').value.trim(), itens });
    await carregar();
    fb(f, 'Kit salvo: ' + esc($('#kCode').value.trim().toUpperCase()), 1);
    $('#kCode').value = ''; $('#kName').value = ''; $('#kScanFb').textContent = '';
    kitRows([]); kitList();
  } catch (e) { fb(f, esc(e.message), 0); }
};

function kitList() {
  $('#kList').innerHTML = '<tr><th>Kit</th><th>Código</th><th></th></tr>' +
    (Object.values(S.kits).map((k) => `<tr><td><span class="p">${esc(k.name)}</span><span class="sub">${k.items.map((i) => i.q + '× ' + esc(S.products[i.ean]?.name || '(excluído)')).join('<br>')}</span></td><td>${esc(k.code)}</td><td class="num"><button class="b g mini" type="button" data-k="${esc(k.code)}">Excluir</button></td></tr>`).join('')
      || '<tr><td colspan="3" class="note">Nenhum kit.</td></tr>');
}

$('#kList').onclick = async (e) => {
  const codigo = e.target.dataset.k;
  if (!codigo) return;
  if (e.target.textContent === 'Excluir') { e.target.textContent = 'Confirmar'; return; }
  try { await api('DELETE', '/kits/' + encodeURIComponent(codigo)); await carregar(); kitList(); }
  catch (err) { fb($('#kFb'), esc(err.message), 0); }
};

// ---- Importar kits da exportação do UpSeller (Produtos do Armazém → KIT → Exportar) ----
// Colunas usadas: "KIT SKU", "Título", "SKU de Produto" (EAN ou SKU interno) e "Qtd. SKU de Produto". Uma linha por componente.
$('#kImpBtn').onclick = () => $('#kImpArq').click();
$('#kImpArq').onchange = async (e) => {
  const arq = e.target.files[0];
  e.target.value = '';
  if (!arq) return;
  const f = $('#kImpFb');
  try {
    const linhas = await lerPlanilhaXlsx(await arq.arrayBuffer());
    const cab = (linhas[0] || []).map((c) => String(c).trim().toLowerCase());
    const col = (nome) => cab.indexOf(nome);
    const [cK, cT, cS, cQ] = [col('kit sku'), col('título'), col('sku de produto'), col('qtd. sku de produto')];
    if (cK < 0 || cS < 0) throw new Error('Não parece a exportação de KITs do UpSeller (faltam as colunas "KIT SKU" e "SKU de Produto").');
    const kits = new Map();
    for (const l of linhas.slice(1)) {
      const cod = String(l[cK] || '').trim().toUpperCase();
      if (!cod) continue;
      if (!kits.has(cod)) kits.set(cod, { nome: String(l[cT] || cod).trim().slice(0, 120), itens: [], faltam: [] });
      const k = kits.get(cod);
      const sku = String(l[cS] || '').trim();
      const p = find(sku);
      const q = Math.max(1, Math.round(Number(String(l[cQ] || '1').replace(',', '.')) || 1));
      if (!p) { k.faltam.push(sku); continue; }
      const ja = k.itens.find((i) => i.ean === p.ean);
      if (ja) ja.quantidade += q; else k.itens.push({ ean: p.ean, quantidade: q });
    }
    const r = { novos: [], ja: [], falta: [], erro: [] };
    for (const [codigo, k] of kits) {
      if (S.kits[codigo]) { r.ja.push(codigo); continue; }
      if (k.faltam.length || !k.itens.length) { r.falta.push(`${codigo} (${k.nome.slice(0, 50)}): produto ${k.faltam.join(', ')} não cadastrado`); continue; }
      fb(f, `Cadastrando kits… ${r.novos.length + 1} de ${kits.size}`, 1, true);
      try { await api('POST', '/kits', { codigo, nome: k.nome, itens: k.itens }); r.novos.push(codigo); }
      catch (err) { r.erro.push(`${codigo}: ${err.message}`); }
    }
    await carregar();
    kitList();
    const lista = (t, xs) => (xs.length ? `<p><b>${t}</b></p><ul>${xs.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : '');
    f.innerHTML = `<div><p><b>${r.novos.length} kit(s) cadastrados.</b> ${r.ja.length ? r.ja.length + ' já existiam e não mudaram.' : ''}</p>` +
      lista('Não cadastrados: falta o produto no estoque (cadastre o produto e importe de novo)', r.falta) + lista('Erro', r.erro) + '</div>';
    f.className = 'fb ' + (r.novos.length || r.ja.length ? 'ok' : 'er');
    f.hidden = false;
  } catch (err) { fb(f, esc(err.message), 0, true); }
};
