// Tela Bipar: envia cada bipe ao servidor, que valida o saldo e grava a movimentação.
let fila = Promise.resolve(); // bipes são processados em ordem, sem perder nenhum

function setMode(m) {
  mode = m;
  $('#mIn').classList.toggle('on', m === 'entrada');
  $('#mOut').classList.toggle('on', m === 'saida');
  $('#t-bipar').dataset.modo = m; // a cor do modo pinta a faixa de bipagem inteira
  $('#scan').focus();
}
$('#mIn').onclick = () => setMode('entrada');
$('#mOut').onclick = () => setMode('saida');

/* ---------- Leitor pronto? O código bipado só entra se o campo de bipagem estiver com o foco ---------- */
const CAMPOS_TEXTO = ['INPUT', 'SELECT', 'TEXTAREA'];

function marcarLeitor() {
  const ativo = tab === 'bipar' && document.activeElement === $('#scan') && document.hasFocus();
  $('#leitor').className = 'leitor ' + (ativo ? 'ok' : 'off');
  $('#leitor').textContent = ativo ? 'Leitor pronto' : 'Toque para ativar o leitor';
}

// Se o foco ficou num botão ou na página (não num campo de texto), devolve ao campo de bipagem.
function refocarLeitor() {
  if (tab !== 'bipar' || $('#app').hidden) return;
  if (!CAMPOS_TEXTO.includes(document.activeElement.tagName)) $('#scan').focus();
}

$('#leitor').onclick = () => $('#scan').focus();
$('#scan').addEventListener('focus', marcarLeitor);
$('#scan').addEventListener('blur', () => setTimeout(() => { refocarLeitor(); marcarLeitor(); }, 0));
window.addEventListener('focus', () => { refocarLeitor(); marcarLeitor(); });
window.addEventListener('blur', marcarLeitor);

/* ---------- Referência (pedido/conta) em uso ----------
   Fica valendo para vários bipes (pedido com vários itens), mas aparece em destaque na faixa
   e se apaga sozinha depois de 3 minutos sem bipar. */
const REF_EXPIRA_MS = 3 * 60_000;
let refTimer = null;
function mostrarRef() {
  const v = $('#ref').value.trim();
  $('#refAtiva').hidden = !v;
  $('#refTexto').textContent = v;
}
function limparRef() {
  clearTimeout(refTimer);
  $('#ref').value = '';
  mostrarRef();
}
function renovarRef() {
  clearTimeout(refTimer);
  if ($('#ref').value.trim()) refTimer = setTimeout(limparRef, REF_EXPIRA_MS);
}
$('#ref').addEventListener('input', () => { mostrarRef(); renovarRef(); });
$('#refLimpar').onclick = () => { limparRef(); $('#scan').focus(); };

// Enter na quantidade ou na referência devolve o foco ao campo de bipagem.
['#qty', '#ref'].forEach((sel) => $(sel).addEventListener('keydown', (e) => {
  if (e.key === 'Enter') { e.preventDefault(); $('#scan').focus(); }
}));

const horaCurta = (t) => new Date(t).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });

// Últimas movimentações: nome do produto com tipo e referência embaixo; quantidade e saldo sempre à direita.
async function recent() {
  try {
    const l = (await api('GET', '/movimentacoes?limite=8')).map(dMov);
    $('#recent').innerHTML = '<tr><th>Hora</th><th>Produto</th><th class="num">Qtd</th><th class="num">Saldo</th></tr>' +
      (l.map((m) => `<tr><td class="hora">${horaCurta(m.t)}</td><td><span class="p">${esc(m.name)}</span><span class="sub">${rotuloTipo(m)}${m.ref ? ', ' + esc(m.ref) : ''}</span></td>` +
        `<td class="num ${m.q < 0 ? 'neg' : 'pos'}">${m.q > 0 ? '+' : '−'}${Math.abs(m.q)}</td><td class="num saldo">${m.bal}</td></tr>`).join('')
        || '<tr><td colspan="4" class="note">Nenhuma movimentação ainda.</td></tr>');
  } catch (e) { /* mantém a tabela anterior */ }
}

// Bipes desta sessão, inclusive os recusados (que não entram no histórico).
const tentativas = [];
// extra (opcional): { nome, sinal, modo } para mostrar a linha como na fita: hora, produto e a mudança na cor do modo.
function anotar(ok, codigo, texto, ms, extra) {
  const p = document.getElementById('proc'); if (p) p.remove();
  tentativas.unshift({ ok, codigo, texto, ms, extra, hora: new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) });
  tentativas.length = Math.min(tentativas.length, 5);
  $('#tent').innerHTML = tentativas.map((t) =>
    `<div class="${t.ok ? 'bom' : 'ruim'}" title="${esc(t.texto)}${t.codigo ? ' · código ' + esc(t.codigo) : ''}${t.ms != null ? ' · ' + t.ms + ' ms' : ''}"><span class="h">${t.hora}</span>` +
    (t.extra ? `<span class="tx">${esc(t.extra.nome)}</span><b class="d ${t.extra.modo}">${t.extra.sinal}</b>`
      : `<span class="tx">${t.ok ? '' : '<b>Recusado.</b> '}${esc(t.texto)}</span>`) + '</div>').join('');
}

// Destaque curto (140 ms) a cada bipe: o operador percebe que mudou mesmo quando bipa o mesmo produto.
const semMovimento = window.matchMedia('(prefers-reduced-motion: reduce)');
function piscar(el) {
  if (semMovimento.matches || !el.animate) return;
  el.animate([{ transform: 'translateY(-3px)', opacity: 0.55 }, { transform: 'none', opacity: 1 }],
    { duration: 140, easing: 'cubic-bezier(.23,1,.32,1)' });
}

/* ---------- Desfazer o último bipe (o próprio operador, até 2 minutos) ---------- */
const DESFAZER_MS = 2 * 60_000;
let desfazerTimer = null;
function botaoDesfazer(r) {
  clearTimeout(desfazerTimer);
  if (!r.movimentacao) return '';
  desfazerTimer = setTimeout(() => { const b = $('#bDesfazer'); if (b) b.remove(); }, DESFAZER_MS);
  return `<button class="b desfazer" id="bDesfazer" type="button" data-id="${r.movimentacao}">Desfazer</button>`;
}
$('#fb').addEventListener('click', async (e) => {
  const b = e.target.closest('#bDesfazer');
  if (!b) return;
  b.disabled = true;
  b.textContent = 'Desfazendo…';
  try {
    const r = await api('POST', '/movimentacoes/' + b.dataset.id + '/desfazer');
    clearTimeout(desfazerTimer);
    const f = $('#fb');
    f.className = 'resultado desfeito';
    const itens = r.produtos.map((p) => `${esc(p.nome)}: saldo ${p.saldo}`).join('<br>');
    f.innerHTML = `<div class="r-txt"><p class="r-tipo">Bipe desfeito</p><p class="r-nome">${itens}</p><p class="r-info">Fica no histórico como estorno.</p></div>`;
    anotar(true, '', 'Desfeito: ' + r.produtos.map((p) => p.nome).join(', '), null);
    piscar(f);
    recent();
  } catch (err) {
    b.remove();
    $('#fb').insertAdjacentHTML('beforeend', `<p class="r-erro-desfazer">${esc(err.message)}</p>`);
  }
  $('#scan').focus();
});

// Monta o painel de resultado a partir da resposta do servidor (só apresentação).
function mostrarAceito(r, modo, quantidade) {
  const f = $('#fb');
  const verbo = modo === 'saida' ? 'Saída' : 'Entrada';
  const avisosA = modo === 'saida' ? (r.produtos || []).map((p) => [p, zerAvisoCurvaA(p)]).filter(([, a]) => a) : [];
  if ((r.produtos || []).some((p) => p.alerta === 'zerado') || avisosA.length) zerAtualizarSelo();
  if (r.alvo === 'kit') {
    const nomeKit = (/kit (.*) ×\d+/.exec(r.mensagem) || [])[1] || 'Kit';
    f.className = 'resultado ok kit';
    f.innerHTML = `<div class="r-txt"><p class="r-tipo">Saída de ${quantidade} kit${quantidade > 1 ? 's' : ''}</p><p class="r-nome">${esc(nomeKit)}</p>` +
      `<ul class="r-itens">${r.produtos.map((p) => `<li><span>${esc(p.nome)}</span><b class="${p.alerta ? 'alerta' : ''}">${p.saldo}</b></li>`).join('')}</ul>` +
      avisosA.map(([p, a]) => `<p class="r-alerta">${esc(p.nome)}: ${a}</p>`).join('') + `${botaoDesfazer(r)}</div>`;
    return;
  }
  const p = (r.produtos || [])[0];
  if (!p) { f.className = 'resultado ok'; f.innerHTML = `<div class="r-txt"><p class="r-nome">${esc(r.mensagem)}</p></div>`; return; }
  const alerta = p.alerta === 'zerado' ? 'Acabou o estoque. Pause os anúncios (tela Zerados).'
    : avisosA.length ? avisosA[0][1]
      : p.alerta === 'baixo' ? `Abaixo do mínimo de ${p.estoque_minimo}.` : '';
  f.className = 'resultado ok';
  f.innerHTML = `<div class="r-txt"><p class="r-tipo">${verbo} de ${quantidade} un.</p><p class="r-nome">${esc(p.nome)}</p>${alerta ? `<p class="r-alerta">${alerta}</p>` : ''}${botaoDesfazer(r)}</div>` +
    `<div class="r-saldo ${p.alerta ? 'alerta' : ''}"><span class="r-num">${p.saldo}</span><span class="r-rot">em estoque</span>` +
    `<span class="r-delta">${modo === 'saida' ? p.saldo + quantidade : p.saldo - quantidade} → <b>${p.saldo}</b></span></div>`;
}

function mostrarRecusado(e, codigo) {
  const f = $('#fb');
  f.className = 'resultado er';
  const podeCadastrar = e.codigo === 'NAO_CADASTRADO' && ehAdmin();
  f.innerHTML = `<div class="r-txt"><p class="r-tipo">Recusado, nada foi registrado</p><p class="r-nome">${esc(e.message)}</p><p class="r-info">Código lido: ${esc(codigo)}</p>` +
    (podeCadastrar ? '<button class="b" id="goReg" type="button">Cadastrar este produto</button>' : '') + '</div>';
  if (podeCadastrar) $('#goReg').onclick = () => { go('cadastro'); fillForm({ ean: codigo, name: '', sku: '', loc: '', min: 0, qty: 0 }, true); $('#pName').focus(); };
}

/* ---------- Fila sem internet ----------
   Se o servidor não responder, o bipe fica guardado neste aparelho (com um código único) e é enviado
   sozinho quando a conexão volta. O servidor ignora reenvios do mesmo bipe, então nada conta em dobro.
   Bipes recusados no envio (ex.: sem saldo) ficam listados até alguém dispensar. */
const FILA_KEY = 'estoque_fila_offline';
const RECUSADOS_KEY = 'estoque_fila_recusados';
const ler = (k) => { try { return JSON.parse(localStorage.getItem(k) || '[]'); } catch (e) { return []; } };
const gravar = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* sem armazenamento */ } };
const novoId = () => Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
const semConexao = (e) => e && (e.codigo === 'SEM_CONEXAO' || e.codigo === 'TIMEOUT');
let enviandoFila = false;

function mostrarFila() {
  const fila = ler(FILA_KEY), rec = ler(RECUSADOS_KEY);
  const el = $('#filaOff');
  el.hidden = !fila.length && !rec.length;
  el.className = 'fila-off' + (rec.length ? ' tem-recusa' : '');
  el.innerHTML = (fila.length ? `<p><b>${fila.length}</b> bipe${fila.length > 1 ? 's' : ''} guardado${fila.length > 1 ? 's' : ''} sem internet. Envio automático quando a conexão voltar.</p>` : '') +
    (rec.length ? `<p><b>${rec.length}</b> bipe${rec.length > 1 ? 's' : ''} guardado${rec.length > 1 ? 's foram recusados' : ' foi recusado'} ao enviar:</p><ul>${rec.map((r) => `<li>${esc(r.nome || r.codigo)} (${r.tipo === 'saida' ? 'saída' : 'entrada'} de ${r.quantidade}): ${esc(r.erro)}</li>`).join('')}</ul><button type="button" id="filaOk">Já conferi, dispensar</button>` : '');
}
$('#filaOff').addEventListener('click', (e) => { if (e.target.id === 'filaOk') { gravar(RECUSADOS_KEY, []); mostrarFila(); $('#scan').focus(); } });

function guardarNaFila(item) {
  const fila = ler(FILA_KEY); fila.push(item); gravar(FILA_KEY, fila); mostrarFila();
}

// Envia a fila em ordem. Para no primeiro erro de conexão (tenta de novo depois).
async function enviarFila() {
  if (enviandoFila || !token) return;
  enviandoFila = true;
  try {
    for (;;) {
      const fila = ler(FILA_KEY);
      if (!fila.length) break;
      const it = fila[0];
      try {
        await api('POST', '/movimentacoes', { tipo: it.tipo, codigo: it.codigo, quantidade: it.quantidade, referencia: it.referencia, idCliente: it.id });
      } catch (e) {
        if (semConexao(e)) break;
        if (e.status === 401) break; // sessão expirou: envia depois do novo login
        const rec = ler(RECUSADOS_KEY); rec.push({ ...it, erro: e.message }); gravar(RECUSADOS_KEY, rec);
        beep(0);
      }
      gravar(FILA_KEY, ler(FILA_KEY).filter((x) => x.id !== it.id));
      mostrarFila();
    }
  } finally { enviandoFila = false; }
  if (!ler(FILA_KEY).length && tab === 'bipar') recent();
}
window.addEventListener('online', enviarFila);
setInterval(() => { if (ler(FILA_KEY).length) enviarFila(); }, 15000);

function mostrarGuardado(codigo, quantidade, modo) {
  const f = $('#fb');
  const p = find(codigo);
  const kit = S.kits[String(codigo).toUpperCase()];
  const nome = p ? p.name : kit ? kit.name : 'Código ' + codigo;
  f.className = 'resultado pendente';
  f.innerHTML = `<div class="r-txt"><p class="r-tipo">Sem internet: ${modo === 'saida' ? 'saída' : 'entrada'} de ${quantidade} guardada</p><p class="r-nome">${esc(nome)}</p>` +
    `<p class="r-info">Será registrada sozinha quando a conexão voltar. Pode continuar bipando.</p></div>`;
}

async function processarBipe(codigo, quantidade, referencia, modo) {
  const f = $('#fb');
  const t0 = performance.now();
  const item = { id: novoId(), tipo: modo, codigo, quantidade, referencia, nome: (find(codigo) || {}).name || (S.kits[String(codigo).toUpperCase()] || {}).name || '', t: Date.now() };
  // Se já há bipes esperando, este entra no fim da fila (mantém a ordem).
  if (ler(FILA_KEY).length) {
    guardarNaFila(item); beep(1); mostrarGuardado(codigo, quantidade, modo); piscar(f); enviarFila(); $('#scan').focus(); return;
  }
  $('#tent').insertAdjacentHTML('afterbegin', '<div id="proc"><span class="h">…</span><span class="tx">Registrando ' + esc(codigo) + '</span></div>');
  try {
    const r = await api('POST', '/movimentacoes', { tipo: modo, codigo, quantidade, referencia, idCliente: item.id });
    const nomeLinha = r.alvo === 'kit' ? ((/kit (.*) ×\d+/.exec(r.mensagem) || [])[1] || 'Kit') : ((r.produtos || [])[0] || {}).nome;
    anotar(true, codigo, r.mensagem, Math.round(performance.now() - t0),
      nomeLinha ? { nome: nomeLinha, sinal: (modo === 'saida' ? '−' : '+') + quantidade, modo } : null);
    beep(1);
    mostrarAceito(r, modo, quantidade);
    recent();
  } catch (e) {
    if (semConexao(e)) {
      guardarNaFila(item);
      anotar(true, codigo, 'Guardado sem internet: ' + (item.nome || codigo), null);
      beep(1);
      mostrarGuardado(codigo, quantidade, modo);
      piscar(f);
      $('#scan').focus();
      return;
    }
    anotar(false, codigo, e.message, Math.round(performance.now() - t0));
    beep(0);
    mostrarRecusado(e, codigo);
  }
  piscar(f);
  $('#scan').focus();
}

// Usado pelo leitor USB (campo de bipagem) e pela câmera: coloca o código na fila de registro.
function registrarCodigo(codigo) {
  const quantidade = Math.max(1, parseInt($('#qty').value, 10) || 1);
  const referencia = $('#ref').value.trim();
  const modo = mode;
  $('#lido').textContent = 'Último código lido: ' + codigo + ' (' + codigo.length + ' caracteres)';
  $('#qty').value = 1;
  renovarRef();
  fila = fila.then(() => processarBipe(codigo, quantidade, referencia, modo)).catch(() => {});
}

$('#scan').addEventListener('keydown', (e) => {
  if (e.key !== 'Enter') return;
  const codigo = e.target.value.trim();
  if (!codigo) return;
  e.target.value = '';
  registrarCodigo(codigo);
});
