// Leitor de planilha .xlsx sem biblioteca externa: o .xlsx é um .zip com arquivos XML dentro.
// Usa o descompactador do próprio navegador (DecompressionStream). Lê só a primeira aba.

async function xlsxDescompactar(dados, metodo) {
  if (metodo === 0) return dados;
  if (metodo !== 8) throw new Error('Formato de compactação não suportado.');
  const fluxo = new Blob([dados]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(fluxo).arrayBuffer());
}

// Lista os arquivos de dentro do .zip: nome -> função que devolve o texto do arquivo.
function xlsxArquivos(buf) {
  const v = new DataView(buf);
  const u8 = new Uint8Array(buf);
  let fim = -1;
  for (let i = buf.byteLength - 22; i >= Math.max(0, buf.byteLength - 66000); i--) {
    if (v.getUint32(i, true) === 0x06054b50) { fim = i; break; }
  }
  if (fim < 0) throw new Error('O arquivo não é uma planilha .xlsx válida.');
  const total = v.getUint16(fim + 10, true);
  let p = v.getUint32(fim + 16, true);
  const dec = new TextDecoder();
  const arquivos = {};
  for (let n = 0; n < total; n++) {
    if (v.getUint32(p, true) !== 0x02014b50) break;
    const metodo = v.getUint16(p + 10, true);
    const tamanho = v.getUint32(p + 20, true);
    const lenNome = v.getUint16(p + 28, true);
    const lenExtra = v.getUint16(p + 30, true);
    const lenComent = v.getUint16(p + 32, true);
    const local = v.getUint32(p + 42, true);
    const nome = dec.decode(u8.subarray(p + 46, p + 46 + lenNome));
    arquivos[nome] = async () => {
      const ini = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true);
      return dec.decode(await xlsxDescompactar(u8.slice(ini, ini + tamanho), metodo));
    };
    p += 46 + lenNome + lenExtra + lenComent;
  }
  return arquivos;
}

const xlsxEntidades = (t) => t.replace(/&(lt|gt|quot|apos|amp|#x[0-9a-f]+|#\d+);/gi, (m, e) => {
  const l = e.toLowerCase();
  if (l === 'lt') return '<'; if (l === 'gt') return '>'; if (l === 'quot') return '"'; if (l === 'apos') return "'"; if (l === 'amp') return '&';
  return String.fromCodePoint(l[1] === 'x' ? parseInt(l.slice(2), 16) : parseInt(l.slice(1), 10));
});
const xlsxTextos = (xml) => xlsxEntidades([...xml.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map((m) => m[1]).join(''));
const xlsxColuna = (ref) => { let n = 0; for (const ch of ref.replace(/\d+/g, '')) n = n * 26 + (ch.charCodeAt(0) - 64); return n - 1; };

// Devolve a primeira aba como lista de linhas (cada linha é uma lista de textos).
async function lerPlanilhaXlsx(buf) {
  const arq = xlsxArquivos(buf);
  const nomeAba = arq['xl/worksheets/sheet1.xml'] ? 'xl/worksheets/sheet1.xml' : Object.keys(arq).filter((n) => /^xl\/worksheets\/[^/]+\.xml$/.test(n)).sort()[0];
  if (!nomeAba) throw new Error('A planilha não tem nenhuma aba.');
  const compartilhados = arq['xl/sharedStrings.xml'] ? [...(await arq['xl/sharedStrings.xml']()).matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => xlsxTextos(m[1])) : [];
  const xml = await arq[nomeAba]();
  const linhas = [];
  for (const r of xml.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)) {
    const linha = [];
    let auto = 0;
    for (const c of r[1].matchAll(/<c\b((?:[^>/]|\/(?!>))*)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const attrs = c[1];
      const ref = (attrs.match(/\br="([A-Z]+\d+)"/) || [])[1];
      const col = ref ? xlsxColuna(ref) : auto;
      auto = col + 1;
      const tipo = (attrs.match(/\bt="([^"]+)"/) || [])[1];
      const corpo = c[2] || '';
      let valor = '';
      if (tipo === 'inlineStr') valor = xlsxTextos(corpo);
      else {
        const vv = (corpo.match(/<v>([\s\S]*?)<\/v>/) || [])[1];
        if (vv !== undefined) valor = tipo === 's' ? (compartilhados[Number(vv)] ?? '') : xlsxEntidades(vv);
      }
      linha[col] = valor;
    }
    linhas.push(Array.from(linha, (x) => x ?? ''));
  }
  return linhas;
}

// Converte o export de pedidos do UpSeller em pedidos com itens. Só pega as colunas necessárias:
// nome, telefone e endereço do comprador ficam fora.
const xlsxNorm = (t) => String(t).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const COLUNAS_UPSELLER = {
  id: ['n de pedido da plataforma', 'numero do pedido da plataforma'],
  rastreio: ['n de rastreio', 'numero de rastreio', 'codigo de rastreio'],
  plataforma: ['plataformas', 'plataforma'],
  loja: ['nome da loja no upseller', 'loja'],
  prazo: ['prazo de envio'],
  nota: ['notas do comprador'],
  estado: ['estado do pedido'],
  sku: ['sku', 'sku do anuncio', 'sku da plataforma'],
  anuncio: ['nome do anuncio', 'nome do produto da plataforma'],
  variacao: ['variacao'],
  quantidade: ['qtd do produto', 'quantidade do produto'],
};

function pedidosDoUpSeller(linhas) {
  const cab = (linhas[0] || []).map(xlsxNorm);
  const idx = {};
  for (const [campo, nomes] of Object.entries(COLUNAS_UPSELLER)) idx[campo] = cab.findIndex((c) => nomes.includes(c));
  const faltam = ['id', 'sku', 'quantidade'].filter((c) => idx[c] < 0);
  if (faltam.length) {
    const nomes = { id: 'Nº de Pedido da Plataforma', sku: 'SKU', quantidade: 'Qtd. do Produto' };
    throw new Error('A planilha não tem a(s) coluna(s): ' + faltam.map((c) => nomes[c]).join(', ') + '. No UpSeller, exporte os pedidos marcando as colunas do produto (SKU, nome do anúncio, variação e quantidade).');
  }
  const pega = (l, c) => (idx[c] >= 0 ? String(l[idx[c]] ?? '').trim() : '');
  const porId = new Map();
  let cancelados = 0;
  let semProduto = 0;
  for (const l of linhas.slice(1)) {
    const id = pega(l, 'id');
    if (!id) continue;
    if (/cancel/i.test(pega(l, 'estado'))) { cancelados += 1; continue; }
    if (!porId.has(id)) porId.set(id, { id, rastreio: pega(l, 'rastreio'), plataforma: pega(l, 'plataforma'), loja: pega(l, 'loja'), prazo: pega(l, 'prazo'), nota: pega(l, 'nota'), itens: [] });
    const sku = pega(l, 'sku');
    const qtd = pega(l, 'quantidade');
    if (!sku && !qtd) { semProduto += 1; continue; }
    porId.get(id).itens.push({ sku, anuncio: pega(l, 'anuncio'), variacao: pega(l, 'variacao'), quantidade: qtd || '1' });
  }
  const pedidos = [...porId.values()];
  const vazios = pedidos.filter((p) => !p.itens.length).length;
  if (pedidos.length && vazios === pedidos.length) throw new Error('As colunas de produto vieram vazias. No UpSeller, exporte de novo marcando SKU, nome do anúncio, variação e quantidade.');
  return { pedidos: pedidos.filter((p) => p.itens.length), cancelados, sem_produto: vazios };
}
