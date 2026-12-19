// Tela Conferir pedidos: bipa a etiqueta, o sistema mostra o que vai no pacote, bipa produto a produto.
// Bipou tudo certo: a baixa sai sozinha, num lote só. Produto errado ou a mais: apito de erro e nada conta.
let confLista = [];
let confFiltro = 'pendente';
let confAtual = null; // { dados: resposta de /pedidos/abrir, lidos: { ean: quantidade } }
let confConcluindo = false;
let confSemVinculo = [];
let confPrazo = ''; // filtro da lista pelo prazo de envio: atrasado | hoje | amanha | depois

const hhmm = (t) => new Date(t).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });

async function conferir() {
  marcarGrupo('#confFiltro', confFiltro);
  zerAtualizarSelo(); // carrega quem é curva A, para o aviso de mais vendido acabando
  carregar().catch(() => {}); // saldos atualizados (outro aparelho pode ter dado baixa)
  await confAtualizarLista();
  await confRetomar();
  if (ehAdmin()) confVinculos();
  setTimeout(() => $('#confScan').focus(), 50);
}

async function confAtualizarLista() {
  try { confLista = await api('GET', '/pedidos'); } catch (e) { $('#confLista').innerHTML = `<p class="note">${esc(e.message)}</p>`; return; }
  confKpis();
  confDesenharLista();
}

function confKpis() {
  confPainelPrazos();
  const pend = confLista.filter((p) => p.status === 'pendente');
  const bt = $('#confLimpar');
  if (bt) { bt.hidden = !ehAdmin() || !pend.length; if (!bt.dataset.confirmar) bt.textContent = `Remover ${pend.length} pedido(s) a conferir`; }
  const conf = confLista.filter((p) => p.status === 'conferido');
  const sv = pend.filter((p) => p.sem_vinculo > 0).length;
  $('#confKpis').innerHTML =
    `<div class="kpi"><div class="k">A conferir</div><div class="n">${pend.length}</div><span class="var">${pend.reduce((s, p) => s + p.unidades, 0)} unidades nos pacotes</span></div>` +
    `<div class="kpi"><div class="k">Conferidos (24 h)</div><div class="n">${conf.length}</div><span class="var">baixa feita no estoque</span></div>` +
    `<div class="kpi"><div class="k">Pedidos travados</div><div class="n${sv ? ' alerta-n' : ''}">${sv}</div><span class="var">${sv ? 'têm anúncio sem vínculo' + (ehAdmin() ? ' (veja abaixo)' : ' (peça ao administrador)') : 'tudo vinculado'}</span></div>`;
}

// ---------- Prazo de envio ----------
const diaLocal = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
function confDias() { const h = new Date(); const a = new Date(h); a.setDate(h.getDate() + 1); return { hoje: diaLocal(h), amanha: diaLocal(a) }; }
function confFaixaPrazo(p, d = confDias()) {
  const dia = String(p.prazo || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dia)) return 'sem';
  return dia < d.hoje ? 'atrasado' : dia === d.hoje ? 'hoje' : dia === d.amanha ? 'amanha' : 'depois';
}
const FAIXAS_PRAZO = [['atrasado', 'Atrasados', 'zero'], ['hoje', 'Vencem hoje', 'low'], ['amanha', 'Vencem amanhã', ''], ['depois', 'Depois', '']];
function confPainelPrazos() {
  const el = $('#confPrazos');
  if (!el) return;
  const d = confDias();
  const pend = confLista.filter((p) => p.status === 'pendente');
  if (!pend.length) { el.innerHTML = ''; return; }
  const grupos = {};
  pend.forEach((p) => { const f = confFaixaPrazo(p, d); (grupos[f] = grupos[f] || []).push(p); });
  const porPlat = (ps) => Object.entries(ps.reduce((m, p) => { const n = (p.plataforma || 'Outros').replace(/ shop$/i, ''); m[n] = (m[n] || 0) + 1; return m; }, {})).map(([n, q]) => `${q} ${esc(n)}`).join(' · ');
  el.innerHTML = `<div class="cpz-cab"><b>Prazo de envio</b><span class="note">Toque para filtrar a lista.</span></div>` +
    '<div class="cpz-lista">' + FAIXAS_PRAZO.map(([f, rot, cls]) => {
      const ps = grupos[f] || [];
      return `<button type="button" class="cpz${confPrazo === f ? ' on' : ''}${ps.length && cls ? ' ' + cls : ''}" data-prazo="${f}"${ps.length ? '' : ' disabled'}><span>${rot}</span><b>${ps.length}</b><small>${ps.length ? porPlat(ps) : '—'}</small></button>`;
    }).join('') + '</div>' + (grupos.sem ? `<p class="note">${grupos.sem.length} pedido(s) sem prazo no arquivo.</p>` : '');
}
function confDesenharLista() {
  marcarGrupo('#confFiltro', confFiltro);
  const q = $('#confBusca').value.trim().toLowerCase();
  const d = confDias();
  const lista = confLista.filter((p) => p.status === confFiltro && (!q || [p.id, p.rastreio, p.loja, p.plataforma].join(' ').toLowerCase().includes(q)) && (confFiltro !== 'pendente' || !confPrazo || confFaixaPrazo(p, d) === confPrazo));
  const ROT_PRAZO = { atrasado: '<span class="sit zero">atrasado</span>', hoje: '<span class="sit low">vence hoje</span>', amanha: '<span class="note">amanhã</span>' };
  $('#confLista').innerHTML = lista.map((p) => {
    const aberto = confAtual && confAtual.dados.pedido.id === p.id;
    const sit = p.status === 'conferido' ? `<span class="sit ok-t">conferido ${hhmm(p.conferido_em)} · ${esc(p.conferido_por || '')}</span>`
      : p.sem_vinculo ? `<span class="sit zero">${p.sem_vinculo} sem vínculo</span>` : `<span class="note">${p.unidades} un.${p.ignorados ? ' + ' + p.ignorados + ' fora do estoque' : ''}</span>`;
    return `<button type="button" class="conf-item${aberto ? ' on' : ''}" data-abrir="${esc(p.id)}"><span class="ci-l"><b>${esc(p.loja || p.plataforma)}</b><span>${esc(p.id)}${p.rastreio ? ' · ' + esc(p.rastreio) : ''}</span></span><span class="ci-r">${p.status === 'pendente' && ROT_PRAZO[confFaixaPrazo(p, d)] ? ROT_PRAZO[confFaixaPrazo(p, d)] + ' ' : ''}${sit}</span></button>`;
  }).join('') || `<p class="note">${confFiltro === 'pendente' ? 'Nenhum pedido a conferir. Importe o arquivo de pedidos do UpSeller.' : 'Nenhum pedido conferido nas últimas 24 horas.'}</p>`;
}

// ---------- Resultado do bipe ----------
function confMsg(tipo, titulo, info, extra = '', lado = '') {
  const f = $('#confFb');
  f.className = 'resultado ' + (tipo === 'ok' ? 'ok' : tipo === 'er' ? 'er' : tipo === 'fim' ? 'ok conf-fim' : 'pendente');
  f.innerHTML = `<div class="r-txt"><p class="r-tipo">${esc(tipo === 'er' ? 'Atenção' : tipo === 'fim' ? 'Pedido conferido' : tipo === 'ok' ? 'Certo' : 'Pedido aberto')}</p><p class="r-nome">${esc(titulo)}</p>${info ? `<p class="r-info">${info}</p>` : ''}${extra}</div>${lado}`;
  piscar(f);
}


// Quantidade em estoque, como na tela Bipar: número grande e aviso quando vai zerar,
// fica abaixo do mínimo ou é um mais vendido (curva A) acabando.
function confAlerta(ean, saldo) {
  const p = S.products[ean];
  if (saldo <= 0) return 'Vai zerar o estoque. Pause os anúncios (tela Zerados).';
  const a = zerAvisoCurvaA({ ean, saldo });
  if (a) return a;
  if (p && p.min > 0 && saldo <= p.min) return `Abaixo do mínimo de ${p.min}.`;
  return '';
}
function confSaldoLado(antes, depois, rotulo) {
  const alerta = depois <= 0;
  return `<div class="r-saldo ${alerta ? 'alerta' : ''}"><span class="r-num">${depois}</span><span class="r-rot">${rotulo}</span>` +
    (antes !== null ? `<span class="r-delta">${antes} → <b>${depois}</b></span>` : '') + '</div>';
}


// ---------- Produtos gêmeos ----------
// Produtos quase iguais no nome, que só mudam numa palavra (Volume × Definição, Lata × Caixa, 50ml × 100ml).
// São os que mais saem trocados: na conferência a diferença aparece destacada e o bipe do gêmeo tem aviso próprio.
const GEM_VAZIAS = new Set(['de', 'da', 'do', 'das', 'dos', 'para', 'com', 'e', 'em', 'a', 'o']);
function confPalavras(nome) {
  const orig = String(nome || '').split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  const m = new Map();
  for (const w of orig) { const n = confNorm(w); if (n.length >= 2 && !GEM_VAZIAS.has(n) && !m.has(n)) m.set(n, w); }
  return m; // normalizada → como está escrita no nome
}
let gemCache = { n: -1, mapa: new Map() };
function confGemeos(ean) {
  const prods = Object.values(S.products);
  if (gemCache.n !== prods.length) gemCache = { n: prods.length, mapa: new Map() };
  if (gemCache.mapa.has(ean)) return gemCache.mapa.get(ean);
  const eu = S.products[ean];
  const res = [];
  if (eu) {
    const a = confPalavras(eu.name);
    for (const o of prods) {
      if (o.ean === ean) continue;
      const b = confPalavras(o.name);
      const meu = [...a.keys()].filter((w) => !b.has(w)), dele = [...b.keys()].filter((w) => !a.has(w));
      const comum = a.size - meu.length;
      if (meu.length !== 1 || dele.length !== 1 || comum < 3 || comum < 0.6 * Math.max(a.size, b.size)) continue;
      res.push({ ean: o.ean, nome: o.name, meu: meu.map((w) => a.get(w)), dele: dele.map((w) => b.get(w)) });
    }
  }
  res.splice(3);
  gemCache.mapa.set(ean, res);
  return res;
}
const gemTexto = (ws) => ws.join(' ');

// ---------- Pedido aberto ----------
function confFaltam() {
  if (!confAtual) return 0;
  return confAtual.dados.itens.reduce((s, i) => s + Math.max(0, i.quantidade - (confAtual.lidos[i.ean] || 0)), 0);
}

// O pedido aberto e o que já foi bipado ficam guardados neste aparelho: atualizar a página ou fechar o app
// não perde a contagem. Ao voltar, o pedido reabre do ponto em que parou (se ainda estiver a conferir).
const CONF_CHAVE = 'estoque_conf_aberto';
function confGuardar() {
  try {
    if (confAtual) localStorage.setItem(CONF_CHAVE, JSON.stringify({ id: confAtual.dados.pedido.id, lidos: confAtual.lidos }));
    else localStorage.removeItem(CONF_CHAVE);
  } catch (e) { /* sem armazenamento */ }
}
async function confRetomar() {
  if (confAtual) return;
  let salvo = null;
  try { salvo = JSON.parse(localStorage.getItem(CONF_CHAVE) || 'null'); } catch (e) { /* ignora */ }
  if (!salvo || !salvo.id) return;
  let d;
  try { d = await api('GET', '/pedidos/abrir/' + encodeURIComponent(salvo.id)); } catch (e) { try { localStorage.removeItem(CONF_CHAVE); } catch (x) { /* ignora */ } return; }
  if (d.pedido.status !== 'pendente') { try { localStorage.removeItem(CONF_CHAVE); } catch (x) { /* ignora */ } return; }
  const lidos = {};
  d.itens.forEach((i) => { const n = Math.min(Number(salvo.lidos?.[i.ean]) || 0, i.quantidade); if (n > 0) lidos[i.ean] = n; });
  confAtual = { dados: d, lidos };
  const n = Object.values(lidos).reduce((a, b) => a + b, 0);
  confMsg('pend', `Pedido ${esc(d.pedido.id)} reaberto`, n ? `Continuando de onde parou: ${n} unidade(s) já bipada(s).` : 'Bipe os produtos.');
  confDesenharPedido();
}

function confDesenharPedido() {
  confGuardar();
  const box = $('#confPedido');
  if (!confAtual) { box.hidden = true; $('#confRot').textContent = 'Bipe a etiqueta do pedido'; $('#confScan').placeholder = 'Etiqueta (código de barras ou QR) ou nº do pedido'; confDesenharLista(); return; }
  const { pedido: p, itens, ignorados, sem_vinculo: sv } = confAtual.dados;
  const total = itens.reduce((s, i) => s + i.quantidade, 0);
  const lidos = total - confFaltam();
  $('#confRot').textContent = sv.length ? 'Pedido travado: há anúncio sem vínculo' : `Bipe os produtos (${lidos} de ${total})`;
  $('#confScan').placeholder = 'Bipe o produto';
  box.hidden = false;
  box.innerHTML =
    `<div class="cp-topo"><div><span class="cp-loja">${esc(p.plataforma)} · ${esc(p.loja)}</span><b>Pedido ${esc(p.id)}</b><span class="note">${p.rastreio ? 'Rastreio ' + esc(p.rastreio) : ''}${p.prazo ? ' · enviar até ' + esc(p.prazo.slice(0, 10).split('-').reverse().join('/')) : ''}</span></div>` +
    `<div class="cp-prog" aria-label="Progresso"><span>${lidos}/${total}</span><i style="--p:${total ? Math.round((lidos / total) * 100) : 100}%"></i></div></div>` +
    (p.nota ? `<p class="cp-nota"><b>Recado do comprador:</b> ${esc(p.nota)}</p>` : '') +
    `<ul class="cp-itens">${itens.map((i) => {
      const n = confAtual.lidos[i.ean] || 0;
      const ok = n >= i.quantidade;
      const gem = confGemeos(i.ean);
      const aviso = gem.length ? `<span class="cp-gem">Atenção, é <b>${esc(gemTexto(gem[0].meu))}</b>, não ${gem.map((g) => esc(gemTexto(g.dele))).join(' nem ')}</span>` : '';
      return `<li class="${ok ? 'ok' : n ? 'parcial' : ''}${gem.length ? ' tem-gem' : ''}"><span class="cp-q">${n}/${i.quantidade}</span><span class="cp-n"><b>${esc(i.nome)}</b>${aviso}<span class="note">${esc(i.ean)}${i.origens.length ? ' · ' + esc(i.origens.join(' + ')) : ''}</span></span><span class="cp-ok" aria-hidden="true">${ok ? '✓' : ''}</span></li>`;
    }).join('')}</ul>` +
    (ignorados.length ? `<p class="note cp-fora">Fora do controle de estoque (não precisa bipar): ${ignorados.map((l) => esc(l.anuncio.slice(0, 50) + (l.variacao ? ' · ' + l.variacao : '')) + ' ×' + l.quantidade).join('; ')}</p>` : '') +
    (sv.length ? `<div class="cp-sv"><b>Sem vínculo com o estoque:</b><ul>${sv.map((l) => `<li>${esc(l.sku || '(sem SKU)')} · ${esc(l.anuncio.slice(0, 60))}${l.variacao ? ' · ' + esc(l.variacao) : ''} ×${l.quantidade}</li>`).join('')}</ul>${ehAdmin() ? '<p>Vincule no quadro "Anúncios sem vínculo", no fim da tela, e bipe a etiqueta de novo.</p>' : '<p>Peça a um administrador para vincular esse anúncio.</p>'}</div>` : '') +
    `<div class="cp-acoes">${!itens.length && !sv.length ? '<button class="b" type="button" id="confSoMarcar">Marcar como conferido</button>' : ''}<button class="b g" type="button" id="confRecomecar">Recomeçar a contagem</button><button class="b g" type="button" id="confFechar">Fechar pedido</button></div>`;
  confDesenharLista();
}

async function confAbrir(codigo) {
  let d;
  try { d = await api('GET', '/pedidos/abrir/' + encodeURIComponent(codigo)); } catch (e) {
    beep(0); confMsg('er', e.message, ''); return;
  }
  if (d.pedido.status === 'conferido') {
    beep(0);
    confMsg('er', 'Esse pedido já foi conferido', `${esc(d.pedido.loja)} · ${esc(d.pedido.id)} · por ${esc(d.pedido.conferido_por || '')} às ${hhmm(d.pedido.conferido_em)}. Não precisa bipar de novo.`);
    return;
  }
  confAtual = { dados: d, lidos: {} };
  beep(1);
  if (d.sem_vinculo.length) confMsg('er', `Pedido ${d.pedido.id}: não dá para conferir ainda`, `${d.sem_vinculo.length} anúncio(s) sem vínculo com o estoque.`);
  else if (!d.itens.length) confMsg('pend', `Pedido ${d.pedido.id}`, 'Só tem itens fora do controle de estoque. Confira o pacote e clique em "Marcar como conferido".');
  else {
    const gem = d.itens.map((i) => [i, confGemeos(i.ean)]).filter(([, g]) => g.length);
    const extra = gem.map(([i, g]) => `<p class="r-alerta"><span>Atenção, é <b>${esc(gemTexto(g[0].meu))}</b>, não ${g.map((x) => esc(gemTexto(x.dele))).join(' nem ')}: ${esc(i.nome)}</span></p>`).join('');
    confMsg('pend', `${d.itens.reduce((s, i) => s + i.quantidade, 0)} unidade(s) para bipar`, `${esc(d.pedido.loja)} · pedido ${esc(d.pedido.id)}`, extra);
  }
  confDesenharPedido();
}

async function confConcluir() {
  if (confConcluindo || !confAtual) return;
  confConcluindo = true;
  const { pedido } = confAtual.dados;
  try {
    const r = await api('POST', '/pedidos/concluir', { id: pedido.id, bipes: confAtual.lidos });
    beep(1); setTimeout(() => beep(1), 160);
    r.baixas.forEach((b) => { if (S.products[b.ean]) S.products[b.ean].qty = b.saldo; });
    const alertas = r.baixas.map((b) => [b, confAlerta(b.ean, b.saldo)]).filter(([, a]) => a);
    const avisos = alertas.map(([b, a]) => `<p class="r-alerta">${r.baixas.length > 1 ? esc(b.nome) + ': ' : ''}${esc(a)}</p>`).join('');
    if (alertas.length) zerAtualizarSelo();
    if (r.baixas.length === 1) {
      const b = r.baixas[0];
      confMsg('fim', b.nome, `Baixa de ${b.quantidade} un. · pedido ${esc(pedido.id)}`, avisos, confSaldoLado(b.saldo + b.quantidade, b.saldo, 'em estoque'));
    } else if (r.baixas.length) {
      const lista = `<ul class="r-itens">${r.baixas.map((b) => `<li><span>${esc(b.nome)} ×${b.quantidade}</span><b class="${confAlerta(b.ean, b.saldo) ? 'alerta' : ''}">${b.saldo}</b></li>`).join('')}</ul>`;
      confMsg('fim', `Pedido ${pedido.id} conferido`, 'Baixa feita. Fica em estoque:', lista + avisos);
    } else confMsg('fim', `Pedido ${pedido.id} conferido`, 'Sem produtos do estoque neste pedido.');
    confAtual = null;
    confDesenharPedido();
    confAtualizarLista();
  } catch (e) {
    beep(0);
    confMsg('er', 'Não deu para concluir', esc(e.message));
  } finally { confConcluindo = false; }
}

// O código lido é a etiqueta deste pedido? Vale o código de barras (rastreio), o nº do pedido
// ou um QR Code que traga um deles no meio de outros dados (link, campos separados, pontuação trocada).
function confEtiquetaDe(codigo, p) {
  const c = codigo.toLowerCase();
  const r = (p.rastreio || '').toLowerCase();
  const id = String(p.id).toLowerCase();
  if (c === r || c === id) return true;
  const pedacos = (codigo.match(/[A-Za-z0-9]{8,}/g) || []).map((x) => x.toLowerCase());
  if ((r && pedacos.includes(r)) || pedacos.includes(id)) return true;
  return codigo.length >= 12 && ((r.length >= 8 && c.includes(r)) || (id.length >= 8 && c.includes(id)));
}

// Cada código lido (leitor, teclado ou câmera) passa por aqui.
async function confCodigo(codigo) {
  codigo = String(codigo).trim();
  if (!codigo) return;
  if (!confAtual) { await confAbrir(codigo); return; }
  const { pedido, itens, sem_vinculo: sv } = confAtual.dados;
  if (confEtiquetaDe(codigo, pedido)) { confMsg('pend', 'Essa etiqueta já está aberta', 'Agora bipe os produtos.'); return; }
  const outro = confLista.find((p) => p.status === 'pendente' && p.id !== pedido.id && confEtiquetaDe(codigo, p));
  if (outro) { beep(0); confMsg('er', 'Você bipou a etiqueta de outro pedido', `Termine o pedido ${esc(pedido.id)} ou clique em "Fechar pedido" para trocar.`); return; }
  if (sv.length) { beep(0); confMsg('er', 'Pedido travado', 'Há anúncio sem vínculo com o estoque. Vincule e bipe a etiqueta de novo.'); return; }
  const prod = find(codigo);
  if (!prod) { beep(0); confMsg('er', 'Código não cadastrado: ' + codigo, 'Esse produto não está no sistema.'); return; }
  const it = itens.find((i) => i.ean === prod.ean);
  if (!it) {
    beep(0);
    const troca = itens.map((i) => [i, confGemeos(i.ean).find((g) => g.ean === prod.ean)]).find(([, g]) => g);
    if (troca) {
      const [i, g] = troca;
      confMsg('er', `Produto trocado: você bipou ${gemTexto(g.dele)}`, `O pedido é <b>${esc(gemTexto(g.meu))}</b>: ${esc(i.nome)}. Troque o produto no pacote.`);
    } else confMsg('er', 'Não é deste pedido: ' + prod.name, 'Tire esse produto do pacote.');
    return;
  }
  const n = confAtual.lidos[it.ean] || 0;
  if (n >= it.quantidade) { beep(0); confMsg('er', 'Sobrando: ' + it.nome, `O pedido leva ${it.quantidade} e já foram bipados ${n}. Tire o excedente do pacote.`); return; }
  confAtual.lidos[it.ean] = n + 1;
  beep(1);
  const faltam = confFaltam();
  const antes = prod.qty, depois = prod.qty - (n + 1);
  const al = confAlerta(prod.ean, depois);
  confMsg('ok', it.nome, `${n + 1} de ${it.quantidade}${faltam ? ` · faltam ${faltam} unidade(s) no pedido` : ''}`,
    al ? `<p class="r-alerta">${esc(al)}</p>` : '', confSaldoLado(antes, depois, 'fica em estoque'));
  confDesenharPedido();
  if (!faltam) await confConcluir();
}

// ---------- Importar arquivo ----------
$('#confArq').onchange = async (e) => {
  const arq = e.target.files[0];
  e.target.value = '';
  if (!arq) return;
  const fbEl = $('#confImpFb');
  fb(fbEl, 'Lendo ' + esc(arq.name) + '…', 1);
  try {
    const { pedidos, cancelados } = pedidosDoUpSeller(await lerPlanilhaXlsx(await arq.arrayBuffer()));
    if (!pedidos.length) throw new Error('Nenhum pedido com produtos no arquivo.');
    const soma = { novos: 0, atualizados: 0, ja_conferidos: 0, sem_vinculo: 0 };
    for (let i = 0; i < pedidos.length; i += 300) {
      const r = await api('POST', '/pedidos/importar', { pedidos: pedidos.slice(i, i + 300) });
      soma.novos += r.novos; soma.atualizados += r.atualizados; soma.ja_conferidos += r.ja_conferidos; soma.sem_vinculo = r.sem_vinculo;
    }
    fb(fbEl, `${pedidos.length} pedido(s) lidos: ${soma.novos} novo(s), ${soma.atualizados} atualizado(s)${soma.ja_conferidos ? `, ${soma.ja_conferidos} já conferido(s) (ignorados)` : ''}${cancelados ? `, ${cancelados} linha(s) de cancelados fora` : ''}.` +
      (soma.sem_vinculo ? ` ${soma.sem_vinculo} anúncio(s) sem vínculo.` : ''), 1, true);
    confFiltro = 'pendente';
    await confAtualizarLista();
    if (ehAdmin()) confVinculos();
  } catch (err) { fb(fbEl, esc(err.message), 0, true); }
};

// ---------- Vínculos (administrador) ----------
const confNorm = (t) => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const PALAVRAS_VAZIAS = new Set(['com', 'para', 'sem', 'kit', 'original', 'originais', 'feminino', 'masculino', 'unidade', 'unidades', 'cada', 'perfume',
  'perfumes', 'leia', 'descricao', 'padrao', 'colonia', 'deo', 'body', 'creme', 'hidratante', 'corporal', 'capilar', 'linha', 'fragrancia', 'fragrancias', 'diversas',
  'perfumado', 'amostra', 'amostr', 'escolher', 'ciclo', 'granado', 'phebo', 'eudora', 'siage', 'cosmeticos']);
// Palavras com número (200ml, 100ml) e nomes de marca não contam: só o que diferencia o produto.
const tokens = (t) => new Set(confNorm(t).split(/[^a-z0-9]+/).filter((w) => w.length >= 3 && !/\d/.test(w) && !PALAVRAS_VAZIAS.has(w)));

// Sugestão pelo nome, só quando é bem clara: 2+ palavras próprias em comum (a variação pesa o dobro) e nenhum
// outro produto empatado. Anúncio de kit não recebe sugestão (o certo é vincular a um kit cadastrado).
// Anúncio de kit: sugere o kit cadastrado de nome mais parecido (tipos e tamanhos contam: perfume 100ml ≠ 50ml).
const KIT_VAZIAS = new Set(['kit', 'com', 'para', 'ciclo', 'granado', 'phebo', 'eudora', 'siage', 'original', 'padrao', 'unidade', 'unidades', 'lata']);
const kitTokens = (t) => new Set(confNorm(t).replace(/bodysplash/g, 'body splash').replace(/(\d+)\s*(ml|g)\b/g, '$1$2').split(/[^a-z0-9]+/)
  .filter((w) => (w.length >= 3 || /\d/.test(w)) && !KIT_VAZIAS.has(w)));
// Regras que impedem sugestão errada (melhor não sugerir do que sugerir o produto errado):
// - tipo: óleo não vira máscara, vela não vira body splash;
// - tamanho: se os dois dizem o tamanho (100ml × 50ml), tem de bater;
// - quantidade do kit: "Kit 2" não vira kit de 5 itens.
const TIPOS = ['shampoo', 'condicionador', 'mascara', 'oleo', 'leave', 'creme', 'perfume', 'splash', 'bodysplash', 'hidratante', 'locao', 'sabonete', 'vela', 'balm', 'spray', 'proteina', 'esfoliante', 'refil', 'difusor', 'base', 'gel'];
const tipoDe = (t) => { const ws = confNorm(t).split(/[^a-z0-9]+/); const w = ws.find((x) => TIPOS.includes(x)); return w === 'bodysplash' ? 'splash' : w || ''; };
const tamanhos = (t) => new Set((confNorm(t).match(/\d+(?:[.,]\d+)?\s?(?:ml|g|kg|l)\b/g) || []).map((x) => x.replace(/\s/g, '').replace(',', '.')));
const qtdKit = (t) => { const n = confNorm(t); const m = n.match(/\bkit\s*(?:com\s*)?(\d{1,2})\b/) || n.match(/\b(\d{1,2})\s*(?:itens|pecas|produtos|unidades)\b/); return m ? Number(m[1]) : 0; };
const conflita = (a, b) => {
  const ta = tipoDe(a); const tb = tipoDe(b);
  if (ta && tb && ta !== tb) return true;
  const sa = tamanhos(a); const sb = tamanhos(b);
  if (sa.size && sb.size && ![...sb].some((x) => sa.has(x))) return true;
  const qa = qtdKit(a); const qb = qtdKit(b);
  return qa && qb && qa !== qb;
};

let confIdf = null;
function confRaridade() {
  const nomes = [...new Set([...Object.values(S.products).map((p) => p.name), ...Object.values(S.kits).map((k) => k.name)])];
  if (confIdf && confIdf.n === nomes.length) return confIdf;
  const df = new Map();
  nomes.forEach((n) => { tokens(n).forEach((w) => df.set(w, (df.get(w) || 0) + 1)); kitTokens(n).forEach((w) => { if (!df.has('k:' + w)) df.set('k:' + w, 0); df.set('k:' + w, df.get('k:' + w) + 1); }); });
  confIdf = { n: nomes.length, df };
  return confIdf;
}

// Anúncio de kit: sugere o kit cadastrado só quando todas as palavras e todos os tamanhos do nome do kit aparecem no anúncio.
function confSugerirKit(l) {
  const { df } = confRaridade();
  const texto = l.anuncio + ' ' + l.variacao;
  const ta = kitTokens(texto);
  const tamA = tamanhos(texto);
  const notas = [];
  for (const k of Object.values(S.kits)) {
    const tk = kitTokens(k.name);
    if ([...tamanhos(k.name)].some((x) => !tamA.has(x))) continue;
    if ([...tk].some((w) => !/\d/.test(w) && !ta.has(w))) continue;
    const qa = qtdKit(texto); const qk = qtdKit(k.name);
    if (qa && qk && qa !== qk) continue;
    let n = 0; let s = 0;
    tk.forEach((w) => { if (ta.has(w)) { n += 1; s += 1 / (df.get('k:' + w) || 1); } });
    if (n >= 2) notas.push({ k, s });
  }
  notas.sort((a, b) => b.s - a.s);
  const [m, seg] = notas;
  if (!m || (seg && m.s - seg.s < 0.2)) return null;
  return { kit: true, name: m.k.name, ean: m.k.code };
}

// Sugestão pelo nome: palavra rara vale mais (ex.: "raposete" só aparece num produto, "bond" aparece em vários).
// A variação do anúncio (ex.: "Lavanda - 100ml") manda: se ela cita algo que só alguns produtos têm, só eles concorrem.
function confSugerir(l) {
  const ehKit = /^\s*kit\b/i.test(l.anuncio) || /\s\+\s/.test(l.anuncio);
  if (ehKit) { const k = confSugerirKit(l); if (k) return k; }
  const { df } = confRaridade();
  const texto = l.anuncio + ' ' + l.variacao;
  const ta = tokens(l.anuncio);
  const tv = tokens(l.variacao);
  let cands = Object.values(S.products).filter((p) => ehKit === /^\s*kit\b/i.test(p.name) && !conflita(texto, p.name));
  if (tv.size) { const comVar = cands.filter((p) => [...tokens(p.name)].some((w) => tv.has(w))); if (comVar.length) cands = comVar; }
  const notas = cands.map((p) => {
    let s = 0; let fora = 0;
    tokens(p.name).forEach((w) => {
      const peso = 1 / (df.get(w) || 1);
      if (tv.has(w)) s += 2 * peso; else if (ta.has(w)) s += peso; else fora += peso;
    });
    return { p, s: s - fora * 0.25 };
  }).sort((a, b) => b.s - a.s);
  const [m, seg] = notas;
  if (!m || m.s < 0.45 || (seg && m.s - seg.s < 0.2)) return null;
  return m.p;
}
const rotuloAlvo = (p) => (p.kit ? `Kit: ${p.name} · ${p.ean}` : `${p.name} · ${p.ean}`);

// Decantes e amostras: variação de 1, 2, 3, 5 ou 10 ml, ou "amostra"/"decant" no nome do anúncio.
// Não têm EAN e não são bipados: ficam fora do controle de estoque.
const ehDecante = (l) => /(^|[^0-9])(1|2|3|5|10)\s?ml\b/i.test(l.variacao) || /amostr|decant/i.test(l.anuncio);

function confDesenharDecantes() {
  const box = $('#confDecantes');
  const skus = [...new Set(confSemVinculo.filter(ehDecante).map((l) => l.sku).filter(Boolean))];
  box.hidden = !skus.length;
  if (!skus.length) return;
  box.innerHTML = `<b>${skus.length} anúncio(s) parecem decantes ou amostras</b>` +
    '<p class="note">Confira a lista. Ao confirmar, todos viram "Não controlar": aparecem no pedido para lembrar de colocar no pacote, mas não são bipados nem mexem no estoque. Para tirar um da lista, clique nele.</p>' +
    `<div class="cv-chips">${skus.map((k) => `<button type="button" class="cv-chip on" data-chip="${esc(k)}" aria-pressed="true">${esc(k)}</button>`).join('')}</div>` +
    '<button class="b" type="button" id="confDecOk">Marcar os selecionados como não controlar</button>';
}

$('#confDecantes').addEventListener('click', async (e) => {
  const chip = e.target.closest('[data-chip]');
  if (chip) { const on = !chip.classList.contains('on'); chip.classList.toggle('on', on); chip.setAttribute('aria-pressed', on); return; }
  if (e.target.id !== 'confDecOk') return;
  const skus = [...document.querySelectorAll('#confDecantes .cv-chip.on')].map((c) => c.dataset.chip);
  if (!skus.length) return;
  e.target.disabled = true;
  let feitos = 0;
  const erros = [];
  for (const sku of skus) {
    try { await api('POST', '/vinculos', { sku, tipo: 'ignorar' }); feitos += 1; } catch (err) { erros.push(sku + ': ' + err.message); }
  }
  fb($('#confImpFb'), `${feitos} decante(s) marcados como não controlar.` + (erros.length ? ' Falharam: ' + esc(erros.join('; ')) : ''), !erros.length, true);
  await confVinculos();
  await confAtualizarLista();
});

// ---------- Vínculos já feitos (revisar e desfazer) ----------
let confFeitos = [];
async function confCarregarFeitos() {
  try { confFeitos = await api('GET', '/vinculos'); } catch (e) { return; }
  $('#confFeitos').hidden = !confFeitos.length;
  $('#confFeitosN').textContent = `(${confFeitos.length})`;
  confDesenharFeitos();
}
function confDesenharFeitos() {
  const q = confNorm($('#confFeitosBusca').value.trim());
  const lista = confFeitos.filter((v) => !q || confNorm([v.sku, v.variacao, v.anuncio, v.alvo_nome].join(' ')).includes(q));
  const vira = (v) => v.tipo === 'ignorar' ? '<span class="note">Não controlar (não mexe no estoque)</span>'
    : v.tipo === 'kit' ? `<b>Kit: ${esc(v.alvo_nome)}</b>${v.quantidade > 1 ? ` <span class="sit low">×${v.quantidade} por anúncio</span>` : ''}<span class="sub">${v.itens.map((i) => `${i.quantidade}× ${esc(i.nome)}`).join(' + ')}</span>`
      : `<b>${esc(v.alvo_nome)}</b>${v.quantidade > 1 ? ` <span class="sit low">×${v.quantidade} por anúncio</span>` : ''}`;
  $('#confFeitosTab').innerHTML = '<tr><th>Anúncio</th><th>Vira no estoque</th><th class="m-oculta">Feito por</th><th></th></tr>' +
    (lista.map((v) => `<tr><td><span class="p">${esc(v.sku)}${v.variacao ? ' · ' + esc(v.variacao) : ''}</span><span class="sub">${esc((v.anuncio || '(anúncio sem pedido importado)').slice(0, 90))}</span></td>` +
      `<td>${vira(v)}</td><td class="m-oculta"><span class="sub">${esc(v.criado_por || '')} · ${new Date(v.criado_em).toLocaleDateString('pt-BR')}</span></td>` +
      `<td><button type="button" class="b g mini" data-desfazer="${esc(v.chave)}">Desfazer</button></td></tr>`).join('') || '<tr><td colspan="4" class="note">Nada encontrado.</td></tr>');
}
$('#confFeitosBusca').oninput = confDesenharFeitos;
$('#confFeitosTab').addEventListener('click', async (e) => {
  const b = e.target.closest('[data-desfazer]');
  if (!b) return;
  if (!b.dataset.confirmar) { b.dataset.confirmar = '1'; b.textContent = 'Confirmar?'; b.classList.add('perigo'); setTimeout(() => { if (b.isConnected) { delete b.dataset.confirmar; b.textContent = 'Desfazer'; b.classList.remove('perigo'); } }, 4000); return; }
  b.disabled = true;
  try { await api('POST', '/vinculos/excluir', { chave: b.dataset.desfazer }); } catch (err) { b.disabled = false; b.textContent = err.message; return; }
  await confCarregarFeitos(); await confVinculos(); await confAtualizarLista();
});

async function confVinculos() {
  confCarregarFeitos();
  try { confSemVinculo = await api('GET', '/pedidos/sem-vinculo'); } catch (e) { return; }
  $('#confVinc').hidden = !confSemVinculo.length;
  if (!confSemVinculo.length) return;
  confDesenharDecantes();
  $('#dlAlvos').innerHTML = Object.values(S.products).sort((a, b) => a.name.localeCompare(b.name)).map((p) => `<option value="${esc(rotuloAlvo(p))}">`).join('') +
    Object.values(S.kits).map((k) => `<option value="${esc('Kit: ' + k.name + ' · ' + k.code)}">`).join('');
  $('#confVincTab').innerHTML = '<tr><th>Anúncio</th><th class="num">Pedidos</th><th>É qual produto ou kit do estoque?</th><th class="num">Un. por anúncio</th><th></th></tr>' +
    confSemVinculo.map((l, i) => {
      const sug = confSugerir(l);
      return `<tr data-i="${i}"><td><span class="p">${esc(l.sku || '(sem SKU)')}${l.variacao ? ' · ' + esc(l.variacao) : ''}</span><span class="sub">${esc(l.anuncio.slice(0, 90))}</span>` +
        (l.variacao ? `<label class="cv-var"><input type="checkbox" data-so checked> vale só para a variação "${esc(l.variacao)}"</label>` : '') + '</td>' +
        `<td class="num">${l.pedidos}</td>` +
        `<td><input list="dlAlvos" data-alvo placeholder="Digite o nome ou o EAN" value="${sug ? esc(rotuloAlvo(sug)) : ''}" class="${sug ? 'sugestao' : ''}" title="${sug ? 'Sugestão pelo nome: confira antes de vincular' : ''}">${sug ? '<span class="sub cv-sug">sugestão pelo nome, confira · <button type="button" class="cv-trocar" data-trocar>trocar</button></span>' : ''}</td>` +
        `<td class="num"><input type="number" min="1" max="100" value="1" title="Quantas unidades desse produto saem por anúncio vendido (ex.: anúncio de 2 unidades = 2)" data-q class="cv-q"></td>` +
        `<td class="cv-acoes"><button class="b mini" type="button" data-vincular>Vincular</button><button class="b g mini" type="button" data-montar>Montar kit</button><button class="b g mini" type="button" data-ignorar>Não controlar</button></td></tr>`;
    }).join('');
}

$('#confVincTab').addEventListener('input', (e) => { if (e.target.dataset.alvo !== undefined) { e.target.classList.remove('sugestao'); const s = e.target.parentElement.querySelector('.cv-sug'); if (s) s.remove(); } });
// ---------- Montar kit a partir do anúncio ----------
// Para SKU de kit que o sistema ainda não conhece (ex.: KTCHHPB): monta o kit aqui, com sugestão dos produtos
// pelo nome do anúncio ("Kit Perfume X + Body Splash Y"), cadastra com o próprio SKU e já vincula.
function kitPartes(l) {
  let t = l.anuncio.replace(/^\s*kit\s*(c\/|com|de)?\s*/i, '');
  return t.split(/\s*\+\s*|\s+e\s+(?=[A-ZÁ-Ú])/).map((x) => x.trim()).filter((x) => x.length > 2).slice(0, 8).map((x) => {
    const q = x.match(/^(\d{1,2})\s*(x|un\.?|unidades?)?\s+(.*)$/i);
    const nome = q ? q[3] : x;
    const p = confSugerir({ anuncio: nome, variacao: '' });
    return { q: q ? Number(q[1]) : 1, p, nome };
  });
}
const kitLinha = (it = {}) => `<div class="cv-kl"><input list="dlProdKit" data-kp placeholder="Produto (nome ou EAN)" value="${it.p ? esc(rotuloAlvo(it.p)) : ''}" class="${it.p ? 'sugestao' : ''}" title="${it.nome ? 'No anúncio: ' + esc(it.nome) : ''}">` +
  `<input type="number" min="1" max="50" value="${it.q || 1}" data-kq aria-label="Quantidade no kit"><button type="button" class="b g mini" data-krem aria-label="Tirar">×</button></div>`;
function abrirMontarKit(tr, l) {
  const prox = tr.nextElementSibling;
  if (prox && prox.classList.contains('cv-kitrow')) { prox.remove(); return; }
  if (!$('#dlProdKit')) document.body.insertAdjacentHTML('beforeend', '<datalist id="dlProdKit"></datalist>');
  $('#dlProdKit').innerHTML = Object.values(S.products).sort((a, b) => a.name.localeCompare(b.name)).map((p) => `<option value="${esc(rotuloAlvo(p))}">`).join('');
  const sug = kitPartes(l);
  const cod = String(l.sku || '').toUpperCase().replace(/[^A-Z0-9._-]/g, '').slice(0, 40);
  const linha = document.createElement('tr');
  linha.className = 'cv-kitrow';
  linha.innerHTML = `<td colspan="5"><div class="cv-kit"><b>O que vai dentro de 1 kit "${esc(l.sku || '')}"?</b>` +
    `<p class="note">${sug.some((x) => x.p) ? 'Sugestão pelo nome do anúncio: confira cada produto e a quantidade. ' : ''}Para 2 unidades do mesmo produto, coloque 2 na quantidade.</p>` +
    `<div data-klist>${(sug.length ? sug : [{}, {}]).map(kitLinha).join('')}</div>` +
    `<button type="button" class="b g mini" data-kadd>+ produto</button>` +
    `<div class="row cv-kfim"><div><label>Código do kit</label><input data-kcod value="${esc(cod)}" maxlength="40"></div>` +
    `<div class="cp-acoes"><button type="button" class="b" data-ksalvar>Salvar kit e vincular</button><button type="button" class="b g" data-kcancel>Cancelar</button></div></div>` +
    '<span class="sub cv-erro" data-kerro></span></div></td>';
  tr.after(linha);
  linha.addEventListener('input', (e) => { if (e.target.dataset.kp !== undefined) e.target.classList.remove('sugestao'); });
  linha.addEventListener('click', async (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.kadd !== undefined) { linha.querySelector('[data-klist]').insertAdjacentHTML('beforeend', kitLinha()); return; }
    if (b.dataset.krem !== undefined) { b.closest('.cv-kl').remove(); return; }
    if (b.dataset.kcancel !== undefined) { linha.remove(); return; }
    if (b.dataset.ksalvar === undefined) return;
    const erro = (m) => { linha.querySelector('[data-kerro]').textContent = m; };
    const soma = new Map();
    for (const d of linha.querySelectorAll('.cv-kl')) {
      const v = d.querySelector('[data-kp]').value.trim();
      if (!v) continue;
      const p = find(v.includes('·') ? v.split('·').pop().trim() : v);
      if (!p) { erro(`Produto não encontrado: ${v}`); d.querySelector('[data-kp]').focus(); return; }
      soma.set(p.ean, (soma.get(p.ean) || 0) + (Number(d.querySelector('[data-kq]').value) || 1));
    }
    if (!soma.size) { erro('Escolha pelo menos um produto.'); return; }
    const codigo = linha.querySelector('[data-kcod]').value.trim().toUpperCase();
    b.disabled = true;
    try {
      if (!S.kits[codigo]) await api('POST', '/kits', { codigo, nome: l.anuncio.slice(0, 120), itens: [...soma].map(([ean, quantidade]) => ({ ean, quantidade })) });
      const so = tr.querySelector('[data-so]');
      await api('POST', '/vinculos', { sku: l.sku, variacao: l.variacao, so_variacao: !!(so && so.checked), quantidade: Number(tr.querySelector('[data-q]').value) || 1, tipo: 'kit', alvo: codigo });
      await carregar();
      linha.remove();
      tr.classList.add('feito');
      setTimeout(async () => { await confVinculos(); await confAtualizarLista(); }, 250);
    } catch (err) { b.disabled = false; erro(err.message); }
  });
}

// Campo com sugestão: ao clicar, o texto fica selecionado (digitar já substitui) e a lista mostra todos os produtos.
let confSelecionar = null;
$('#confVincTab').addEventListener('focusin', (e) => {
  const i = e.target.closest('[data-alvo].sugestao, [data-kp].sugestao');
  if (i) { i.select(); confSelecionar = i; }
});
// O clique que deu foco não pode desfazer a seleção (o navegador põe o cursor onde clicou).
$('#confVincTab').addEventListener('mouseup', (e) => {
  if (confSelecionar && e.target === confSelecionar) { e.preventDefault(); confSelecionar.select(); }
  confSelecionar = null;
});
$('#confVincTab').addEventListener('click', async (e) => {
  const tr0 = e.target.closest('[data-trocar]');
  if (tr0) { const i = tr0.closest('tr').querySelector('[data-alvo]'); i.value = ''; i.classList.remove('sugestao'); tr0.closest('.cv-sug').remove(); i.focus(); return; }
  const mk = e.target.closest('[data-montar]');
  if (mk) { const t = mk.closest('tr'); abrirMontarKit(t, confSemVinculo[Number(t.dataset.i)]); return; }
  const b = e.target.closest('[data-vincular],[data-ignorar]');
  if (!b) return;
  const tr = b.closest('tr');
  const l = confSemVinculo[Number(tr.dataset.i)];
  const so = tr.querySelector('[data-so]');
  const corpo = { sku: l.sku, variacao: l.variacao, so_variacao: !!(so && so.checked), quantidade: Number(tr.querySelector('[data-q]').value) || 1 };
  if (b.dataset.ignorar !== undefined) corpo.tipo = 'ignorar';
  else {
    const v = tr.querySelector('[data-alvo]').value.trim();
    const cod = v.includes('·') ? v.split('·').pop().trim() : v;
    if (!cod) { tr.querySelector('[data-alvo]').focus(); return; }
    corpo.tipo = /^kit:/i.test(v) || S.kits[cod.toUpperCase()] ? 'kit' : 'produto';
    corpo.alvo = cod;
  }
  b.disabled = true;
  try {
    await api('POST', '/vinculos', corpo);
    tr.classList.add('feito');
    setTimeout(async () => { await confVinculos(); await confAtualizarLista(); }, 250);
  } catch (err) { b.disabled = false; alertaVinculo(tr, err.message); }
});
function alertaVinculo(tr, msg) {
  let el = tr.querySelector('.cv-erro');
  if (!el) { el = document.createElement('span'); el.className = 'sub cv-erro'; tr.children[2].appendChild(el); }
  el.textContent = msg;
}

// ---------- Eventos da tela ----------
// Leitor 2D lendo QR Code: se o conteúdo tem quebra de linha, chegam vários Enter em sequência.
// Tudo o que chega em até 120 ms vira uma leitura só (ninguém aperta Enter duas vezes tão rápido).
let confBuffer = null;
let confBufTimer = null;
$('#confScan').addEventListener('keydown', (e) => {
  if (e.key !== 'Enter') return;
  e.preventDefault();
  const c = e.target.value;
  e.target.value = '';
  confBuffer = confBuffer === null ? c : confBuffer + '\n' + c;
  clearTimeout(confBufTimer);
  confBufTimer = setTimeout(() => { const t = confBuffer.trim(); confBuffer = null; if (t) confCodigo(t); }, 120);
});
$('#confCam').onclick = camAbrir;
$('#confFiltro').onclick = (e) => { const b = e.target.closest('button[data-v]'); if (b) { confFiltro = b.dataset.v; confDesenharLista(); } };
$('#confBusca').oninput = confDesenharLista;
$('#confLista').onclick = (e) => {
  const b = e.target.closest('[data-abrir]');
  if (!b) return;
  if (confAtual && confAtual.dados.pedido.id !== b.dataset.abrir && confFaltam() < confAtual.dados.itens.reduce((s, i) => s + i.quantidade, 0)) {
    confMsg('er', 'Há um pedido pela metade', `Termine o pedido ${esc(confAtual.dados.pedido.id)} ou clique em "Fechar pedido".`); beep(0); return;
  }
  confAtual = null;
  confAbrir(b.dataset.abrir);
};
$('#confPedido').onclick = (e) => {
  if (e.target.id === 'confRecomecar' && confAtual) { confAtual.lidos = {}; confMsg('pend', 'Contagem zerada', 'Bipe os produtos do pacote de novo.'); confDesenharPedido(); }
  if (e.target.id === 'confFechar') { confAtual = null; confMsg('pend', 'Pedido fechado sem baixa', 'Nada foi gravado. Bipe outra etiqueta.'); confDesenharPedido(); }
  if (e.target.id === 'confSoMarcar') confConcluir();
  $('#confScan').focus();
};

// Leitor sempre pronto nesta tela: o foco volta ao campo quando sai de um botão.
function confMarcarLeitor() {
  const ativo = tab === 'conf' && document.activeElement === $('#confScan') && document.hasFocus();
  $('#confLeitor').className = 'leitor ' + (ativo ? 'ok' : 'off');
  $('#confLeitor').textContent = ativo ? 'Leitor pronto' : 'Toque para ativar o leitor';
}
$('#confLeitor').onclick = () => $('#confScan').focus();
$('#confScan').addEventListener('focus', confMarcarLeitor);
$('#confScan').addEventListener('blur', () => setTimeout(() => {
  if (tab === 'conf' && !$('#app').hidden && !CAMPOS_TEXTO.includes(document.activeElement.tagName) && !document.querySelector('dialog[open]')) $('#confScan').focus();
  confMarcarLeitor();
}, 0));
window.addEventListener('focus', confMarcarLeitor);
window.addEventListener('blur', confMarcarLeitor);

// Remover da lista os pedidos a conferir (ex.: já enviados e baixados pela tela Bipar). Não mexe no estoque.
// Dois cliques: o primeiro pede confirmação por 6 segundos.
$('#confLimpar').onclick = async () => {
  const bt = $('#confLimpar');
  const n = confLista.filter((p) => p.status === 'pendente').length;
  if (!bt.dataset.confirmar) {
    bt.dataset.confirmar = '1';
    bt.classList.add('perigo');
    bt.textContent = `Confirmar: remover ${n} pedido(s) da lista (o estoque não muda)`;
    setTimeout(() => { delete bt.dataset.confirmar; bt.classList.remove('perigo'); confKpis(); }, 6000);
    return;
  }
  delete bt.dataset.confirmar;
  bt.classList.remove('perigo');
  bt.disabled = true;
  try {
    const r = await api('POST', '/pedidos/remover-pendentes', {});
    confAtual = null;
    confDesenharPedido();
    fb($('#confImpFb'), `${r.removidos} pedido(s) removidos da lista. O estoque e o histórico não mudaram.`, 1, true);
    await confAtualizarLista();
    if (ehAdmin()) confVinculos();
  } catch (err) { fb($('#confImpFb'), esc(err.message), 0, true); }
  finally { bt.disabled = false; }
};

// Painel de prazos
$('#confPrazos').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  if (b.dataset.prazo) { confPrazo = confPrazo === b.dataset.prazo ? '' : b.dataset.prazo; confFiltro = 'pendente'; confPainelPrazos(); confDesenharLista(); }
});
