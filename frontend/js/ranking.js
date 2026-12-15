// Tela Ranking: o que mais saiu hoje, nos últimos 7 e 30 dias, na semana e no mês, comparado com o período anterior.
let rankPeriodo = 'hoje';

const R_COMPARA = { hoje: 'ontem, até esta hora', '7d': 'os 7 dias anteriores', '30d': 'os 30 dias anteriores', semana: 'semana passada, até agora', mes: 'mês passado, até agora' };
const dd = (ms) => new Date(ms).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
const chaveDia = (d) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');

function variacao(atual, anterior) {
  if (!anterior && !atual) return '<span class="var">sem vendas nos dois períodos</span>';
  if (!anterior) return '<span class="var up">novo: antes não havia vendas</span>';
  const p = Math.round(((atual - anterior) / anterior) * 100);
  if (p === 0) return `<span class="var">igual ao anterior (${anterior})</span>`;
  return `<span class="var ${p > 0 ? 'up' : 'down'}">${p > 0 ? '▲' : '▼'} ${Math.abs(p)}% (antes ${anterior})</span>`;
}

function tituloPeriodo(r) {
  const ini = new Date(r.inicio);
  if (r.periodo === 'hoje') return 'Hoje, ' + ini.toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: '2-digit' });
  if (r.periodo === '7d' || r.periodo === '30d') return `Últimos ${r.periodo === '7d' ? 7 : 30} dias: ${dd(r.inicio)} até hoje, ${dd(r.fim - 1)}`;
  if (r.periodo === 'semana') return 'Semana de ' + dd(r.inicio) + ' (segunda) até hoje, ' + dd(r.fim - 1);
  return ini.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' }).replace(/^./, (c) => c.toUpperCase()) + ', até hoje';
}

async function ranking() {
  document.querySelectorAll('#rPer button').forEach((b) => b.classList.toggle('on', b.dataset.p === rankPeriodo));
  let r;
  try { r = await api('GET', '/ranking?periodo=' + rankPeriodo); } catch (e) { return; }
  if (tab !== 'ranking') return;
  $('#rTit').textContent = tituloPeriodo(r) + '  ·  comparado com ' + R_COMPARA[r.periodo];
  const topo = r.produtos[0];
  const adm0 = ehAdmin();
  const valor = adm0 ? (r.valor_total_custo_centavos ?? r.produtos.reduce((s, p) => s + p.valor_custo_centavos, 0)) : 0;
  const semCusto = adm0 ? (r.produtos_sem_custo ?? r.produtos.filter((p) => p.sem_custo).length) : 0;
  // Dois números no topo, sem cartões: unidades e valor. O mais vendido já é a linha 1 da tabela.
  $('#rCards').innerHTML =
    `<div class="kpi"><div class="k">Unidades vendidas</div><div class="n">${r.unidades}</div>${variacao(r.unidades, r.anterior.unidades)} <span class="var">· ${r.produtos_vendidos} produto(s) diferentes</span></div>` +
    (adm0 ? `<div class="kpi"><div class="k">Valor das saídas a preço de custo</div><div class="n">${reais(valor)}</div><span class="var">${semCusto ? semCusto + ' produto(s) sem custo cadastrado: o valor está incompleto' : 'quantidade × preço de custo de cada produto'}</span></div>` : '');
  void topo;

  // Gráfico por dia (semana e mês): todos os dias do período, inclusive os sem venda
  const box = $('#rDiaBox');
  box.hidden = r.periodo === 'hoje';
  if (r.periodo !== 'hoje') {
    const mapa = Object.fromEntries(r.por_dia.map((d) => [d.dia, d]));
    const dias = [];
    for (let d = new Date(r.inicio); d.getTime() < r.fim; d.setDate(d.getDate() + 1)) dias.push(new Date(d));
    const max = Math.max(1, ...dias.map((d) => (mapa[chaveDia(d)] || {}).unidades || 0));
    $('#rDias').classList.toggle('muitos', dias.length > 14);
    $('#rDias').innerHTML = dias.map((d) => {
      const x = mapa[chaveDia(d)] || { unidades: 0 };
      const alt = Math.round((x.unidades / max) * 100);
      return `<div class="dia" title="${dd(d.getTime())}: ${x.unidades} un."><span class="v">${x.unidades || ''}</span><i style="height:${alt}%"></i><span class="d">${String(d.getDate()).padStart(2, '0')}</span></div>`;
    }).join('');
  }

  const adm = ehAdmin();
  const max = Math.max(1, ...r.produtos.map((p) => p.unidades));
  $('#rTab').innerHTML = '<tr><th>#</th><th>Produto</th><th class="barra"></th><th class="num">Unidades</th>' + (adm ? '<th class="num">Valor (custo)</th>' : '') + '</tr>' +
    (r.produtos.map((p, i) => `<tr><td class="pos p${i + 1}">${i + 1}</td><td><span class="p">${esc(p.nome)}</span><span class="sub">${esc(p.ean)}</span><i class="barra-cel" style="width:${Math.round((p.unidades / max) * 100)}%"></i></td><td class="barra"><i style="width:${Math.round((p.unidades / max) * 100)}%"></i></td><td class="num saldo">${p.unidades}</td>${adm ? '<td class="num">' + (p.sem_custo ? '<span class="semcusto">sem custo</span>' : reais(p.valor_custo_centavos)) + '</td>' : ''}</tr>`).join('')
      || `<tr><td colspan="${adm ? 5 : 4}" class="note">Nenhuma saída neste período ainda.</td></tr>`);
  if (r.produtos_vendidos > r.produtos.length) $('#rTab').insertAdjacentHTML('beforeend', `<tr><td colspan="${adm ? 5 : 4}" class="note">Mostrando os ${r.produtos.length} mais vendidos de ${r.produtos_vendidos} produtos. Os totais acima contam todos.</td></tr>`);
}

$('#rPer').onclick = (e) => {
  const b = e.target.closest('button[data-p]');
  const p = b && b.dataset.p;
  if (!p) return;
  rankPeriodo = p;
  ranking();
};
