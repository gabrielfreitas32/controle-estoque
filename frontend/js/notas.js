// Tela Entrada por nota (administrador): lê o XML da NF-e do fornecedor, liga cada produto da nota
// a um produto do estoque e dá a entrada de tudo de uma vez, atualizando o preço de custo.
let notaAtual = null; // { cab, linhas: [...] }

const nfTag = (el, nome) => el && el.getElementsByTagNameNS('*', nome)[0];
const nfTxt = (el, nome) => { const t = nfTag(el, nome); return t ? t.textContent.trim() : ''; };
const nfNum = (el, nome) => { const v = parseFloat(nfTxt(el, nome)); return Number.isFinite(v) ? v : 0; };
const gtinValido = (g) => /^\d{8,14}$/.test(g || '');
const nfDoc = (cnpj) => String(cnpj || '').replace(/\D/g, '').replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5');

// XML da NF-e -> cabeçalho e linhas com quantidade em unidades e custo unitário (frete, IPI e ST da nota rateados).
function lerNotaXml(xml) {
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  if (doc.getElementsByTagName('parsererror').length) throw new Error('O arquivo não é um XML válido.');
  const inf = nfTag(doc, 'infNFe');
  if (!inf) throw new Error('Esse XML não é de uma NF-e (não achei a nota dentro dele).');
  const chave = (nfTxt(doc, 'chNFe') || (inf.getAttribute('Id') || '').replace(/^NFe/, '')).replace(/\D/g, '');
  const ide = nfTag(inf, 'ide');
  const emit = nfTag(inf, 'emit');
  const cab = {
    chave, numero: nfTxt(ide, 'nNF'), serie: nfTxt(ide, 'serie'),
    emitida_em: (nfTxt(ide, 'dhEmi') || nfTxt(ide, 'dEmi')).slice(0, 10),
    cnpj: nfTxt(emit, 'CNPJ') || nfTxt(emit, 'CPF'),
    fornecedor: nfTxt(emit, 'xFant') || nfTxt(emit, 'xNome'),
    razao: nfTxt(emit, 'xNome'),
    valor: nfNum(nfTag(inf, 'ICMSTot'), 'vNF'),
  };
  const linhas = [...inf.getElementsByTagNameNS('*', 'det')].map((det, n) => {
    const p = nfTag(det, 'prod');
    const imp = nfTag(det, 'imposto');
    const cEAN = nfTxt(p, 'cEAN');
    const cEANTrib = nfTxt(p, 'cEANTrib');
    const qCom = nfNum(p, 'qCom');
    const qTrib = nfNum(p, 'qTrib');
    const total = nfNum(p, 'vProd') + nfNum(p, 'vFrete') + nfNum(p, 'vSeg') + nfNum(p, 'vOutro') - nfNum(p, 'vDesc')
      + nfNum(nfTag(imp, 'IPI'), 'vIPI') + nfNum(nfTag(imp, 'ICMS'), 'vICMSST');
    return { n: n + 1, cprod: nfTxt(p, 'cProd'), xprod: nfTxt(p, 'xProd'), cEAN, cEANTrib, uCom: nfTxt(p, 'uCom'), qCom, uTrib: nfTxt(p, 'uTrib'), qTrib, total };
  });
  if (!linhas.length) throw new Error('A nota não tem produtos.');
  return { cab, linhas };
}

// Para cada linha: qual produto do estoque é, e quantas unidades. Ordem: código já usado com esse fornecedor,
// EAN da unidade tributável, EAN comercial, SKU interno igual ao código do fornecedor.
function ligarNota(nota, vinculos) {
  const porCprod = Object.fromEntries(vinculos.map((v) => [v.cprod, v.ean]));
  for (const l of nota.linhas) {
    let ean = null; let por = '';
    const usaTrib = gtinValido(l.cEANTrib) && l.qTrib > 0;
    if (porCprod[l.cprod] && S.products[porCprod[l.cprod]]) { ean = porCprod[l.cprod]; por = 'código já usado com este fornecedor'; }
    else if (gtinValido(l.cEANTrib) && find(l.cEANTrib)) { ean = find(l.cEANTrib).ean; por = 'EAN da nota'; }
    else if (gtinValido(l.cEAN) && find(l.cEAN)) { ean = find(l.cEAN).ean; por = 'EAN da nota'; }
    else if (l.cprod && find(l.cprod)) { ean = find(l.cprod).ean; por = 'SKU igual ao código da nota'; }
    // Quantidade em unidades: se a unidade comercial é caixa e a tributável é unidade, usa a tributável.
    l.qtd = Math.max(1, Math.round(usaTrib ? l.qTrib : l.qCom || l.qTrib));
    l.ean = ean; l.por = por; l.incluir = !!ean;
  }
}

const NF_ORIGEM = {
  lembrado: 'Usado nas notas anteriores deste fornecedor.',
  produtos: 'Sugerido pelos produtos desta nota, que já são deste fornecedor.',
  nota: 'Nome que veio na nota. Troque se no sistema vocês usam outro nome.',
};
// Fornecedor no sistema: o já usado com este CNPJ; senão o que a maioria dos produtos da nota já tem; senão o nome da nota.
function nfFornecedorSugerido(nota, lembrado) {
  if (lembrado) return [lembrado, 'lembrado'];
  const conta = {};
  nota.linhas.forEach((l) => { const f = l.ean && S.products[l.ean] && S.products[l.ean].forn; if (f) conta[f] = (conta[f] || 0) + 1; });
  const [melhor] = Object.entries(conta).sort((a, b) => b[1] - a[1]);
  if (melhor) return [melhor[0], 'produtos'];
  return [nota.cab.fornecedor, 'nota'];
}

const custoUn = (l) => (l.qtd > 0 ? Math.round((l.total / l.qtd) * 100) : 0);
const rotProd = (p) => `${p.name} · ${p.ean}`;

async function notas() {
  try {
    const lista = await api('GET', '/notas');
    $('#notaHist').innerHTML = '<tr><th>Lançada em</th><th>Nota</th><th>Fornecedor</th><th class="num">Produtos</th><th class="num">Unidades</th><th class="num">Valor</th><th>Por</th></tr>' +
      (lista.map((n) => `<tr><td>${new Date(n.criado_em).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}</td><td>${esc(n.numero)}</td><td>${esc(n.fornecedor)}</td><td class="num">${n.itens}</td><td class="num">${n.unidades}</td><td class="num">${reais(n.valor_centavos)}</td><td>${esc(n.usuario)}</td></tr>`).join('')
      || '<tr><td colspan="7" class="note">Nenhuma nota lançada ainda.</td></tr>');
  } catch (e) { $('#notaHist').innerHTML = `<tr><td class="note">${esc(e.message)}</td></tr>`; }
  $('#dlFornNota').innerHTML = [...new Set(Object.values(S.products).map((p) => p.forn).filter(Boolean))].sort().map((f) => `<option value="${esc(f)}">`).join('');
  $('#dlProdNota').innerHTML = Object.values(S.products).sort((a, b) => a.name.localeCompare(b.name)).map((p) => `<option value="${esc(rotProd(p))}">`).join('');
}

function notaDesenhar(lancada) {
  const area = $('#notaArea');
  if (!notaAtual) { area.innerHTML = ''; return; }
  const { cab, linhas } = notaAtual;
  const sel = linhas.filter((l) => l.incluir && l.ean);
  const unidades = sel.reduce((s, l) => s + l.qtd, 0);
  const semProduto = linhas.filter((l) => !l.ean).length;
  area.innerHTML =
    `<div class="card nota-cab"><div><span class="cp-loja">${esc(nfDoc(cab.cnpj))}</span><b>${esc(cab.fornecedor)}</b>` +
    `<span class="note">NF ${esc(cab.numero)}${cab.serie ? ' série ' + esc(cab.serie) : ''} · emitida em ${esc(cab.emitida_em.split('-').reverse().join('/'))} · ${linhas.length} produto(s) · total da nota ${reais(Math.round(cab.valor * 100))}</span></div>` +
    (lancada ? `<p class="nota-aviso">Esta nota já teve entrada em ${new Date(lancada.criado_em).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}, por ${esc(lancada.usuario)}. Ela não entra duas vezes.</p>` : '') + '</div>' +
    (semProduto ? `<p class="nota-aviso nota-falta">${semProduto} produto(s) da nota não foram encontrados no estoque. Escolha o produto certo na coluna "No estoque" ou deixe desmarcado para não dar entrada.</p>` : '') +
    `<div class="tw log"><table id="notaTab"><tr><th class="ck"></th><th>Na nota</th><th>No estoque</th><th class="num">Unidades</th><th class="num">Custo un.</th></tr>` +
    linhas.map((l, i) => {
      const p = l.ean && S.products[l.ean];
      const c = custoUn(l);
      const dif = p && p.cost ? Math.round(((c - p.cost) / p.cost) * 100) : null;
      return `<tr data-i="${i}" class="${l.incluir && l.ean ? '' : 'fora'}"><td class="ck"><input type="checkbox" data-inc ${l.incluir && l.ean ? 'checked' : ''} ${l.ean ? '' : 'disabled'} aria-label="Dar entrada"></td>` +
        `<td><span class="p">${esc(l.xprod)}</span><span class="sub">cód. ${esc(l.cprod)}${gtinValido(l.cEAN) ? ' · EAN ' + esc(l.cEAN) : ''} · ${l.qCom} ${esc(l.uCom)}${l.uTrib && l.uTrib !== l.uCom ? ` = ${l.qTrib} ${esc(l.uTrib)}` : ''}</span></td>` +
        `<td><input list="dlProdNota" data-prod value="${p ? esc(rotProd(p)) : ''}" placeholder="Escolha o produto" class="${p ? '' : 'vazio'}">${l.por ? `<span class="sub">${esc(l.por)}</span>` : ''}</td>` +
        `<td class="num"><input type="number" min="1" data-qtd value="${l.qtd}" class="qtd-comprar"></td>` +
        `<td class="num"><b>${reais(c)}</b>${p ? `<span class="sub">${p.cost ? 'hoje ' + reais(p.cost) + (dif ? ` <span class="${dif > 0 ? 'nota-sobe' : 'nota-desce'}">${dif > 0 ? '▲' : '▼'}${Math.abs(dif)}%</span>` : '') : 'sem custo hoje'}</span>` : ''}</td></tr>`;
    }).join('') + '</table></div>' +
    `<div class="nota-forn"><label for="notaFornSis">Fornecedor no sistema</label>` +
    `<input id="notaFornSis" list="dlFornNota" value="${esc(notaAtual.fornSistema)}" autocomplete="off" placeholder="Ex.: Granado/Phebo">` +
    `<span class="note">${esc(NF_ORIGEM[notaAtual.fornOrigem] || '')} Fica guardado para as próximas notas deste CNPJ.</span></div>` +
    `<div class="nota-opc"><label><input type="checkbox" id="notaCusto" ${notaAtual.atualizarCusto ? 'checked' : ''}> Atualizar o preço de custo com o valor da nota (com frete, IPI e ST rateados)</label>` +
    `<label><input type="checkbox" id="notaForn" ${notaAtual.preencherForn ? 'checked' : ''}> Colocar esse fornecedor nos produtos da nota que estão sem fornecedor</label></div>` +
    `<div class="cp-acoes"><button class="b" type="button" id="notaOk" ${lancada || !sel.length ? 'disabled' : ''}>Dar entrada: ${sel.length} produto(s), ${unidades} unidade(s)</button><button class="b g" type="button" id="notaCancelar">Cancelar</button></div>` +
    '<div id="notaFb" class="fb" hidden></div>';
}

async function notaAbrir(arquivo) {
  const fbEl = $('#notaArqFb');
  try {
    const nota = lerNotaXml(await arquivo.text());
    if (nota.cab.chave.length !== 44) throw new Error('Não achei a chave de acesso (44 dígitos) neste XML.');
    const cnpj = encodeURIComponent(nota.cab.cnpj.replace(/\D/g, '') || '0');
    const [vinc, sit, forn] = await Promise.all([api('GET', '/notas/vinculos/' + cnpj), api('GET', '/notas/situacao/' + nota.cab.chave), api('GET', '/notas/fornecedor/' + cnpj)]);
    ligarNota(nota, vinc);
    const [fornSistema, fornOrigem] = nfFornecedorSugerido(nota, forn.fornecedor);
    notaAtual = { ...nota, atualizarCusto: true, preencherForn: true, lancada: sit.lancada, fornSistema, fornOrigem };
    $('#notaArqFb').hidden = true;
    notaDesenhar(sit.lancada);
  } catch (e) { fb(fbEl, esc(e.message), 0, true); notaAtual = null; notaDesenhar(); }
}

$('#notaArq').onchange = async (e) => { const f = e.target.files[0]; e.target.value = ''; if (f) await notaAbrir(f); };

$('#notaArea').addEventListener('input', (e) => {
  if (e.target.id === 'notaFornSis' && notaAtual) notaAtual.fornSistema = e.target.value.trim();
});

$('#notaArea').addEventListener('change', (e) => {
  if (e.target.id === 'notaFornSis') return;
  if (!notaAtual) return;
  if (e.target.id === 'notaCusto') { notaAtual.atualizarCusto = e.target.checked; return; }
  if (e.target.id === 'notaForn') { notaAtual.preencherForn = e.target.checked; return; }
  const tr = e.target.closest('tr[data-i]');
  if (!tr) return;
  const l = notaAtual.linhas[Number(tr.dataset.i)];
  if (e.target.dataset.inc !== undefined) l.incluir = e.target.checked;
  if (e.target.dataset.qtd !== undefined) l.qtd = Math.max(1, parseInt(e.target.value, 10) || 1);
  if (e.target.dataset.prod !== undefined) {
    const v = e.target.value.trim();
    const p = v ? find(v.includes('·') ? v.split('·').pop().trim() : v) : null;
    l.ean = p ? p.ean : null; l.por = p ? 'escolhido por você' : ''; l.incluir = !!p;
  }
  notaDesenhar(notaAtual.lancada);
});

$('#notaArea').addEventListener('click', async (e) => {
  if (e.target.id === 'notaCancelar') { notaAtual = null; notaDesenhar(); return; }
  if (e.target.id !== 'notaOk' || !notaAtual) return;
  const { cab, linhas } = notaAtual;
  const itens = linhas.filter((l) => l.incluir && l.ean).map((l) => ({ ean: l.ean, quantidade: l.qtd, custo_centavos: custoUn(l), cprod: l.cprod }));
  e.target.disabled = true;
  try {
    const r = await api('POST', '/notas/entrada', { ...cab, itens, atualizar_custo: notaAtual.atualizarCusto, preencher_fornecedor: notaAtual.preencherForn, fornecedor_sistema: notaAtual.fornSistema });
    await carregar();
    notaAtual = null;
    $('#notaArea').innerHTML = `<div class="resultado ok"><div class="r-txt"><p class="r-tipo">Entrada feita</p><p class="r-nome">NF ${esc(r.numero)}: ${r.unidades} unidade(s) em ${r.itens} produto(s)</p>` +
      `<p class="r-info">${r.produtos.map((p) => `${esc(p.nome)} +${p.quantidade} (fica ${p.saldo})${p.custo_novo !== p.custo_antes ? ` · custo ${reais(p.custo_antes)} → ${reais(p.custo_novo)}` : ''}`).join('<br>')}</p></div></div>`;
    beep(1);
    notas();
  } catch (err) { e.target.disabled = false; fb($('#notaFb'), esc(err.message), 0, true); beep(0); }
});
