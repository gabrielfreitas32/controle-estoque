import test from 'node:test';
import assert from 'node:assert/strict';
import { d1Simulado } from './d1-simulado.js';
import { criarEstoque, garantirEsquema } from '../src/estoque.js';
import { criarPedidos } from '../src/pedidos.js';

async function cenario() {
  const db = d1Simulado();
  await garantirEsquema(db);
  const e = criarEstoque(db);
  const ped = criarPedidos(db);
  const prod = (ean, nome, saldo, sku) => e.criarProduto({ ean, nome, saldo, sku }, 'ana');
  await prod('7891', 'Colônia Granado Lavanda & Cedro 230ml', 10, 'PGLC');
  await prod('7892', 'Aromatizador Bambu', 5);
  await prod('7893', 'Aromatizador Lavanda Francesa', 5);
  await prod('7894', 'Deo Colônia Phebo Nectarina 200ml', 8);
  await prod('7895', 'Sabonete Phebo Nectarina', 20);
  await prod('7896', 'Odorizador Sweet Vanilla 500ml', 6);
  await e.criarKit({ codigo: 'KTPNA3P', nome: 'Kit Phebo Nectarina', itens: [{ ean: '7894', quantidade: 1 }, { ean: '7895', quantidade: 2 }] });
  const pedidos = [
    { id: 'P1', rastreio: 'BR111', plataforma: 'Shopee', loja: 'vm decantes', itens: [{ sku: 'PGLC', anuncio: 'Colônia Granado L&C', variacao: '', quantidade: 1 }] },
    { id: 'P2', rastreio: 'BR222', plataforma: 'Shopee', loja: 'GV WEAR', itens: [
      { sku: 'PGLC', anuncio: 'Perfume Granado 230ml', variacao: 'Lavanda & Cedro', quantidade: '1.0' },
      { sku: 'KTPNA3P', anuncio: 'Kit Phebo Nectarina', variacao: '', quantidade: 1 },
      { sku: 'APOTECARIO5', anuncio: 'Perfume Apotecário Amostra', variacao: '5ml', quantidade: 2 }] },
    { id: 'P3', rastreio: '3320125679764', plataforma: 'TikTok Shop', loja: 'Fragrâncias VM', itens: [
      { sku: 'KAALA', anuncio: 'Kit Aromatizador', variacao: 'Bambu', quantidade: 1 },
      { sku: 'KAALA', anuncio: 'Kit Aromatizador', variacao: 'Lavanda Francesa', quantidade: 1 }] },
    { id: 'P4', rastreio: 'BR444', plataforma: 'Shopee', loja: 'GV WEAR', itens: [{ sku: '169731451915', anuncio: 'Kit 2 Odorizador', variacao: 'Sweet Vanilla', quantidade: 1 }] },
  ];
  return { db, e, ped, pedidos };
}

test('importa pedidos e aponta SKUs sem vínculo', async () => {
  const { ped, pedidos } = await cenario();
  const r = await ped.importar(pedidos, 'ana');
  assert.deepEqual([r.novos, r.atualizados, r.ja_conferidos], [4, 0, 0]);
  const sv = await ped.semVinculo();
  assert.deepEqual(sv.map((s) => s.sku + '/' + s.variacao).sort(), ['169731451915/Sweet Vanilla', 'APOTECARIO5/5ml', 'KAALA/Bambu', 'KAALA/Lavanda Francesa']);
  const lista = await ped.listar();
  assert.equal(lista.find((p) => p.id === 'P1').sem_vinculo, 0, 'SKU interno do produto já resolve sozinho');
  assert.equal(lista.find((p) => p.id === 'P2').sem_vinculo, 1);
});

test('abre pelo rastreio, soma produtos e abre o kit', async () => {
  const { ped, pedidos } = await cenario();
  await ped.importar(pedidos, 'ana');
  await ped.vincular({ sku: 'APOTECARIO5', tipo: 'ignorar' }, 'ana');
  const r = await ped.abrir('br222');
  assert.equal(r.pedido.id, 'P2');
  const q = Object.fromEntries(r.itens.map((i) => [i.ean, i.quantidade]));
  assert.deepEqual(q, { 7891: 1, 7894: 1, 7895: 2 });
  assert.equal(r.ignorados.length, 1);
  assert.equal(r.sem_vinculo.length, 0);
  await assert.rejects(ped.abrir('NAOEXISTE'), (x) => x.codigo === 'PEDIDO_NAO_ENCONTRADO');
});

test('vínculo por variação e anúncio com 2 unidades', async () => {
  const { ped, pedidos } = await cenario();
  await ped.importar(pedidos, 'ana');
  await ped.vincular({ sku: 'KAALA', variacao: 'Bambu', so_variacao: true, tipo: 'produto', alvo: '7892' }, 'ana');
  await ped.vincular({ sku: 'KAALA', variacao: 'Lavanda Francesa', so_variacao: true, tipo: 'produto', alvo: '7893' }, 'ana');
  await ped.vincular({ sku: '169731451915', tipo: 'produto', alvo: '7896', quantidade: 2 }, 'ana');
  const p3 = await ped.abrir('3320125679764');
  assert.deepEqual(Object.fromEntries(p3.itens.map((i) => [i.ean, i.quantidade])), { 7892: 1, 7893: 1 });
  const p4 = await ped.abrir('P4');
  assert.deepEqual(p4.itens.map((i) => [i.ean, i.quantidade]), [['7896', 2]]);
  await assert.rejects(ped.vincular({ sku: 'X', tipo: 'produto', alvo: '000' }, 'ana'), (x) => x.codigo === 'NAO_CADASTRADO');
  await assert.rejects(ped.vincular({ sku: 'X', tipo: 'kit', alvo: 'NAOHA' }, 'ana'), (x) => x.codigo === 'KIT_NAO_ENCONTRADO');
});

test('concluir exige bipes exatos, dá baixa uma vez só e marca conferido', async () => {
  const { e, ped, pedidos } = await cenario();
  await ped.importar(pedidos, 'ana');
  await ped.vincular({ sku: 'APOTECARIO5', tipo: 'ignorar' }, 'ana');
  await assert.rejects(ped.concluir('P2', { 7891: 1, 7894: 1, 7895: 1 }, 'bia'), (x) => x.codigo === 'CONFERENCIA_DIFERENTE');
  await assert.rejects(ped.concluir('P2', { 7891: 1, 7894: 1, 7895: 2, 7896: 1 }, 'bia'), (x) => x.codigo === 'CONFERENCIA_DIFERENTE');
  const r = await ped.concluir('P2', { 7891: 1, 7894: 1, 7895: 2 }, 'bia');
  assert.equal(r.baixas.length, 3);
  const ps = Object.fromEntries((await e.listarProdutos()).map((p) => [p.ean, p.saldo]));
  assert.deepEqual([ps['7891'], ps['7894'], ps['7895']], [9, 7, 18]);
  await assert.rejects(ped.concluir('P2', { 7891: 1, 7894: 1, 7895: 2 }, 'bia'), (x) => x.codigo === 'JA_CONFERIDO');
  const rep = await e.reposicao({}, true);
  assert.equal(rep.itens.find((i) => i.ean === '7895').vendidos_periodo, 2, 'a baixa da conferência conta como venda');
  // reimportar o mesmo pedido não volta para pendente
  const r2 = await ped.importar(pedidos, 'ana');
  assert.equal(r2.ja_conferidos, 1);
  assert.equal((await ped.abrir('P2')).pedido.status, 'conferido');
});

test('concluir com SKU sem vínculo é recusado; sem saldo não grava nada', async () => {
  const { e, ped, pedidos } = await cenario();
  await ped.importar(pedidos, 'ana');
  await assert.rejects(ped.concluir('P3', {}, 'bia'), (x) => x.codigo === 'SEM_VINCULO');
  await ped.vincular({ sku: '169731451915', tipo: 'produto', alvo: '7896', quantidade: 10 }, 'ana'); // pede 10, saldo 6
  await assert.rejects(ped.concluir('P4', { 7896: 10 }, 'bia'), (x) => x.codigo === 'SEM_SALDO');
  assert.equal((await e.listarProdutos()).find((p) => p.ean === '7896').saldo, 6);
  assert.equal((await ped.abrir('P4')).pedido.status, 'pendente');
});

test('importação valida o arquivo', async () => {
  const { ped } = await cenario();
  await assert.rejects(ped.importar([], 'ana'), (x) => x.codigo === 'DADO_INVALIDO');
  await assert.rejects(ped.importar([{ id: 'X', itens: [] }], 'ana'), /sem produtos/);
  await assert.rejects(ped.importar([{ id: 'X', itens: [{ sku: 'A', quantidade: 0 }] }], 'ana'), /Quantidade inválida/);
});

test('abre o pedido pelo conteúdo do QR Code da etiqueta (link, vários campos, pontuação trocada)', async () => {
  const { ped } = await cenario();
  await ped.importar([
    { id: '261214STVFSS21', rastreio: 'BR2633556659822', plataforma: 'Shopee', loja: 'x', itens: [{ sku: 'PGLC', quantidade: 1 }] },
    { id: '587787958520874440', rastreio: '3320125679764', plataforma: 'TikTok Shop', loja: 'y', itens: [{ sku: 'PGLC', quantidade: 1 }] },
  ], 'ana');
  const casos = {
    'https://spx.com.br/track?tn=BR2633556659822&src=label': '261214STVFSS21',
    '{"tracking_no":"br2633556659822","order_sn":"261214STVFSS21"}': '261214STVFSS21',
    'BR2633556659822|SP|BR|0001': '261214STVFSS21',
    'Ç"tracking_no"Ç"BR2633556659822"': '261214STVFSS21', // leitor em teclado americano troca a pontuação
    '3320125679764;iMile;BR': '587787958520874440',
    'pedido 587787958520874440': '587787958520874440',
  };
  for (const [qr, id] of Object.entries(casos)) assert.equal((await ped.abrir(qr)).pedido.id, id, qr);
  await assert.rejects(ped.abrir('https://exemplo.com/nada-a-ver-1234567890'), (x) => x.codigo === 'PEDIDO_NAO_ENCONTRADO');
});

test('padrão de SKU de kit: hífen ou +, SKU ou EAN, quantidade na frente (PCHH-BSCHH, 2BSCK, EAN+2xEAN)', async () => {
  const { e, ped } = await cenario();
  await e.criarProduto({ ean: '8001', nome: 'Perfume Ciclo Hello Hello 100ml', sku: 'PCHH', saldo: 10 }, 'ana');
  await e.criarProduto({ ean: '8002', nome: 'Body Splash Ciclo Hello Hello', sku: 'BSCHH', saldo: 10 }, 'ana');
  await e.criarProduto({ ean: '8003', nome: 'Body Splash Ciclo Kiss', sku: 'BSCK', saldo: 10 }, 'ana');
  await e.criarProduto({ ean: '8004', nome: 'Kit próprio já cadastrado', sku: '2X-ESPECIAL', saldo: 1 }, 'ana');
  await ped.importar([
    { id: 'K1', rastreio: 'BRK0000000001', itens: [{ sku: 'PCHH-BSCHH', anuncio: 'Kit Hello Hello', quantidade: 1 }] },
    { id: 'K2', rastreio: 'BRK0000000002', itens: [{ sku: '2BSCK', anuncio: 'Kit 2 Kiss', quantidade: 2 }] },
    { id: 'K3', rastreio: 'BRK0000000003', itens: [{ sku: 'PCHH-2BSCK-KTPNA3P', anuncio: 'Combo', quantidade: 1 }] },
    { id: 'K4', rastreio: 'BRK0000000004', itens: [{ sku: 'PCHH-NAOEXISTE', anuncio: 'Combo incompleto', quantidade: 1 }] },
    { id: 'K5', rastreio: 'BRK0000000005', itens: [{ sku: '2X-ESPECIAL', anuncio: 'Kit com SKU próprio', quantidade: 1 }] },
    { id: 'K6', rastreio: 'BRK0000000006', itens: [{ sku: '169731451915', anuncio: 'SKU numérico', quantidade: 1 }] },
  ], 'ana');
  const q = async (id) => Object.fromEntries((await ped.abrir(id)).itens.map((i) => [i.ean, i.quantidade]));
  assert.deepEqual(await q('K1'), { 8001: 1, 8002: 1 });
  assert.deepEqual(await q('K2'), { 8003: 4 }, '2 anúncios de 2BSCK = 4 unidades');
  assert.deepEqual(await q('K3'), { 8001: 1, 8003: 2, 7894: 1, 7895: 2 }, 'mistura produto, quantidade e kit cadastrado');
  assert.equal((await ped.abrir('K4')).sem_vinculo.length, 1, 'parte desconhecida: pede vínculo');
  assert.deepEqual(await q('K5'), { 8004: 1 }, 'SKU próprio inteiro vem antes do padrão');
  assert.equal((await ped.abrir('K6')).sem_vinculo.length, 1, 'SKU numérico não é confundido com quantidade');
  // uma parte com vínculo manual também vale dentro do padrão
  await ped.vincular({ sku: 'NAOEXISTE', tipo: 'produto', alvo: '7892' }, 'ana');
  assert.deepEqual(await q('K4'), { 8001: 1, 7892: 1 });
  // EAN no lugar do SKU, "+" como separador e "2x" na frente
  await ped.importar([
    { id: 'K7', rastreio: 'BRK0000000007', itens: [{ sku: '8001+8002', anuncio: 'Kit por EAN', quantidade: 1 }] },
    { id: 'K8', rastreio: 'BRK0000000008', itens: [{ sku: '2x8003', anuncio: 'Kit 2 iguais por EAN', quantidade: 1 }] },
    { id: 'K9', rastreio: 'BRK0000000009', itens: [{ sku: '8001 + 2x8003', anuncio: 'Kit misto', quantidade: 2 }] },
    { id: 'K10', rastreio: 'BRK0000000010', itens: [{ sku: '2XBSCK-PCHH', anuncio: 'Kit 2x com SKU', quantidade: 1 }] },
  ], 'ana');
  assert.deepEqual(await q('K7'), { 8001: 1, 8002: 1 });
  assert.deepEqual(await q('K8'), { 8003: 2 });
  assert.deepEqual(await q('K9'), { 8001: 2, 8003: 4 });
  assert.deepEqual(await q('K10'), { 8003: 2, 8001: 1 });
  const r = await ped.concluir('K3', { 8001: 1, 8003: 2, 7894: 1, 7895: 2 }, 'bia');
  assert.equal(r.baixas.length, 4);
});

test('remover pedidos pendentes: não mexe no estoque, no histórico, nos conferidos nem nos vínculos', async () => {
  const { e, ped, pedidos } = await cenario();
  await ped.importar(pedidos, 'ana');
  await ped.vincular({ sku: 'APOTECARIO5', tipo: 'ignorar' }, 'ana');
  await ped.concluir('P2', { 7891: 1, 7894: 1, 7895: 2 }, 'bia');
  const saldos = JSON.stringify((await e.listarProdutos()).map((p) => [p.ean, p.saldo]));
  const movs = (await e.listarMovimentacoes({ limite: 500 })).length;
  const r = await ped.removerPendentes();
  assert.equal(r.removidos, 3);
  assert.equal(JSON.stringify((await e.listarProdutos()).map((p) => [p.ean, p.saldo])), saldos, 'saldos iguais');
  assert.equal((await e.listarMovimentacoes({ limite: 500 })).length, movs, 'histórico igual');
  assert.deepEqual((await ped.listar()).map((p) => p.id), ['P2'], 'o conferido continua');
  assert.equal((await ped.listarVinculos()).length, 1, 'vínculo continua');
  await assert.rejects(ped.abrir('BR111'), (x) => x.codigo === 'PEDIDO_NAO_ENCONTRADO');
});

test('custo das linhas vendidas: produto, kit, padrão de kit, não controlado e sem vínculo', async () => {
  const { db, ped } = await cenario();
  for (const [ean, c] of [['7891', 4000], ['7894', 3000], ['7895', 500]]) await db.prepare('UPDATE produtos SET preco_custo_centavos = ? WHERE ean = ?').bind(c, ean).run();
  await ped.vincular({ sku: 'APOTECARIO5', tipo: 'ignorar' }, 'ana');
  const r = await ped.custoDasLinhas([
    { sku: 'KTPNA3P', quantidade: 2 }, { sku: 'PGLC', quantidade: '1.0' }, { sku: '2PGLC', quantidade: 1 },
    { sku: 'APOTECARIO5', quantidade: 1 }, { sku: 'NAO-EXISTE-XYZ', quantidade: 1 }, { sku: '7892', quantidade: 1 }]);
  assert.deepEqual(r.map((x) => [x.tipo, x.custo_centavos, x.sem_custo]), [
    ['kit', 2 * (3000 + 2 * 500), false], ['produto', 4000, false], ['kit', 8000, false],
    ['ignorar', 0, true], [null, 0, true], ['produto', 0, true]]);
  await assert.rejects(ped.custoDasLinhas([]));
});

test('lista de separação: soma por produto, pula pedido travado e filtra por prazo', async () => {
  const { ped, pedidos } = await cenario();
  pedidos[0].prazo = '2026-12-17 23:59';
  pedidos[1].prazo = '2026-12-19 12:00';
  await ped.importar(pedidos, 'ana');
  await ped.vincular({ sku: 'APOTECARIO5', tipo: 'ignorar' }, 'ana');
  const tudo = await ped.separacao();
  // P1 e P2 entram; P3 (KAALA) e P4 (odorizador) estão sem vínculo e ficam de fora.
  assert.deepEqual([tudo.pedidos, tudo.travados], [2, 2]);
  assert.deepEqual(Object.fromEntries(tudo.itens.map((i) => [i.ean, i.quantidade])), { 7891: 2, 7894: 1, 7895: 2 });
  assert.equal(tudo.itens.find((i) => i.ean === '7891').pedidos, 2);
  const hoje = await ped.separacao('2026-12-17');
  assert.deepEqual(Object.fromEntries(hoje.itens.map((i) => [i.ean, i.quantidade])), { 7891: 1 });
  await assert.rejects(ped.separacao('amanhã'));
});
