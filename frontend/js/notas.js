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

const nfData = (ms) => new Date(ms).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
const nfDias = (ms) => Math.floor((Date.now() - ms) / 86_400_000);
const NF_ATRASO_DIAS = 10;
const NF_SIT = { a_caminho: 'A caminho', recebida: 'Recebida', registrada: 'Já tinha entrado' };
let nfACaminho = []; // notas a caminho (para receber pela lista ou pelo bipe da DANFE)
let nfLote = null;   // várias notas abertas de uma vez

async function notas() {
  let r;
  try { r = await api('GET', '/notas'); } catch (e) { $('#notaHist').innerHTML = `<tr><td class="note">${esc(e.message)}</td></tr>`; return; }
  nfACaminho = r.a_caminho;
  $('#notaCaminho').innerHTML = nfACaminho.length
    ? nfACaminho.map((n) => {
      const dias = nfDias(n.criado_em);
      const atrasada = dias > NF_ATRASO_DIAS;
      return `<div class="zer-item"><div class="zer-txt"><b>${esc(n.fornecedor)} · NF ${esc(n.numero)}</b>` +
        `<span class="sub">${n.itens_pendentes.length} produto(s), ${n.unidades} unidade(s), ${reais(n.valor_centavos)} · nota lançada ${dias === 0 ? 'hoje' : dias === 1 ? 'ontem' : `há ${dias} dias`}` +
        `${atrasada ? ` <span class="zer-resta urgente">Atrasada: cobre o fornecedor</span>` : ''}</span></div>` +
        `<div class="zer-acao nf-acoes"><button class="b" type="button" data-nf-receber="${esc(n.chave)}">Chegou: receber</button>` +
        `<button class="b g mini" type="button" data-nf-descartar="${esc(n.chave)}">Descartar</button></div></div>`;
    }).join('')
    : '<p class="zer-vazio">Nenhuma nota esperando mercadoria.</p>';
  $('#notaCaminhoN').textContent = nfACaminho.length;
  $('#notaHist').innerHTML = '<tr><th>Quando</th><th>Nota</th><th>Fornecedor</th><th>Situação</th><th class="num">Unidades</th><th class="num">Valor</th><th>Por</th></tr>' +
    (r.historico.map((n) => `<tr><td>${nfData(n.recebida_em || n.criado_em)}</td><td>${esc(n.numero)}</td><td>${esc(n.fornecedor)}</td><td>${NF_SIT[n.status] || esc(n.status)}</td>` +
      `<td class="num">${n.status === 'registrada' ? '–' : n.unidades}</td><td class="num">${reais(n.valor_centavos)}</td><td>${esc(n.recebida_por || n.usuario)}</td></tr>`).join('')
      || '<tr><td colspan="7" class="note">Nenhuma nota recebida ainda.</td></tr>');
  $('#dlFornNota').innerHTML = [...new Set(Object.values(S.products).map((p) => p.forn).filter(Boolean))].sort().map((f) => `<option value="${esc(f)}">`).join('');
  $('#dlProdNota').innerHTML = Object.values(S.products).sort((a, b) => a.name.localeCompare(b.name)).map((p) => `<option value="${esc(rotProd(p))}">`).join('');
}

function nfAvisoLancada(n) {
  if (!n) return '';
  if (n.status === 'a_caminho') return `<p class="nota-aviso">Esta nota já está guardada como a caminho desde ${nfData(n.criado_em)}. Quando a caixa chegar, bipe a DANFE ou use "Chegou: receber" na lista abaixo.</p>`;
  return `<p class="nota-aviso">Esta nota já ${n.status === 'registrada' ? 'foi registrada (a mercadoria tinha entrado antes)' : 'deu entrada no estoque'} em ${nfData(n.recebida_em || n.criado_em)}, por ${esc(n.recebida_por || n.usuario)}. Ela não entra duas vezes.</p>`;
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
    nfAvisoLancada(lancada) + '</div>' +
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
    (lancada ? '<div class="cp-acoes"><button class="b g" type="button" id="notaCancelar">Fechar</button></div>'
      : `<div class="nf-escolha">` +
        `<button class="b" type="button" data-nf-modo="a_caminho" ${sel.length ? '' : 'disabled'}><b>Guardar como a caminho</b><small>A caixa ainda não chegou. O estoque entra quando vocês bipam a DANFE na chegada.</small></button>` +
        `<button class="b g" type="button" data-nf-modo="receber" ${sel.length ? '' : 'disabled'}><b>A caixa já está aqui: dar entrada</b><small>Entram ${unidades} unidade(s) de ${sel.length} produto(s) agora.</small></button>` +
        `<button class="b g" type="button" data-nf-modo="registrar"><b>Já entrou no estoque antes</b><small>Só registra a nota, sem mexer no saldo, para não entrar duas vezes.</small></button>` +
        `</div><button class="b g mini" type="button" id="notaCancelar">Cancelar</button>`) +
    '<div id="notaFb" class="fb" hidden></div>';
}

// Abre uma nota (para os botões) ou várias (lote: notas antigas a registrar, ou várias a caminho).
async function nfPreparar(arquivo) {
  const nota = lerNotaXml(await arquivo.text());
  if (nota.cab.chave.length !== 44) throw new Error('Não achei a chave de acesso (44 dígitos) neste XML.');
  const cnpj = encodeURIComponent(nota.cab.cnpj.replace(/\D/g, '') || '0');
  const [vinc, sit, forn] = await Promise.all([api('GET', '/notas/vinculos/' + cnpj), api('GET', '/notas/situacao/' + nota.cab.chave), api('GET', '/notas/fornecedor/' + cnpj)]);
  ligarNota(nota, vinc);
  const [fornSistema, fornOrigem] = nfFornecedorSugerido(nota, forn.fornecedor);
  return { ...nota, atualizarCusto: true, preencherForn: true, lancada: sit.lancada, fornSistema, fornOrigem, arquivo: arquivo.name };
}

async function notaAbrir(arquivos) {
  const fbEl = $('#notaArqFb');
  nfLote = null; notaAtual = null; notaDesenhar();
  try {
    if (arquivos.length === 1) {
      notaAtual = await nfPreparar(arquivos[0]);
      fbEl.hidden = true;
      notaDesenhar(notaAtual.lancada);
      return;
    }
    const lidas = [];
    for (const a of arquivos) {
      try { lidas.push(await nfPreparar(a)); } catch (e) { lidas.push({ erro: e.message, arquivo: a.name }); }
    }
    nfLote = lidas;
    fbEl.hidden = true;
    nfLoteDesenhar();
  } catch (e) { fb(fbEl, esc(e.message), 0, true); notaAtual = null; notaDesenhar(); }
}

const nfCompleta = (n) => !n.erro && n.linhas.every((l) => l.ean);
function nfLoteDesenhar() {
  const novas = nfLote.filter((n) => !n.erro && !n.lancada);
  const completas = novas.filter(nfCompleta);
  $('#notaArea').innerHTML = `<div class="card zer-bloco"><div class="zer-cab"><h3>${nfLote.length} notas abertas</h3></div>` +
    '<p class="note">Notas antigas, cuja mercadoria já entrou pela bipagem, devem ser só registradas. Notas de mercadoria que ainda não chegou podem ser guardadas como a caminho, desde que o sistema tenha encontrado todos os produtos; se faltar algum, abra essa nota sozinha.</p>' +
    nfLote.map((n) => `<div class="zer-item"><div class="zer-txt"><b>${n.erro ? esc(n.arquivo) : `${esc(n.fornSistema)} · NF ${esc(n.cab.numero)}`}</b><span class="sub">` +
      (n.erro ? `<span class="zer-resta urgente">${esc(n.erro)}</span>`
        : n.lancada ? `Já está no sistema (${NF_SIT[n.lancada.status] || n.lancada.status}). Fica como está.`
          : `Emitida em ${esc(n.cab.emitida_em.split('-').reverse().join('/'))} · ${n.linhas.length} produto(s)` + (nfCompleta(n) ? '' : ` · <span class="zer-resta">${n.linhas.filter((l) => !l.ean).length} produto(s) não encontrado(s)</span>`)) +
      '</span></div></div>').join('') +
    `<div class="nf-escolha">` +
    `<button class="b g" type="button" data-nf-lote="registrar" ${novas.length ? '' : 'disabled'}><b>Registrar ${novas.length} nota(s): já entraram no estoque</b><small>Não mexe no saldo. Depois disso elas não entram duas vezes.</small></button>` +
    `<button class="b g" type="button" data-nf-lote="a_caminho" ${completas.length ? '' : 'disabled'}><b>Guardar ${completas.length} nota(s) como a caminho</b><small>Só as que têm todos os produtos encontrados.</small></button>` +
    `</div><button class="b g mini" type="button" id="notaCancelar">Cancelar</button><div id="notaFb" class="fb" hidden></div></div>`;
}

const nfItensDe = (n) => n.linhas.filter((l) => l.incluir && l.ean).map((l) => ({ ean: l.ean, quantidade: l.qtd, custo_centavos: custoUn(l), cprod: l.cprod }));
const nfCorpo = (n, modo) => ({ ...n.cab, modo, itens: nfItensDe(n), atualizar_custo: n.atualizarCusto, preencher_fornecedor: n.preencherForn, fornecedor_sistema: n.fornSistema });

function nfResultado(titulo, linha, produtos) {
  $('#notaArea').innerHTML = `<div class="resultado ok"><div class="r-txt"><p class="r-tipo">${titulo}</p><p class="r-nome">${linha}</p>` +
    (produtos && produtos.length ? `<p class="r-info">${produtos.map((p) => `${esc(p.nome)} +${p.quantidade} (fica ${p.saldo})${p.custo_novo !== p.custo_antes ? ` · custo ${reais(p.custo_antes)} → ${reais(p.custo_novo)}` : ''}`).join('<br>')}</p>` : '') +
    '</div></div>';
}

$('#notaArq').onchange = async (e) => { const fs = [...e.target.files]; e.target.value = ''; if (fs.length) await notaAbrir(fs); };

/* ---------- A caixa chegou: bipar a DANFE (o código de barras é a chave de acesso) ---------- */
async function nfBipeDanfe(codigo) {
  const chave = String(codigo || '').replace(/\D/g, '');
  const fbEl = $('#notaScanFb');
  if (chave.length !== 44) { fb(fbEl, 'Isso não parece o código da DANFE (a chave de acesso tem 44 números). Bipe o código de barras do alto da DANFE.', 0, true); beep(0); return; }
  try {
    const { lancada } = await api('GET', '/notas/situacao/' + chave);
    if (!lancada) { fb(fbEl, 'Essa nota ainda não está no sistema. Abra o XML dela primeiro (exportado do UpSeller ou recebido por e-mail).', 0, true); beep(0); return; }
    if (lancada.status !== 'a_caminho') { fb(fbEl, `A NF ${esc(lancada.numero)} de ${esc(lancada.fornecedor)} já ${lancada.status === 'registrada' ? 'foi registrada' : 'deu entrada'} em ${nfData(lancada.recebida_em || lancada.criado_em)}. Nada a fazer.`, 0, true); beep(0); return; }
    fbEl.hidden = true;
    nfReceberDesenhar(lancada);
    beep(1);
  } catch (e) { fb(fbEl, esc(e.message), 0, true); beep(0); }
}
$('#notaScan').addEventListener('keydown', (e) => {
  if (e.key !== 'Enter') return;
  e.preventDefault();
  const v = e.target.value; e.target.value = '';
  nfBipeDanfe(v);
});

let nfRecebendo = null;
function nfReceberDesenhar(n) {
  nfRecebendo = n; nfLote = null; notaAtual = null;
  const total = n.itens_pendentes.reduce((s, i) => s + i.quantidade, 0);
  $('#notaArea').innerHTML = `<div class="card nota-cab"><div><span class="cp-loja">Chegou</span><b>${esc(n.fornecedor)} · NF ${esc(n.numero)}</b>` +
    `<span class="note">Confira a caixa. Se veio menos de algum produto, corrija a quantidade antes de confirmar.</span></div></div>` +
    '<div class="tw log"><table id="nfRecTab"><tr><th>Produto</th><th class="num">Na nota</th><th class="num">Chegou</th></tr>' +
    n.itens_pendentes.map((i) => {
      const p = S.products[i.ean];
      return `<tr><td><span class="p">${esc(p ? p.name : i.ean)}</span><span class="sub">${esc(i.ean)}${p && p.sku ? ' · ' + esc(p.sku) : ''}</span></td><td class="num">${i.quantidade}</td>` +
        `<td class="num"><input type="number" min="0" class="qtd-comprar" data-nf-rec="${esc(i.ean)}" value="${i.quantidade}" aria-label="Quantidade que chegou"></td></tr>`;
    }).join('') + '</table></div>' +
    `<div class="cp-acoes"><button class="b" type="button" id="nfRecOk">Confirmar chegada: dar entrada de <span id="nfRecTot">${total}</span> unidade(s)</button><button class="b g" type="button" id="notaCancelar">Cancelar</button></div><div id="notaFb" class="fb" hidden></div>`;
}

$('#notaArea').addEventListener('input', (e) => {
  if (e.target.id === 'notaFornSis' && notaAtual) notaAtual.fornSistema = e.target.value.trim();
  if (e.target.dataset.nfRec !== undefined) {
    $('#nfRecTot').textContent = [...document.querySelectorAll('[data-nf-rec]')].reduce((s, x) => s + Math.max(0, parseInt(x.value, 10) || 0), 0);
  }
});

$('#notaArea').addEventListener('change', (e) => {
  if (e.target.id === 'notaFornSis' || e.target.dataset.nfRec !== undefined) return;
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
  const alvo = e.target.closest('button');
  if (!alvo) return;
  if (alvo.id === 'notaCancelar') { notaAtual = null; nfLote = null; nfRecebendo = null; notaDesenhar(); return; }

  // Uma nota: a caminho, receber agora ou só registrar.
  if (alvo.dataset.nfModo && notaAtual) {
    const modo = alvo.dataset.nfModo;
    alvo.disabled = true;
    try {
      const r = await api('POST', '/notas/entrada', nfCorpo(notaAtual, modo));
      if (modo === 'receber') await carregar();
      notaAtual = null;
      if (modo === 'a_caminho') nfResultado('Guardada como a caminho', `NF ${esc(r.numero)}: ${r.unidades} unidade(s) de ${r.itens} produto(s) esperando a caixa. Quando chegar, bipe a DANFE.`);
      else if (modo === 'receber') nfResultado('Entrada feita', `NF ${esc(r.numero)}: ${r.unidades} unidade(s) em ${r.itens} produto(s)`, r.produtos);
      else nfResultado('Nota registrada', `NF ${esc(r.numero)} registrada como já recebida. O estoque não mudou.`);
      beep(1);
      notas();
    } catch (err) { alvo.disabled = false; fb($('#notaFb'), esc(err.message), 0, true); beep(0); }
    return;
  }

  // Várias notas de uma vez.
  if (alvo.dataset.nfLote && nfLote) {
    const modo = alvo.dataset.nfLote;
    const alvos = nfLote.filter((n) => !n.erro && !n.lancada && (modo === 'registrar' || nfCompleta(n)));
    alvo.disabled = true;
    const falhas = [];
    let ok = 0;
    for (const n of alvos) {
      try { await api('POST', '/notas/entrada', nfCorpo(n, modo)); ok += 1; } catch (err) { falhas.push(`NF ${n.cab.numero}: ${err.message}`); }
    }
    nfLote = null;
    nfResultado(modo === 'registrar' ? 'Notas registradas' : 'Notas guardadas como a caminho', `${ok} nota(s) ${modo === 'registrar' ? 'registradas sem mexer no estoque' : 'esperando a mercadoria'}.` +
      (falhas.length ? `<br>Não deu certo: ${falhas.map(esc).join('; ')}` : ''));
    beep(falhas.length ? 0 : 1);
    notas();
    return;
  }

  // Caixa chegou (pelo bipe da DANFE ou pela lista).
  if (alvo.id === 'nfRecOk' && nfRecebendo) {
    const itens = [...document.querySelectorAll('[data-nf-rec]')].map((x) => ({ ean: x.dataset.nfRec, quantidade: Math.max(0, parseInt(x.value, 10) || 0) }));
    alvo.disabled = true;
    try {
      const r = await api('POST', `/notas/${nfRecebendo.chave}/receber`, { itens });
      await carregar();
      nfRecebendo = null;
      nfResultado('Mercadoria recebida', `NF ${esc(r.numero)}: entraram ${r.unidades} unidade(s)${r.faltou > 0 ? ` · faltaram ${r.faltou} em relação à nota` : ''}`, r.produtos);
      beep(1);
      notas();
    } catch (err) { alvo.disabled = false; fb($('#notaFb'), esc(err.message), 0, true); beep(0); }
  }
});

// Lista "a caminho": receber sem bipar (DANFE perdida) ou descartar nota guardada por engano.
$('#notaCaminho').addEventListener('click', async (e) => {
  const rec = e.target.closest('[data-nf-receber]');
  if (rec) {
    const n = nfACaminho.find((x) => x.chave === rec.dataset.nfReceber);
    if (n) { nfReceberDesenhar(n); $('#notaArea').scrollIntoView({ behavior: 'smooth', block: 'start' }); }
    return;
  }
  const des = e.target.closest('[data-nf-descartar]');
  if (!des) return;
  if (des.dataset.confirmar !== '1') { des.dataset.confirmar = '1'; des.textContent = 'Toque de novo para descartar'; return; }
  des.disabled = true;
  try { await api('POST', `/notas/${des.dataset.nfDescartar}/descartar`); notas(); } catch (err) { des.disabled = false; des.textContent = err.message; }
});
