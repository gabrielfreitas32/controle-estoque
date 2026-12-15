// Tela Inventário (somente administrador): contagem bipada, guardada no servidor, e aplicação dos ajustes.
// Cada bipe soma 1 unidade. A contagem não se perde se a página fechar; o saldo só muda ao aplicar.
let contagem = [];                 // [{ ean, nome, saldo, contado }] vindo do servidor
let filaInv = Promise.resolve();   // bipes da contagem também são gravados em ordem

function ctabDesenhar() {
  const n = contagem.reduce((s, c) => s + c.contado, 0);
  $('#cTit').textContent = contagem.length ? `Contagem em andamento: ${n} un. em ${contagem.length} produto${contagem.length > 1 ? 's' : ''}` : 'Contagem em andamento';
  $('#ctab').innerHTML = '<tr><th>Produto</th><th class="num">Sistema</th><th class="num">Contado</th><th class="num">Diferença</th><th></th></tr>' +
    (contagem.map((c) => {
      const d = c.contado - c.saldo;
      return `<tr><td><span class="p">${esc(c.nome)}</span><span class="sub">${esc(c.ean)}</span></td><td class="num">${c.saldo}</td><td class="num saldo">${c.contado}</td>` +
        `<td class="num ${d < 0 ? 'neg' : d > 0 ? 'pos' : ''}">${d > 0 ? '+' : d < 0 ? '−' : ''}${Math.abs(d)}</td>` +
        `<td class="num"><button class="b g mini" type="button" data-menos="${esc(c.ean)}" title="Tirar 1 unidade da contagem">−1</button></td></tr>`;
    }).join('') || '<tr><td colspan="5" class="note">Nenhum item contado ainda.</td></tr>');
  armado = null;
  $('#cApply').textContent = 'Aplicar ajustes';
  $('#cClear').textContent = 'Limpar contagem';
}

async function ctab() {
  try { contagem = await api('GET', '/inventario/contagem'); } catch (e) { /* mantém a lista anterior */ }
  ctabDesenhar();
}

function cResultado(c, delta) {
  const f = $('#cfb');
  const d = c.contado - c.saldo;
  f.className = 'resultado ok';
  f.innerHTML = `<div class="r-txt"><p class="r-tipo">${delta < 0 ? 'Tirei 1 da contagem' : 'Contei +1'}</p><p class="r-nome">${esc(c.nome)}</p>` +
    `<p class="r-info">No sistema: ${c.saldo}${d ? ` · diferença ${d > 0 ? '+' : '−'}${Math.abs(d)}` : ' · bate com o sistema'}</p></div>` +
    `<div class="r-saldo"><span class="r-num">${c.contado}</span><span class="r-rot">contados</span></div>`;
  piscar(f);
}

async function contar(codigo, delta) {
  try {
    const c = await api('POST', '/inventario/contagem', { codigo, delta });
    beep(1);
    const i = contagem.findIndex((x) => x.ean === c.ean);
    if (c.contado === 0) { if (i >= 0) contagem.splice(i, 1); }
    else if (i >= 0) contagem[i] = c; else contagem.unshift(c);
    cResultado(c, delta);
    ctabDesenhar();
  } catch (e) {
    beep(0);
    const f = $('#cfb');
    f.className = 'resultado er';
    f.innerHTML = `<div class="r-txt"><p class="r-tipo">Não contado</p><p class="r-nome">${esc(e.message)}</p></div>`;
    piscar(f);
  }
}

$('#cscan').addEventListener('keydown', (e) => {
  if (e.key !== 'Enter') return;
  const codigo = e.target.value.trim();
  if (!codigo) return;
  e.target.value = '';
  filaInv = filaInv.then(() => contar(codigo, 1)).catch(() => {});
});

$('#ctab').onclick = (e) => {
  const b = e.target.closest('button[data-menos]');
  if (!b) return;
  filaInv = filaInv.then(() => contar(b.dataset.menos, -1)).catch(() => {});
  $('#cscan').focus();
};

// Aplicar e limpar pedem um segundo toque para confirmar (a contagem pode ter dado trabalho).
let armado = null;
$('#cApply').onclick = async () => {
  if (!contagem.length) return;
  const ajustes = contagem.filter((c) => c.contado !== c.saldo).length;
  if (armado !== 'aplicar') { armado = 'aplicar'; $('#cApply').textContent = `Confirmar: ${ajustes} ajuste${ajustes === 1 ? '' : 's'}`; return; }
  try {
    await filaInv;
    const r = await api('POST', '/inventario/contagem/aplicar');
    await carregar();
    await ctab();
    const f = $('#cfb');
    f.className = 'resultado ok';
    f.innerHTML = `<div class="r-txt"><p class="r-tipo">Inventário aplicado</p><p class="r-nome">${r.ajustes} ajuste${r.ajustes === 1 ? '' : 's'} em ${r.contados} produto${r.contados === 1 ? '' : 's'} contado${r.contados === 1 ? '' : 's'}</p><p class="r-info">Os ajustes estão no Histórico como "Inventário".</p></div>`;
  } catch (e) {
    armado = null; $('#cApply').textContent = 'Aplicar ajustes';
    const f = $('#cfb'); f.className = 'resultado er';
    f.innerHTML = `<div class="r-txt"><p class="r-tipo">Não foi aplicado</p><p class="r-nome">${esc(e.message)}</p></div>`;
  }
};

$('#cClear').onclick = async () => {
  if (!contagem.length) return;
  if (armado !== 'limpar') { armado = 'limpar'; $('#cClear').textContent = 'Confirmar: apagar a contagem'; return; }
  try { await api('DELETE', '/inventario/contagem'); } catch (e) { /* recarrega abaixo */ }
  await ctab();
};
