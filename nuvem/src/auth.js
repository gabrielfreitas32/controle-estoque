// Senhas (PBKDF2-SHA256) e login (JWT HS256) usando a Web Crypto: funciona na Cloudflare e no Node.
// Obs.: o servidor local usava scrypt, que é pesado demais para o plano gratuito da Cloudflare.
const enc = new TextEncoder();
const ITERACOES = 20_000; // ~4 ms por login: cabe no limite de CPU do plano gratuito da Cloudflare

const paraB64 = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes)));
const deB64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const paraB64u = (bytes) => paraB64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const deB64u = (s) => deB64(s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (s.length % 4)) % 4));

async function derivar(senha, sal, iteracoes) {
  const chave = await crypto.subtle.importKey('raw', enc.encode(senha), 'PBKDF2', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: sal, iterations: iteracoes }, chave, 256));
}

function iguais(a, b) {
  if (a.length !== b.length) return false;
  let dif = 0;
  for (let i = 0; i < a.length; i++) dif |= a[i] ^ b[i];
  return dif === 0;
}

export async function hashSenha(senha, iteracoes = ITERACOES) {
  const sal = crypto.getRandomValues(new Uint8Array(16));
  return `pbkdf2$${iteracoes}$${paraB64(sal)}$${paraB64(await derivar(senha, sal, iteracoes))}`;
}

export async function conferirSenha(senha, guardado) {
  const [alg, it, sal, hash] = String(guardado || '').split('$');
  if (alg !== 'pbkdf2' || !sal || !hash) {
    await derivar(String(senha), new Uint8Array(16), ITERACOES); // gasta o mesmo tempo: não revela se o usuário existe
    return false;
  }
  return iguais(await derivar(String(senha), deB64(sal), Number(it)), deB64(hash));
}

async function chaveHmac(segredo) {
  return crypto.subtle.importKey('raw', enc.encode(segredo), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
}

export async function criarToken(payload, segredo, horas = 12) {
  const cab = paraB64u(enc.encode(JSON.stringify({ alg: 'HS256', typ: 'JWT' })));
  const corpo = paraB64u(enc.encode(JSON.stringify({ ...payload, exp: Math.floor(Date.now() / 1000) + horas * 3600 })));
  const assinatura = await crypto.subtle.sign('HMAC', await chaveHmac(segredo), enc.encode(`${cab}.${corpo}`));
  return `${cab}.${corpo}.${paraB64u(assinatura)}`;
}

// Devolve os dados do token ou null se for inválido/expirado.
export async function verificarToken(token, segredo) {
  const partes = String(token || '').split('.');
  if (partes.length !== 3) return null;
  try {
    const ok = await crypto.subtle.verify('HMAC', await chaveHmac(segredo), deB64u(partes[2]), enc.encode(`${partes[0]}.${partes[1]}`));
    if (!ok) return null;
    const dados = JSON.parse(new TextDecoder().decode(deB64u(partes[1])));
    if (!dados.exp || dados.exp < Date.now() / 1000) return null;
    return dados;
  } catch { return null; }
}
