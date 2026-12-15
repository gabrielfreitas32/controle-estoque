// Copia os dados do banco do computador (SQLite) para um arquivo .sql que é carregado no banco da nuvem.
//
// Uso (no terminal do VS Code, dentro da pasta "nuvem"):
//   node scripts/exportar-para-nuvem.js --admin gabriel --senha "NovaSenhaForte123"
// Opcional: --banco "C:\estoque-dados\estoque.db"  (se não informar, usa o DATA_DIR do backend/.env)
//
// O que vai: produtos, kits, histórico completo (com os mesmos números de lançamento) e usuários.
// Senhas: o formato muda na nuvem. O administrador informado aqui recebe a senha nova;
// os outros usuários entram com a senha redefinida pelo administrador (tela Usuários > Redefinir senha).
//
// ATENÇÃO: o arquivo gerado (dados-migracao.sql) tem os seus dados. Ele está no .gitignore: não envie ao GitHub.
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { hashSenha } from '../src/auth.js';

const aqui = path.dirname(fileURLToPath(import.meta.url));
const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, l) => (a.startsWith('--') ? [...acc, [a.slice(2), l[i + 1]]] : acc), []));

function bancoPadrao() {
  const env = path.join(aqui, '..', '..', 'backend', '.env');
  let dir = path.join(aqui, '..', '..', 'backend', 'data');
  if (fs.existsSync(env)) {
    const m = /^\s*DATA_DIR\s*=\s*(.+?)\s*$/m.exec(fs.readFileSync(env, 'utf8'));
    if (m) dir = path.resolve(path.join(aqui, '..', '..', 'backend'), m[1].replace(/^["']|["']$/g, ''));
  }
  return path.join(dir, 'estoque.db');
}

const arquivoBanco = args.banco || bancoPadrao();
const admin = args.admin;
const senha = args.senha;
if (!admin || !senha || senha.length < 8) {
  console.error('Informe o administrador e a senha nova (mínimo 8 caracteres):');
  console.error('  node scripts/exportar-para-nuvem.js --admin gabriel --senha "NovaSenhaForte123"');
  process.exit(1);
}
if (!fs.existsSync(arquivoBanco)) {
  console.error('Banco não encontrado em: ' + arquivoBanco + '\nInforme com --banco "C:\\caminho\\estoque.db"');
  process.exit(1);
}

const db = new DatabaseSync(arquivoBanco, { readOnly: true });
const tem = (t) => !!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(t);
const colunas = (t) => db.prepare(`PRAGMA table_info(${t})`).all().map((c) => c.name);

// Valor -> literal SQL seguro
const lit = (v) => (v === null || v === undefined ? 'NULL' : typeof v === 'number' || typeof v === 'bigint' ? String(v) : `'${String(v).replace(/'/g, "''")}'`);

const linhas = ['-- Gerado por exportar-para-nuvem.js em ' + new Date().toISOString(), '-- Carregar com: npx wrangler d1 execute estoque --remote --file=dados-migracao.sql', ''];
const resumo = {};

// Colunas que existem na nuvem (schema.sql). Colunas antigas do banco do computador ficam de fora;
// colunas que o banco antigo não tem recebem o valor padrão.
const NUVEM = {
  produtos: { ean: null, nome: null, sku: null, localizacao: '', estoque_minimo: 0, saldo: 0, preco_custo_centavos: 0, criado_em: Date.now() },
  kits: { codigo: null, nome: null, criado_em: Date.now() },
  kit_itens: { kit_codigo: null, produto_ean: null, quantidade: 1 },
  movimentacoes: { id: null, produto_ean: null, produto_nome: '', tipo: null, quantidade: 0, saldo_apos: 0, referencia: '', observacao: '', usuario: '', criado_em: Date.now(), grupo: null, estorno_de: null, estornado_por: null },
  contagem_inventario: { produto_ean: null, quantidade: 0, usuario: '', atualizado_em: Date.now() },
  usuarios: { id: null, nome: null, senha_hash: '', perfil: 'operador', ativo: 1, criado_em: Date.now() },
};

function copiar(tabela, ordem, transformar = (x) => x) {
  if (!tem(tabela)) return;
  const padrao = NUVEM[tabela];
  const cols = Object.keys(padrao);
  const todas = db.prepare(`SELECT * FROM ${tabela} ${ordem}`).all();
  for (const l of todas) {
    const t = transformar({ ...l });
    if (!t) continue;
    linhas.push(`INSERT INTO ${tabela} (${cols.join(', ')}) VALUES (${cols.map((c) => lit(t[c] ?? padrao[c])).join(', ')});`);
  }
  resumo[tabela] = todas.length;
}

// Versões antigas guardavam o custo em "custo_centavos": se o custo atual estiver vazio, aproveita o antigo.
let custosRecuperados = 0;
copiar('produtos', 'ORDER BY ean', (p) => {
  if (!p.preco_custo_centavos && p.custo_centavos > 0) { p.preco_custo_centavos = p.custo_centavos; custosRecuperados++; }
  return p;
});
copiar('kits', 'ORDER BY codigo');
copiar('kit_itens', 'ORDER BY kit_codigo, produto_ean');
copiar('movimentacoes', 'ORDER BY id');
copiar('contagem_inventario', 'ORDER BY produto_ean');

const hashAdmin = await hashSenha(senha);
let achouAdmin = false;
copiar('usuarios', 'ORDER BY id', (u) => {
  if (u.nome.toLowerCase() === admin.toLowerCase()) { achouAdmin = true; return { ...u, senha_hash: hashAdmin, perfil: 'admin', ativo: 1 }; }
  return { ...u, senha_hash: '!redefinir' }; // não entra até o administrador redefinir a senha
});
if (!achouAdmin) {
  linhas.push(`INSERT INTO usuarios (nome, senha_hash, perfil, ativo, criado_em) VALUES (${lit(admin)}, ${lit(hashAdmin)}, 'admin', 1, ${Date.now()});`);
}

const destino = path.join(aqui, '..', 'dados-migracao.sql');
fs.writeFileSync(destino, linhas.join('\n') + '\n');
console.log('Banco lido: ' + arquivoBanco);
for (const [t, n] of Object.entries(resumo)) console.log(`  ${t}: ${n}`);
if (custosRecuperados) console.log(`  preço de custo recuperado da versão antiga em ${custosRecuperados} produto(s)`);
console.log(`Administrador na nuvem: ${admin}${achouAdmin ? '' : ' (criado agora)'}; os outros usuários precisam de senha redefinida.`);
console.log('Arquivo gerado: ' + destino);
if (!process.env.PUBLICANDO) console.log('Próximo passo: npx wrangler d1 execute estoque --remote --file=dados-migracao.sql');
