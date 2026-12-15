// Exportação do estoque em CSV (download comum do navegador).
function baixar(nome, conteudo) {
  const url = URL.createObjectURL(new Blob([conteudo], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url; a.download = nome;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

$('#bCsv').onclick = () => {
  const aspas = (v) => '"' + String(v ?? '').replace(/"/g, '""') + '"';
  const adm = ehAdmin();
  const num = (c) => (c / 100).toFixed(2).replace('.', ','); // 12,50 (abre certo no Excel brasileiro)
  const linhas = ['EAN;SKU;Nome;Fornecedor;Local;Saldo;Minimo' + (adm ? ';Custo unitario;Valor em estoque' : '')].concat(
    Object.values(S.products).map((p) => [p.ean, p.sku, p.name, p.forn, p.loc, p.qty, p.min].concat(adm ? [num(p.cost), num(p.val)] : []).map(aspas).join(';')));
  baixar('estoque-' + new Date().toISOString().slice(0, 10) + '.csv', '\ufeff' + linhas.join('\n'));
};

// Entradas do período em CSV (soma por EAN), para somar ao saldo do UpSeller sem apagar as vendas dele.
// O quadro é criado por aqui, logo abaixo do botão "Exportar estoque": não depende de mudar o index.html.
(() => {
  try {
    const bCsv = $('#bCsv');
    if (!bCsv || $('#bEntradas')) return;
    const hoje = new Date();
    const iso = hoje.getFullYear() + '-' + String(hoje.getMonth() + 1).padStart(2, '0') + '-' + String(hoje.getDate()).padStart(2, '0');
    const quadro = document.createElement('div');
    quadro.className = 'card';
    quadro.style.marginTop = '12px';
    quadro.innerHTML = '<b>Entradas para o UpSeller</b>' +
      '<div class="note">Gera um .csv só com o que chegou desde a data escolhida (soma por EAN). Não envie o saldo total ao UpSeller: ele já desconta as vendas.</div>' +
      '<label>Desde <input type="date" id="entDesde" value="' + iso + '"></label> ' +
      '<button class="b g" id="bEntradas">Exportar entradas (.csv)</button>';
    bCsv.insertAdjacentElement('afterend', quadro);

    $('#bEntradas').onclick = async () => {
      const [a, m, d] = ($('#entDesde').value || '').split('-').map(Number);
      if (!a) { alert('Escolha a data inicial.'); return; }
      const desde = new Date(a, m - 1, d, 0, 0, 0).getTime();
      let lista;
      try { lista = await api('GET', '/movimentacoes?tipo=entrada&limite=500&desde=' + desde); }
      catch (e) { alert(e.message); return; }
      const validas = (lista || []).filter((x) => !x.estornado_por && !x.estorno_de && x.quantidade > 0);
      if (!validas.length) { alert('Nenhuma entrada nesse período.'); return; }
      const porEan = new Map();
      for (const x of validas) {
        const l = porEan.get(x.ean) || { ean: x.ean, nome: x.nome, qtd: 0 };
        l.qtd += x.quantidade; porEan.set(x.ean, l);
      }
      const aspas = (v) => '"' + String(v ?? '').replace(/"/g, '""') + '"';
      const linhas = ['EAN;Nome;Quantidade entrada'].concat([...porEan.values()].map((l) => [l.ean, l.nome, l.qtd].map(aspas).join(';')));
      baixar('entradas-' + $('#entDesde').value + '.csv', '﻿' + linhas.join('\n'));
      if ((lista || []).length >= 500) alert('Atenção: o período tem 500 ou mais movimentos e pode estar incompleto. Escolha uma data mais próxima.');
    };
  } catch (e) { console.error('Entradas para o UpSeller:', e); } // nunca derruba o resto da tela
})();
