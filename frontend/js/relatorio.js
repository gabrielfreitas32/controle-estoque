// Tela Relatório (administrador): o resumo do período numa página só, pronta para imprimir ou salvar em PDF.
// Por padrão mostra a semana passada fechada (segunda a domingo), comparada com a semana anterior.
let relPeriodo = 'semana-passada';
const REL_NOMES = {
  'semana-passada': ['Relatório da semana passada', 'a semana anterior'],
  semana: ['Relatório desta semana', 'a semana passada até o mesmo ponto'],
  '7d': ['Relatório dos últimos 7 dias', 'os 7 dias anteriores'],
  '30d': ['Relatório dos últimos 30 dias', 'os 30 dias anteriores'],
  'mes-passado': ['Relatório do mês passado', 'o mês anterior'],
};

async function relatorio() {
  marcarGrupo('#relPer', relPeriodo);
  const doc = $('#relDoc');
  doc.innerHTML = '<p class="note">Montando o relatório…</p>';
  let r;
  try { r = await api('GET', '/relatorio?periodo=' + relPeriodo); } catch (e) { doc.innerHTML = `<p class="note">${esc(e.message)}</p>`; return; }
  if (tab !== 'rel') return;
  doc.innerHTML = relMontar(r);
}

const relData = (ms) => new Date(ms).toLocaleDateString('pt-BR');
const relPct = (agora, antes) => {
  if (!antes) return agora ? '<span class="rel-var">sem base de comparação</span>' : '';
  const p = Math.round(((agora - antes) / antes) * 100);
  return `<span class="rel-var ${p > 0 ? 'sobe' : p < 0 ? 'desce' : ''}">${p > 0 ? '▲' : p < 0 ? '▼' : '='} ${Math.abs(p)}% vs ${REL_NOMES[relPeriodo][1]} (${antes})</span>`;
};

function relMontar(r) {
  const v = r.vendas;
  const rep = r.reposicao;
  const c = r.conferencia;
  const [titulo] = REL_NOMES[relPeriodo];
  const fimMostrado = relPeriodo === 'semana-passada' || relPeriodo === 'mes-passado' ? v.fim - 1 : r.gerado_em;
  const maxDia = Math.max(1, ...v.por_dia.map((d) => d.unidades));
  const diaSem = (iso) => ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'][new Date(iso + 'T12:00:00Z').getUTCDay()];
  const abc = rep.resumo.abc;
  const totAbc = abc ? abc.A.valor_centavos + abc.B.valor_centavos + abc.C.valor_centavos || 1 : 1;

  return `
  <header class="rel-cab">
    <div><h2>${titulo}</h2><p>${relData(v.inicio)} a ${relData(fimMostrado)}</p></div>
    <p class="rel-gerado">Gerado em ${new Date(r.gerado_em).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}</p>
  </header>

  <section class="rel-bloco">
    <h3>Vendas</h3>
    <div class="rel-kpis">
      <div><span>Unidades vendidas</span><b>${v.unidades.toLocaleString('pt-BR')}</b>${relPct(v.unidades, v.anterior.unidades)}</div>
      <div><span>Produtos diferentes</span><b>${v.produtos_vendidos}</b></div>
      <div><span>Valor a preço de custo</span><b>${reais(v.valor_total_custo_centavos || 0)}</b>${v.produtos_sem_custo ? `<span class="rel-var">${v.produtos_sem_custo} produto(s) sem custo cadastrado</span>` : ''}</div>
      <div><span>Pedidos conferidos</span><b>${c.conferidos}</b><span class="rel-var">pela tela Conferir pedidos</span></div>
    </div>
    ${v.por_dia.length > 1 ? `<div class="rel-dias" aria-label="Unidades por dia">${v.por_dia.map((d) => `<div class="rel-dia"><span class="v">${d.unidades}</span><i style="height:${Math.max(3, Math.round((d.unidades / maxDia) * 100))}%"></i><span class="d">${diaSem(d.dia)}<br>${d.dia.slice(8)}/${d.dia.slice(5, 7)}</span></div>`).join('')}</div>
    <p class="note">Saídas por dia em que foram bipadas. As vendas do fim de semana costumam entrar na segunda.</p>` : ''}
  </section>

  <section class="rel-bloco">
    <h3>Mais vendidos</h3>
    ${v.produtos.length ? `<table class="rel-tab"><tr><th class="num">#</th><th>Produto</th><th class="num">Unidades</th><th class="num">Valor (custo)</th></tr>
      ${v.produtos.map((p, i) => `<tr><td class="num">${i + 1}</td><td>${esc(p.nome)}</td><td class="num">${p.unidades}</td><td class="num">${p.sem_custo ? '—' : reais(p.valor_custo_centavos)}</td></tr>`).join('')}</table>` : '<p class="note">Nenhuma saída no período.</p>'}
  </section>

  <section class="rel-bloco">
    <h3>Precisa comprar</h3>
    <p class="rel-resumo"><b>${rep.total_repor}</b> produto(s) zerados ou acabando em até 15 dias.${rep.resumo.valor_sugerido_centavos !== undefined ? ` Comprar para 30 dias custa cerca de <b>${reais(rep.resumo.valor_sugerido_centavos)}</b> (preço de custo).` : ''}</p>
    ${rep.repor.length ? `<table class="rel-tab"><tr><th>Produto</th><th class="m-oculta">Fornecedor</th><th class="m-oculta">Curva</th><th class="num">Saldo</th><th class="num">Dura</th><th class="num">Comprar</th></tr>
      ${rep.repor.map((i) => `<tr><td>${esc(i.nome)}</td><td class="m-oculta">${esc(i.fornecedor || '—')}</td><td class="m-oculta">${i.curva || '—'}</td><td class="num">${i.saldo}</td><td class="num">${i.saldo <= 0 ? 'acabou' : i.dias_restantes === null ? '—' : i.dias_restantes + ' d'}</td><td class="num"><b>${i.sugestao}</b></td></tr>`).join('')}</table>
      ${rep.total_repor > rep.repor.length ? `<p class="note">Mostrando ${rep.repor.length} de ${rep.total_repor}. A lista completa e o pedido por fornecedor estão na aba Reposição.</p>` : ''}` : '<p class="note">Nada precisa de compra agora.</p>'}
  </section>

  <section class="rel-bloco">
    <h3>Dinheiro parado</h3>
    <p class="rel-resumo"><b>${rep.resumo.parados}</b> produto(s) sem venda há 60 dias ou mais, somando <b>${reais(rep.resumo.valor_parado_centavos || 0)}</b> a preço de custo.</p>
    ${rep.parados.length ? `<table class="rel-tab"><tr><th>Produto</th><th class="num">Saldo</th><th class="num">Sem venda há</th><th class="num">Valor parado</th></tr>
      ${rep.parados.map((i) => `<tr><td>${esc(i.nome)}</td><td class="num">${i.saldo}</td><td class="num">${i.dias_sem_venda} dias</td><td class="num">${i.sem_custo ? '—' : reais(i.valor_estoque_centavos)}</td></tr>`).join('')}</table>` : ''}
  </section>

  <div class="rel-duas">
    <section class="rel-bloco">
      <h3>Curva ABC (últimos 90 dias)</h3>
      ${abc ? `<table class="rel-tab"><tr><th>Curva</th><th class="num">Produtos</th><th class="num">% do valor</th></tr>
        ${['A', 'B', 'C'].map((k) => `<tr><td><b>${k}</b></td><td class="num">${abc[k].produtos}</td><td class="num">${Math.round((abc[k].valor_centavos / totAbc) * 100)}%</td></tr>`).join('')}</table>
        <p class="note">A = produtos que somam 80% do valor vendido. Não deixe zerar.</p>` : '<p class="note">Sem dados.</p>'}
    </section>
    <section class="rel-bloco">
      <h3>Conferência de pedidos</h3>
      <table class="rel-tab">
        <tr><td>Conferidos no período</td><td class="num"><b>${c.conferidos}</b></td></tr>
        <tr><td>A conferir agora</td><td class="num">${c.pendentes}</td></tr>
        <tr><td>Travados (anúncio sem vínculo)</td><td class="num">${c.travados}</td></tr>
        <tr><td>Anúncios sem vínculo</td><td class="num">${c.anuncios_sem_vinculo}</td></tr>
      </table>
    </section>
  </div>`;
}

$('#relPer').onclick = (e) => { const b = e.target.closest('button[data-v]'); if (b) { relPeriodo = b.dataset.v; relatorio(); } };
$('#relImprimir').onclick = () => window.print();
