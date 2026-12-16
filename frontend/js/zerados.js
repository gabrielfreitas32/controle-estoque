// Tela Zerados: produto que acabou = pausar os anúncios nas lojas; voltou a ter estoque = reativar.
// O número no menu mostra quantos estão esperando alguém pausar ou reativar.
let zerDados = null;
let zerVerPausados = false;
let zerCurvaA = new Set(); // EANs dos mais vendidos (curva A), para o aviso no bipe
let zerLimites = { atencao: 10, urgente: 5 };
// Saída deixou um mais vendido com pouco estoque? Devolve o aviso (ou '').
function zerAvisoCurvaA(p) {
  if (!p || p.saldo <= 0 || !zerCurvaA.has(p.ean) || p.saldo > zerLimites.atencao) return '';
  return p.saldo <= zerLimites.urgente ? `Mais vendido quase acabando: restam ${p.saldo}. Repor já e cuidado para não vender sem ter.`
    : `Mais vendido acabando: restam ${p.saldo}. Hora de repor.`;
}

const zerQuando = (ms) => {
  const dias = Math.floor((Date.now() - ms) / 86_400_000);
  const hora = new Date(ms).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  return dias <= 0 ? 'hoje, ' + hora : dias === 1 ? 'ontem, ' + hora : `há ${dias} dias (${new Date(ms).toLocaleDateString('pt-BR')})`;
};

// Número no menu (computador e celular).
function zerSelo(n) {
  document.querySelectorAll('[data-t="zer"], #bMais').forEach((b) => {
    if (b.id === 'bMais' && !document.querySelector('#dMais [data-t="zer"]')) return;
    let s = b.querySelector('.selo');
    if (!n) { if (s) s.remove(); return; }
    if (!s) { s = document.createElement('span'); s.className = 'selo'; b.appendChild(s); }
    s.textContent = n > 99 ? '99+' : n;
    s.setAttribute('aria-label', `${n} para pausar ou reativar`);
  });
}
async function zerAtualizarSelo() {
  try {
    const r = await api('GET', '/zerados');
    zerSelo(r.pendentes);
    zerCurvaA = new Set(r.curva_a || []);
    if (r.limites) zerLimites = r.limites;
    return r;
  } catch (e) { return null; }
}

async function zerados() {
  const r = await zerAtualizarSelo();
  if (!r) { $('#zerArea').innerHTML = '<p class="note">Não deu para carregar a lista agora. Tente de novo em instantes.</p>'; return; }
  zerDados = r;
  if (tab === 'zer') zerDesenhar();
}

function zerCartao(z, modo) {
  const skus = [...new Set([z.sku, ...z.kits.map((k) => k.codigo), ...z.anuncios].filter(Boolean))];
  const kits = z.kits.map((k) => `<span class="zer-chip">${esc(k.nome)}</span>`).join('');
  const linhaInfo = modo === 'reativar'
    ? `Voltou ${zerQuando(z.voltou_em)} · agora tem <b>${z.saldo}</b> em estoque`
    : `Zerou ${zerQuando(z.zerou_em)} · vendeu ${z.vendidos_30} nos últimos 30 dias`;
  const acao = modo === 'pausar' ? `<button class="b" type="button" data-zer="pausado" data-ean="${esc(z.ean)}">Já pausei</button>`
    : modo === 'reativar' ? `<button class="b" type="button" data-zer="reativado" data-ean="${esc(z.ean)}">Já reativei</button>`
      : `<button class="b g mini" type="button" data-zer="desfazer" data-ean="${esc(z.ean)}">Ainda não pausei</button>`;
  return `<div class="zer-item ${modo}">` +
    `<div class="zer-txt"><b>${esc(z.nome)}</b><span class="sub">${linhaInfo}</span>` +
    (modo === 'pausados' ? `<span class="sub">Pausado por ${esc(z.pausado_por)} ${zerQuando(z.pausado_em)}</span>` : '') +
    (skus.length ? `<span class="zer-skus">SKU ${skus.map((s) => `<code>${esc(s)}</code>`).join(' ')}` +
      `<button class="b g mini" type="button" data-zer-copiar="${esc(skus.join(' '))}">Copiar</button></span>` : '') +
    (kits ? `<span class="zer-kits">${modo === 'reativar' ? 'Kits que voltam junto' : 'Kits que também param'}: ${kits}</span>` : '') +
    `</div><div class="zer-acao">${acao}</div></div>`;
}

function zerDesenhar() {
  const { zerados: zs, voltaram, kits_incompletos: incompletos, acabando = [] } = zerDados;
  const pausar = zs.filter((z) => !z.pausado_em);
  const pausados = zs.filter((z) => z.pausado_em);
  const bloco = (titulo, texto, itens, modo, vazio) => `<div class="card zer-bloco ${modo}"><div class="zer-cab"><h3>${titulo}</h3><span class="zer-n">${itens.length}</span></div>` +
    `<p class="note">${texto}</p>${itens.length ? itens.map((z) => zerCartao(z, modo)).join('') : `<p class="zer-vazio">${vazio}</p>`}</div>`;
  $('#zerArea').innerHTML =
    bloco('Zerou: pausar os anúncios', 'Pause o anúncio deste produto (e dos kits dele) nas 3 contas da Shopee, no Mercado Livre e no TikTok Shop, para não vender o que não tem. Depois toque em "Já pausei".',
      pausar, 'pausar', 'Nenhum produto zerado esperando. Tudo certo.') +
    `<div class="card zer-bloco acabando"><div class="zer-cab"><h3>Mais vendidos acabando</h3><span class="zer-n">${acabando.length}</span></div>` +
      `<p class="note">Produtos da curva A com ${zerLimites.atencao} ou menos em estoque (vermelho: ${zerLimites.urgente} ou menos). Reponha antes de zerar e confira se o estoque dos anúncios nas lojas bate com o daqui, para não vender o que não tem.</p>` +
      (acabando.length ? acabando.map((a) => `<div class="zer-item"><div class="zer-txt"><b>${esc(a.nome)}</b>` +
        `<span class="sub"><span class="zer-resta ${a.nivel}">Restam ${a.saldo}</span>${a.media_dia ? ` · vende uns ${String(a.media_dia).replace('.', ',')} por dia` : ''}${a.a_caminho ? ` · <b>${a.a_caminho} a caminho</b>` : ''}${a.dias_restantes !== null ? ` · acaba em ${a.dias_restantes <= 0 ? 'menos de 1 dia' : '~' + a.dias_restantes + ' dia' + (a.dias_restantes > 1 ? 's' : '')}` : ''}</span>` +
        (a.sku ? `<span class="zer-skus">SKU <code>${esc(a.sku)}</code></span>` : '') +
        (a.kits.length ? `<span class="zer-kits">Também em: ${a.kits.map((k) => `<span class="zer-chip">${esc(k.nome)}</span>`).join('')}</span>` : '') +
        '</div></div>').join('') : '<p class="zer-vazio">Nenhum mais vendido com estoque baixo.</p>') + '</div>' +
    bloco('Voltou a ter estoque: reativar', 'Estes estavam pausados e chegou mercadoria. Reative os anúncios e toque em "Já reativei".',
      voltaram, 'reativar', 'Nada para reativar.') +
    (incompletos.length ? `<div class="card zer-bloco kits"><div class="zer-cab"><h3>Kits que não fecham</h3><span class="zer-n">${incompletos.length}</span></div>` +
      '<p class="note">Ainda tem a peça, mas não o suficiente para montar um kit. Pause o anúncio do kit ou reponha a peça.</p>' +
      incompletos.map((k) => `<div class="zer-item"><div class="zer-txt"><b>${esc(k.nome)}</b><span class="sub">${k.faltando.map((f) => `${esc(f.nome)}: tem ${f.saldo}, o kit leva ${f.precisa}`).join(' · ')}</span></div></div>`).join('') + '</div>' : '') +
    (pausados.length ? `<button class="b g" type="button" id="zerVerPausados">${zerVerPausados ? 'Esconder' : 'Ver'} pausados esperando mercadoria (${pausados.length})</button>` +
      (zerVerPausados ? `<div class="card zer-bloco pausados">${pausados.map((z) => zerCartao(z, 'pausados')).join('')}</div>` : '') : '');
}

$('#zerArea').addEventListener('click', async (e) => {
  if (e.target.id === 'zerVerPausados') { zerVerPausados = !zerVerPausados; zerDesenhar(); return; }
  const c = e.target.closest('[data-zer-copiar]');
  if (c) {
    const ok = await copiarTexto(c.dataset.zerCopiar);
    c.textContent = ok ? 'Copiado ✓' : 'Não copiou';
    setTimeout(() => { c.textContent = 'Copiar'; }, 1500);
    return;
  }
  const b = e.target.closest('[data-zer]');
  if (!b) return;
  b.disabled = true;
  try {
    await api('POST', `/zerados/${encodeURIComponent(b.dataset.ean)}/${b.dataset.zer}`);
    await zerados();
  } catch (err) { b.disabled = false; alertaTela(err.message); }
});

// Erro simples sem caixa de diálogo do navegador (que travaria a página).
function alertaTela(msg) {
  $('#zerArea').insertAdjacentHTML('afterbegin', `<p class="nota-aviso">${esc(msg)}</p>`);
}
