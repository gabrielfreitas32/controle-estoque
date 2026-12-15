// Comunicação com a API do servidor e conversão para o formato usado pelas telas.
const TOKEN_KEY = 'estoque_token';
let token = null;
let usuario = null; // { nome, perfil }
try { token = localStorage.getItem(TOKEN_KEY); } catch (e) { /* sem armazenamento */ }

function guardarToken(t) {
  token = t;
  try { t ? localStorage.setItem(TOKEN_KEY, t) : localStorage.removeItem(TOKEN_KEY); } catch (e) { /* ignora */ }
}

function criarErro(mensagem, status, codigo) {
  const e = new Error(mensagem);
  e.status = status;
  e.codigo = codigo;
  return e;
}

// Tempo máximo de espera por tipo de chamada.
// Bipe: curto, para não travar a fila (se falhar, vai para a fila offline e é reenviado, sem duplicar).
// Demais telas e login: espera mais e tenta uma segunda vez, porque redes domésticas e o banco na nuvem
// às vezes demoram além de 10 segundos na primeira chamada.
const ESPERA_BIPE_MS = 15000;
const ESPERA_TELA_MS = 30000;

async function enviarUmaVez(metodo, caminho, corpo, limiteMs) {
  const ctl = new AbortController();
  const limite = setTimeout(() => ctl.abort(), limiteMs);
  try {
    return await fetch('/api' + caminho, {
      signal: ctl.signal,
      method: metodo,
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
      body: corpo ? JSON.stringify(corpo) : undefined,
    });
  } catch (e) {
    if (e.name === 'AbortError') throw criarErro('O servidor está lento e não respondeu em ' + Math.round(limiteMs / 1000) + ' segundos. Verifique a internet e tente de novo.', 0, 'TIMEOUT');
    throw criarErro('Sem conexão com o servidor. Verifique a internet.', 0, 'SEM_CONEXAO');
  } finally {
    clearTimeout(limite);
  }
}

async function api(metodo, caminho, corpo) {
  const ehBipe = metodo === 'POST' && caminho === '/movimentacoes';
  // Só repete o que é seguro repetir: leituras e login. (Bipe tem fila própria; criar/editar não repete.)
  const podeRepetir = metodo === 'GET' || caminho === '/auth/login';
  let resp;
  try {
    resp = await enviarUmaVez(metodo, caminho, corpo, ehBipe ? ESPERA_BIPE_MS : ESPERA_TELA_MS);
  } catch (e) {
    if (!podeRepetir) throw e;
    resp = await enviarUmaVez(metodo, caminho, corpo, ESPERA_TELA_MS);
  }
  let dados = null;
  try { dados = await resp.json(); } catch (e) { /* sem corpo */ }
  if (resp.status === 401 && caminho !== '/auth/login') {
    sair();
    throw criarErro('Sessão expirada. Entre novamente.', 401, 'NAO_AUTENTICADO');
  }
  if (!resp.ok) throw criarErro((dados && dados.erro) || 'Erro inesperado (' + resp.status + ').', resp.status, dados && dados.codigo);
  return dados;
}

// API (português, banco) -> formato usado pelas telas
const dProduto = (p) => ({ ean: p.ean, name: p.nome, sku: p.sku || '', loc: p.localizacao || '', min: p.estoque_minimo, qty: p.saldo, cost: p.preco_custo_centavos, val: p.valor_estoque_centavos, forn: p.fornecedor || '' });
const dKit = (k) => ({ code: k.codigo, name: k.nome, items: k.itens.map((i) => ({ ean: i.ean, q: i.quantidade })) });
const dMov = (m) => ({ id: m.id, estornoDe: m.estorno_de, estornadoPor: m.estornado_por, t: m.t, type: m.tipo, ean: m.ean, name: m.nome, q: m.quantidade, bal: m.saldo_apos, ref: m.referencia, note: m.observacao, user: m.usuario });
