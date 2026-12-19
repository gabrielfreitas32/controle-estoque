// Aviso do dia: no primeiro acesso de cada administrador no dia, uma janela com o que está acabando.
// Primeiro os mais vendidos (curva A), depois os zerados e os outros para repor.
// Só aparece se tiver alguma coisa; dá para copiar o texto e mandar por mensagem.
const AVISO_CHAVE = 'estoque_aviso_dia';
const avisoHoje = () => { const d = new Date(); return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`; };
let avisoTexto = '';

function avisoJaVisto() {
  try { return (JSON.parse(localStorage.getItem(AVISO_CHAVE) || '{}'))[usuario.nome] === avisoHoje(); } catch (e) { return false; }
}
function avisoMarcarVisto() {
  try {
    const m = JSON.parse(localStorage.getItem(AVISO_CHAVE) || '{}');
    m[usuario.nome] = avisoHoje();
    localStorage.setItem(AVISO_CHAVE, JSON.stringify(m));
  } catch (e) { /* sem armazenamento */ }
}

const avDura = (d) => (d === null || d === undefined ? '' : d <= 0 ? 'acaba hoje' : `dura ~${d} dia${d > 1 ? 's' : ''}`);

// forcar: abre mesmo que já tenha visto hoje (botão na tela Zerados).
async function avisoDoDia(forcar = false) {
  if (!ehAdmin() || (!forcar && avisoJaVisto())) return;
  let z, rep;
  try {
    [z, rep] = await Promise.all([api('GET', '/zerados'), api('GET', '/reposicao?janela=30&cobertura=30&alerta=15&parado=60')]);
  } catch (e) { return; } // sem conexão: tenta no próximo acesso
  const porEan = Object.fromEntries(rep.itens.map((i) => [i.ean, i]));
  const acabando = z.acabando || [];
  const zer = (z.zerados || []).map((x) => ({ ...x, curva: porEan[x.ean]?.curva || null }))
    .sort((a, b) => (a.curva === 'A' ? 0 : 1) - (b.curva === 'A' ? 0 : 1) || b.vendidos_30 - a.vendidos_30);
  const ja = new Set(acabando.map((a) => a.ean));
  const repor = rep.itens.filter((i) => i.status === 'repor' && !ja.has(i.ean))
    .sort((a, b) => (a.curva === 'B' ? 0 : 1) - (b.curva === 'B' ? 0 : 1) || (a.dias_restantes ?? 999) - (b.dias_restantes ?? 999) || a.saldo - b.saldo);
  avisoMarcarVisto();
  if (!forcar && !acabando.length && !zer.length && !repor.length) return;

  const forn = (i) => (i && i.fornecedor ? i.fornecedor : '');
  const det = (...p) => p.filter(Boolean).join(' · ');
  const hoje = new Date().toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: '2-digit' });
  const linhas = [`Estoque baixo · ${hoje}`];
  let html = '';

  linhas.push('', `MAIS VENDIDOS (curva A) acabando: ${acabando.length}`);
  html += `<h3 class="av-tit">Mais vendidos acabando <span class="zer-n">${acabando.length}</span></h3>`;
  if (!acabando.length) { linhas.push('Nenhum.'); html += '<p class="zer-vazio">Nenhum. Tudo certo com a curva A.</p>'; }
  html += acabando.map((a) => {
    const d = det(avDura(a.dias_restantes), a.a_caminho ? `${a.a_caminho} a caminho` : '', forn(porEan[a.ean]));
    linhas.push(`${a.nivel === 'urgente' ? '🔴' : '🟡'} ${a.nome}${a.sku ? ` (${a.sku})` : ''}: restam ${a.saldo}${d ? ' · ' + d : ''}`);
    return `<li><span class="zer-resta ${a.nivel}">${a.saldo}</span><span><b>${esc(a.nome)}</b><span class="sub">${esc(d)}</span></span></li>`;
  }).join('').replace(/^(.+)$/s, '<ul class="av-lista">$1</ul>');

  if (zer.length) {
    linhas.push('', `ZERADOS: ${zer.length}`);
    html += `<h3 class="av-tit">Zerados <span class="zer-n">${zer.length}</span></h3><ul class="av-lista">` + zer.slice(0, 12).map((x) => {
      const d = det(x.curva === 'A' ? 'curva A' : '', `vendeu ${x.vendidos_30} em 30 dias`, x.pausado_em ? 'anúncios pausados' : 'pausar anúncios', forn(porEan[x.ean]));
      linhas.push(`⚫ ${x.nome}${x.sku ? ` (${x.sku})` : ''} · ${d}`);
      return `<li><span class="zer-resta urgente">0</span><span><b>${esc(x.nome)}</b><span class="sub">${esc(d)}</span></span></li>`;
    }).join('') + '</ul>' + (zer.length > 12 ? `<p class="note">E mais ${zer.length - 12} na tela Zerados.</p>` : '');
  }

  if (repor.length) {
    linhas.push('', `OUTROS PARA REPOR: ${repor.length}`);
    html += `<h3 class="av-tit">Outros para repor <span class="zer-n">${repor.length}</span></h3><ul class="av-lista">` + repor.slice(0, 8).map((i) => {
      const d = det(i.curva ? `curva ${i.curva}` : '', avDura(i.dias_restantes), i.a_caminho ? `${i.a_caminho} a caminho` : '', forn(i));
      linhas.push(`• ${i.nome}${i.sku ? ` (${i.sku})` : ''}: restam ${i.saldo}${d ? ' · ' + d : ''}`);
      return `<li><span class="zer-resta">${i.saldo}</span><span><b>${esc(i.nome)}</b><span class="sub">${esc(d)}</span></span></li>`;
    }).join('') + '</ul>' + (repor.length > 8 ? `<p class="note">E mais ${repor.length - 8} na tela Reposição.</p>` : '');
  }
  avisoTexto = linhas.join('\n');
  $('#avTopo').textContent = `Bom dia, ${usuario.nome}. Antes de começar:`;
  $('#avCorpo').innerHTML = html;
  const dlg = $('#dAviso');
  if (!dlg.open) dlg.showModal();
}

$('#avFechar').onclick = () => $('#dAviso').close();
$('#avZer').onclick = () => { $('#dAviso').close(); go('zer'); };
$('#avRepo').onclick = () => { $('#dAviso').close(); go('repo'); };
$('#avCopiar').onclick = async () => {
  const ok = await copiarTexto(avisoTexto);
  $('#avCopiar').textContent = ok ? 'Copiado ✓' : 'Não copiou';
  setTimeout(() => { $('#avCopiar').textContent = 'Copiar para mandar'; }, 1500);
};
$('#zerAviso').onclick = () => avisoDoDia(true);
