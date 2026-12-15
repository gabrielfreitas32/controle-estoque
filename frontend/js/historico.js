// Tela Histórico: movimentações com filtro (a busca é feita no servidor) e estorno (somente administrador).
let tempoBusca;
let estornando = null; // lançamento escolhido para estornar

function rotuloTipo(m) { return m.estornoDe ? 'Estorno' : TN[m.type]; }

let hPeriodo = 'hoje';
let hTipo = '';
function desdeDoPeriodo() {
  if (!hPeriodo) return '';
  const d = new Date();
  const inicio = new Date(d.getFullYear(), d.getMonth(), d.getDate() - (hPeriodo === 'hoje' ? 0 : Number(hPeriodo) - 1));
  return String(inicio.getTime());
}

async function hist() {
  const q = $('#hq').value.trim();
  const adm = ehAdmin();
  document.querySelectorAll('#hPer button').forEach((b) => b.classList.toggle('on', b.dataset.d === hPeriodo));
  document.querySelectorAll('#hTipo button').forEach((b) => b.classList.toggle('on', b.dataset.t === hTipo));
  try {
    const desde = desdeDoPeriodo();
    const l = (await api('GET', '/movimentacoes?limite=300' + (q ? '&busca=' + encodeURIComponent(q) : '') + (desde ? '&desde=' + desde : '') + (hTipo ? '&tipo=' + hTipo : ''))).map(dMov);
    const un = l.filter((m) => !m.estornadoPor && !m.estornoDe).reduce((s, m) => s + Math.abs(m.q), 0);
    $('#hResumo').textContent = l.length ? `${l.length} lançamento${l.length === 1 ? '' : 's'}${l.length === 300 ? ' (mostrando os 300 mais recentes)' : ''}, ${un} unidade${un === 1 ? '' : 's'} movimentada${un === 1 ? '' : 's'}` : '';
    const acao = (m) => {
      if (m.estornadoPor) return '<span class="tag">Estornado</span>';
      if (m.estornoDe) return `<span class="note">estorno de #${m.estornoDe}</span>`;
      return (m.type === 'entrada' || m.type === 'saida') ? `<button class="b g mini" data-estornar="${m.id}">Estornar</button>` : '';
    };
    $('#hist').innerHTML = '<tr><th>Data/hora</th><th>Tipo</th><th>Produto</th><th>EAN</th><th>Qtd</th><th>Saldo após</th><th>Referência</th><th>Usuário</th><th>Obs.</th>' + (adm ? '<th class="acao"></th>' : '') + '</tr>' +
      (l.map((m) => `<tr class="${m.estornadoPor ? 'estornado' : ''}"><td>${fmt(m.t)}</td><td>${rotuloTipo(m)}</td><td>${esc(m.name)}</td><td>${esc(m.ean)}</td><td class="${m.q < 0 ? 'neg' : 'pos'}">${m.q > 0 ? '+' : ''}${m.q}</td><td>${m.bal}</td><td>${esc(m.ref)}</td><td>${esc(m.user)}</td><td>${esc(m.note)}</td>${adm ? '<td class="acao">' + acao(m) + '</td>' : ''}</tr>`).join('')
        || `<tr><td colspan="${adm ? 10 : 9}" class="note">Nenhuma movimentação neste filtro.</td></tr>`);
    // No celular: cartões com o produto e a quantidade em destaque
    const quando = (t) => new Date(t).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
    $('#histCartoes').innerHTML = l.map((m) => `<div class="cartao mov ${m.estornadoPor ? 'estornado' : ''}">` +
      `<div class="c-txt"><p class="c-nome">${esc(m.name)}</p><p class="c-sub">${rotuloTipo(m)} · ${quando(m.t)}${m.ref ? ' · ' + esc(m.ref) : ''} · ${esc(m.user)}</p>` +
      (m.note ? `<p class="c-sub">${esc(m.note)}</p>` : '') + (adm ? `<div class="c-acao">${acao(m)}</div>` : '') + '</div>' +
      `<div class="c-num ${m.q < 0 ? 'neg' : 'pos'}">${m.q > 0 ? '+' : '−'}${Math.abs(m.q)}<span>saldo ${m.bal}</span></div></div>`).join('')
      || '<p class="note">Nenhuma movimentação neste filtro.</p>';
    estornando = null;
    window._histLista = l;
  } catch (e) { /* mantém a tabela anterior */ }
}

$('#hq').oninput = () => { clearTimeout(tempoBusca); tempoBusca = setTimeout(hist, 250); };
$('#hPer').onclick = (e) => { const b = e.target.closest('button'); if (b) { hPeriodo = b.dataset.d; hist(); } };
$('#hTipo').onclick = (e) => { const b = e.target.closest('button'); if (b) { hTipo = b.dataset.t; hist(); } };

/* ---------- Estorno ---------- */
const abrirEstorno = (e) => {
  const b = e.target.closest('button[data-estornar]');
  if (!b) return;
  const m = (window._histLista || []).find((x) => String(x.id) === b.dataset.estornar);
  if (!m) return;
  estornando = m;
  // Resumo com tudo que identifica a linha, para não estornar o lançamento errado.
  const kit = m.note && m.note.startsWith('Kit ');
  const linha = (rot, val) => (val ? `<dt>${rot}</dt><dd>${esc(val)}</dd>` : '');
  $('#eResumo').innerHTML = linha('Lançamento', `${rotuloTipo(m)} de ${Math.abs(m.q)} un.`) + linha('Produto', m.name) +
    linha('Quando', new Date(m.t).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })) +
    linha('Pedido / conta', m.ref) + linha('Bipado por', m.user) + (kit ? linha('Kit', m.note.slice(4)) : '');
  $('#eNota').textContent = (kit ? 'O estorno desfaz todas as linhas deste kit. ' : '') + 'O lançamento original continua no histórico, marcado como estornado.';
  $('#eMotivo').value = '';
  $('#eFb').hidden = true;
  $('#dEstorno').showModal();
  $('#eMotivo').focus();
};
$('#hist').onclick = abrirEstorno;
$('#histCartoes').onclick = abrirEstorno;
$('#eCancelar').onclick = () => $('#dEstorno').close();

$('#fEstorno').addEventListener('submit', async (e) => {
  e.preventDefault();
  if (!estornando) return;
  const motivo = $('#eMotivo').value.trim();
  if (motivo.length < 3) return fb($('#eFb'), 'Informe o motivo do estorno (pelo menos 3 caracteres).', 0, 1);
  try {
    const r = await api('POST', '/movimentacoes/' + estornando.id + '/estorno', { motivo });
    $('#dEstorno').close();
    await carregar();
    await hist();
    fb($('#hFb'), '' + esc(r.mensagem), 1);
  } catch (err) { fb($('#eFb'), esc(err.message), 0, 1); }
});
