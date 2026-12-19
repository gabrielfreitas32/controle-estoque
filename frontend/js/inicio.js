// Tela Início: o resumo do dia logo depois do login, com atalho para a tela certa.
// Administrador: pedidos, prazos, o que está acabando, zerados, notas a caminho e saídas do dia.
// Operador: os pedidos para enviar e os botões de Conferir e Bipar.
function saudacao() { const h = new Date().getHours(); return h < 12 ? 'Bom dia' : h < 18 ? 'Boa tarde' : 'Boa noite'; }

async function inicio() {
  const adm = ehAdmin();
  $('#inSauda').textContent = `${saudacao()}, ${usuario.nome}`;
  const dt = new Date().toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' });
  $('#inData').textContent = dt.charAt(0).toUpperCase() + dt.slice(1);
  const [ped, zer, notasR, hoje] = await Promise.all([
    api('GET', '/pedidos').catch(() => null),
    api('GET', '/zerados').catch(() => null),
    adm ? api('GET', '/notas').catch(() => null) : null,
    api('GET', '/ranking?periodo=hoje').catch(() => null),
  ]);
  if (tab !== 'inicio') return;

  const d = confDias();
  const pend = (ped || []).filter((p) => p.status === 'pendente');
  const ini = new Date(); ini.setHours(0, 0, 0, 0);
  const conferidosHoje = (ped || []).filter((p) => p.status === 'conferido' && p.conferido_em >= ini.getTime()).length;
  const vencemHoje = pend.filter((p) => confFaixaPrazo(p, d) === 'hoje').length;
  const atrasados = pend.filter((p) => confFaixaPrazo(p, d) === 'atrasado').length;
  const travados = pend.filter((p) => p.sem_vinculo > 0).length;
  const acabando = zer ? zer.acabando || [] : [];
  const paraPausar = zer ? zer.zerados.filter((z) => !z.pausado_em) : [];
  const reativar = zer ? zer.voltaram.length : 0;
  const aCaminho = notasR ? notasR.a_caminho.length : 0;
  const nada = (v) => (v === null || v === undefined ? '—' : v);

  // cartão: [valor, rótulo, detalhe, tela, tom, filtro de prazo da conferência]
  const card = (v, rot, det, t, tom = '', prazo = '', filtro = '') => `<button type="button" class="in-card ${tom}" data-ir="${t}"${prazo ? ` data-prazo="${prazo}"` : ''}${filtro ? ` data-filtro="${filtro}"` : ''}>` +
    `<span class="in-rot">${rot}</span><b class="in-num">${v}</b><span class="in-det">${det}</span></button>`;
  const cards = [
    card(ped ? pend.length : '—', 'Pedidos a conferir', ped ? (pend.length ? `${pend.reduce((s, p) => s + (p.unidades || 0), 0)} unidades nos pacotes` : 'Nenhum pedido importado') : 'Sem conexão', 'conf', pend.length ? 'pri' : ''),
    card(ped ? vencemHoje : '—', 'Vencem hoje', atrasados ? `<b class="in-err">${atrasados} atrasado${atrasados > 1 ? 's' : ''}</b>` : 'Nenhum atrasado', 'conf', atrasados ? 'err' : vencemHoje ? 'warn' : '', atrasados ? 'atrasado' : 'hoje'),
    card(ped ? conferidosHoje : '—', 'Conferidos hoje', 'Baixa feita no estoque', 'conf', conferidosHoje ? 'ok' : '', '', 'conferido'),
  ];
  if (adm) cards.push(card(ped ? travados : '—', 'Pedidos travados', travados ? 'Anúncio sem vínculo' : 'Tudo vinculado', 'conf', travados ? 'err' : ''));
  cards.push(
    card(zer ? acabando.length : '—', 'Mais vendidos acabando', acabando.length ? `${acabando.filter((a) => a.nivel === 'urgente').length} com ${zer.limites.urgente} ou menos` : 'Curva A em dia', 'zer', acabando.some((a) => a.nivel === 'urgente') ? 'err' : acabando.length ? 'warn' : ''),
    card(zer ? paraPausar.length : '—', 'Zerados para pausar', reativar ? `${reativar} para reativar` : 'Nos anúncios das lojas', 'zer', paraPausar.length ? 'err' : ''),
  );
  if (adm) cards.push(card(notasR ? aCaminho : '—', 'Notas a caminho', aCaminho ? 'Mercadoria ainda não chegou' : 'Nada pendente', 'nota', ''));
  cards.push(card(hoje ? nada(hoje.unidades) : '—', 'Saídas hoje', hoje ? `${hoje.produtos_vendidos} produto${hoje.produtos_vendidos === 1 ? '' : 's'} diferentes` : '', 'ranking', ''));
  $('#inCards').innerHTML = cards.join('');

  // O que precisa de atenção agora (os primeiros de cada lista).
  const linhas = [
    ...acabando.slice(0, 4).map((a) => `<li data-ir="zer"><span class="zer-resta ${a.nivel}">${a.saldo}</span><span><b>${esc(a.nome)}</b><span class="sub">Mais vendido · ${a.dias_restantes !== null ? (a.dias_restantes <= 0 ? 'acaba hoje' : 'dura ~' + a.dias_restantes + ' dia' + (a.dias_restantes > 1 ? 's' : '')) : 'restam ' + a.saldo}${a.a_caminho ? ` · ${a.a_caminho} a caminho` : ''}</span></span></li>`),
    ...paraPausar.slice(0, 4).map((z) => `<li data-ir="zer"><span class="zer-resta urgente">0</span><span><b>${esc(z.nome)}</b><span class="sub">Zerado · pausar os anúncios</span></span></li>`),
  ];
  $('#inAtencao').innerHTML = linhas.length
    ? `<h3>Precisa de atenção</h3><ul class="av-lista">${linhas.join('')}</ul>` + (acabando.length + paraPausar.length > linhas.length ? '<button class="b g mini" type="button" data-ir="zer">Ver tudo em Zerados</button>' : '')
    : '<h3>Precisa de atenção</h3><p class="zer-vazio">Nada urgente no estoque. Bom trabalho!</p>';
  $('#inAtencao').hidden = false;
}

$('#t-inicio').addEventListener('click', (e) => {
  const b = e.target.closest('[data-ir]');
  if (!b) return;
  if (b.dataset.ir === 'conf') { confFiltro = b.dataset.filtro || 'pendente'; confPrazo = b.dataset.prazo || ''; }
  go(b.dataset.ir);
});
