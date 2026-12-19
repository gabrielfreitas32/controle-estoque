// Login, navegação entre abas e inicialização. Deve ser o último script carregado.
const ABAS = ['inicio', 'bipar', 'conf', 'estoque', 'ranking', 'zer', 'repo', 'rel', 'nota', 'cadastro', 'hist', 'inv', 'usuarios'];
const TITULOS = { inicio: 'Início', bipar: 'Bipar', estoque: 'Estoque', ranking: 'Ranking de vendas', repo: 'Reposição', rel: 'Relatório', nota: 'Notas de compra', zer: 'Produtos zerados', conf: 'Conferir pedidos', cadastro: 'Cadastro', hist: 'Histórico', inv: 'Inventário', usuarios: 'Usuários' };

async function go(t) {
  if (!ehAdmin() && ['repo', 'rel', 'nota', 'cadastro', 'inv', 'usuarios'].includes(t)) t = 'bipar';
  tab = t;
  ABAS.forEach((x) => { $('#t-' + x).hidden = x !== t; });
  document.querySelectorAll('#nav [data-t], #dMais [data-t]').forEach((b) => {
    b.classList.toggle('on', b.dataset.t === t);
    if (b.dataset.t === t) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
  });
  // No celular, Cadastro/Inventário/Usuários ficam no "Mais": ele aparece marcado quando uma delas está aberta.
  $('#bMais').classList.toggle('on', ['ranking', 'conf', 'zer', 'repo', 'rel', 'nota', 'cadastro', 'inv', 'usuarios'].includes(t));
  $('#tituloTela').textContent = TITULOS[t];
  document.title = TITULOS[t] + ' · VM Fragrâncias';
  try { if (t !== 'bipar' && t !== 'inicio' && t !== 'hist' && t !== 'ranking' && t !== 'repo' && t !== 'rel' && t !== 'zer') await carregar(); } catch (e) { /* api() já trata sessão expirada */ }
  if (tab !== t) return; // o usuário trocou de aba enquanto carregava
  if (t === 'bipar') { recent(); $('#scan').focus(); marcarLeitor(); }
  if (t === 'inicio') inicio();
  if (t === 'estoque') stock();
  if (t === 'cadastro') { kitRows(); kitList(); listaFornecedores(); }
  if (t === 'hist') hist();
  if (t === 'ranking') ranking();
  if (t === 'repo') reposicao();
  if (t === 'conf') conferir();
  if (t === 'rel') relatorio();
  if (t === 'nota') notas();
  if (t === 'zer') zerados(); else zerAtualizarSelo();
  if (t === 'inv') { ctab(); $('#cscan').focus(); }
  if (t === 'usuarios') usuariosTela();
}
$('#nav').onclick = (e) => { const b = e.target.closest('[data-t]'); if (b) go(b.dataset.t); };

/* "Mais" (celular): folha que sobe de baixo com as telas de administração, senha e sair */
$('#bMais').onclick = () => {
  $('#maisNome').textContent = usuario ? usuario.nome : '';
  $('#maisPerfil').textContent = $('#quemPerfil').textContent;
  $('#maisAvatar').textContent = $('#avatar').textContent;
  $('#dMais').showModal();
};
$('#dMais').addEventListener('click', (e) => {
  const d = $('#dMais');
  if (e.target === d) return d.close(); // toque fora da folha fecha
  const b = e.target.closest('button');
  if (!b) return;
  d.close();
  if (b.dataset.t) go(b.dataset.t);
  else if (b.dataset.acao === 'senha') $('#bSenha').click();
  else if (b.dataset.acao === 'sair') sair();
});
$('#dMais').addEventListener('close', () => { if (tab === 'bipar') $('#scan').focus(); else if (document.activeElement === $('#bMais')) $('#bMais').blur(); });

/* Busca rápida (Ctrl K ou o botão do menu): abre o Estoque com o campo de busca pronto */
function buscaRapida() { go('estoque').then(() => { $('#q').focus(); $('#q').select(); }); }
$('#bBusca').onclick = buscaRapida;
document.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k' && !$('#app').hidden) { e.preventDefault(); buscaRapida(); }
});

/* Online / sem internet, no topo de todas as telas */
function marcarRede() {
  const on = navigator.onLine;
  $('#rede').className = 'rede ' + (on ? 'on' : 'off');
  $('#rede').textContent = on ? 'Online' : 'Sem internet';
}
window.addEventListener('online', marcarRede);
window.addEventListener('offline', marcarRede);
marcarRede();

/* Celular: com o teclado aberto, a barra de abas some para não ficar flutuando sobre o campo */
if (window.visualViewport) {
  const vv = window.visualViewport;
  const ajustar = () => document.body.classList.toggle('teclado', window.innerHeight - vv.height > 150);
  vv.addEventListener('resize', ajustar);
}

function mostrarLogin() {
  $('#app').hidden = true;
  $('#login').hidden = false;
  $('#lUser').focus();
}

function sair() {
  guardarToken(null);
  usuario = null;
  try { localStorage.removeItem('estoque_usuario'); } catch (x) { /* ignora */ }
  S = { products: {}, kits: {} };
  mostrarLogin();
}
$('#sair').onclick = sair;

async function entrar() {
  $('#login').hidden = true;
  $('#app').hidden = false;
  $('#quemNome').textContent = usuario.nome;
  $('#quemPerfil').textContent = usuario.perfil === 'admin' ? 'Administrador' : 'Operador';
  $('#avatar').textContent = usuario.nome.charAt(0).toUpperCase();
  document.querySelectorAll('[data-admin]').forEach((el) => { el.hidden = !ehAdmin(); });
  setMode('saida');
  // Carrega produtos e kits já na entrada: a bipagem usa os nomes (inclusive sem internet).
  try { await carregar(); } catch (e) { /* a aba Estoque tenta de novo */ }
  await go('inicio');
  mostrarFila();
  enviarFila();
  avisoDoDia(); // administrador: no primeiro acesso do dia, o que está acabando
}

$('#lForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    const r = await api('POST', '/auth/login', { nome: $('#lUser').value.trim(), senha: $('#lSenha').value });
    guardarToken(r.token);
    usuario = r.usuario;
    try { localStorage.setItem('estoque_usuario', JSON.stringify(usuario)); } catch (x) { /* ignora */ }
    $('#lSenha').value = '';
    $('#lFb').hidden = true;
    entrar();
  } catch (err) { fb($('#lFb'), esc(err.message), 0, 1); }
});

// Clicar fora de um campo na aba Bipar devolve o foco ao leitor.
document.addEventListener('click', (e) => {
  if (tab === 'bipar' && !$('#app').hidden && !['INPUT', 'BUTTON', 'SELECT', 'TEXTAREA'].includes(e.target.tagName)) $('#scan').focus();
});

// Leitor = teclado que digita muito rápido. Se o foco não estiver num campo de texto, o primeiro
// caractere bipado leva o foco ao campo certo (sem perder o código inteiro).
document.addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.altKey || e.metaKey || e.key.length !== 1 || $('#app').hidden) return;
  const alvo = tab === 'bipar' ? $('#scan') : tab === 'inv' ? $('#cscan') : null;
  if (alvo && !CAMPOS_TEXTO.includes(document.activeElement.tagName)) alvo.focus();
}, true);

// Ao abrir: se houver login válido guardado, entra direto.
(async () => {
  if (!token) return mostrarLogin();
  try {
    usuario = await api('GET', '/auth/eu');
    try { localStorage.setItem('estoque_usuario', JSON.stringify(usuario)); } catch (x) { /* ignora */ }
    entrar();
  } catch (e) {
    // Sem internet ao abrir: entra com o último usuário deste aparelho para continuar bipando (fica na fila).
    let salvo = null;
    try { salvo = JSON.parse(localStorage.getItem('estoque_usuario') || 'null'); } catch (x) { /* ignora */ }
    if (salvo && (e.codigo === 'SEM_CONEXAO' || e.codigo === 'TIMEOUT')) { usuario = salvo; entrar(); } else mostrarLogin();
  }
})();
