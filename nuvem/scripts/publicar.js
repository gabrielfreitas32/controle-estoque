// Publica o Controle de Estoque na Cloudflare, passo a passo, sem precisar digitar comandos.
// É chamado pelo arquivo "publicar-na-nuvem.bat" (na pasta do projeto). Pode rodar de novo quantas vezes precisar:
// cada passo confere se já foi feito antes de fazer.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline/promises';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const pasta = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const toml = path.join(pasta, 'wrangler.toml');
const BANCO = 'estoque';

// Registro de tudo que aparece na janela (menos o que você digita), para o Claude conseguir ler se algo parar.
const LOG = path.join(pasta, 'publicar-log.txt');
let silenciar = false;
const registrar = (t) => { if (!silenciar) { try { fs.appendFileSync(LOG, t); } catch { /* sem registro */ } } };
try { fs.writeFileSync(LOG, `Registro do publicar-na-nuvem, ${new Date().toLocaleString('pt-BR')} (Node ${process.version}, ${process.platform})\n`); } catch { /* ignora */ }
const escreverOriginal = process.stdout.write.bind(process.stdout);
process.stdout.write = (pedaco, ...resto) => { registrar(String(pedaco)); return escreverOriginal(pedaco, ...resto); };
// Pergunta só na hora (e solta o teclado depois), para não atrapalhar os passos que o wrangler mostra ao vivo.
async function perguntar(...perguntas) {
  const t = readline.createInterface({ input: process.stdin, output: process.stdout });
  silenciar = true; // o que você digita (como a senha) não vai para o registro
  const respostas = [];
  let fechada = false;
  const fechou = new Promise((_, rej) => t.once('close', () => { fechada = true; rej(new Error('A janela parou de receber o que você digita. Feche e abra o publicar-na-nuvem.bat de novo.')); }));
  fechou.catch(() => {});
  try {
    for (const q of perguntas) respostas.push(await Promise.race([q(t), fechou]));
  } catch (e) { silenciar = false; falhar(e.message); } finally { if (!fechada) t.close(); silenciar = false; }
  registrar('[respostas digitadas não ficam no registro]\n');
  return respostas;
}

const titulo = (n, t) => console.log(`\n========== Passo ${n}: ${t} ==========`);
function falhar(msg) {
  console.log('\n*** PAROU AQUI ***\n' + msg + '\n\nTire um print desta janela e mande para o Claude.');
  process.exitCode = 1;
  throw new Error('parado');
}

// Roda o wrangler. "ver" = mostrar a saída na tela (para o usuário acompanhar).
function wrangler(args, { ver = false, entrada } = {}) {
  const r = spawnSync('npx', ['--no-install', 'wrangler', ...args], {
    cwd: pasta, shell: true, encoding: 'utf8', input: entrada,
    stdio: ver && entrada === undefined ? 'inherit' : ['pipe', 'pipe', 'pipe'],
  });
  const saida = (r.stdout || '') + (r.stderr || '') + (r.error ? '\n[erro ao iniciar o wrangler: ' + r.error.message + ']' : '');
  registrar(`\n--- wrangler ${args.filter((a) => !a.startsWith('"')).join(' ')} -> código ${r.status}${ver && entrada === undefined ? ' (saída mostrada na tela)' : ''}\n${ver && entrada === undefined ? '' : saida}\n`);
  if (ver && entrada !== undefined) process.stdout.write(saida);
  return { ok: r.status === 0, saida };
}

function lerJson(texto) {
  const i = texto.search(/[[{]/);
  if (i < 0) return null;
  try { return JSON.parse(texto.slice(i)); } catch { return null; }
}

async function main() {
  console.log('Publicar o Controle de Estoque na nuvem (Cloudflare)');
  console.log('Pasta: ' + pasta);

  // 1. Login
  titulo(1, 'entrar na sua conta da Cloudflare');
  let quem = wrangler(['whoami']);
  if (!quem.ok || /not authenticated|não autenticado|wrangler login/i.test(quem.saida)) {
    console.log('O navegador vai abrir. Entre na sua conta da Cloudflare e clique em "Allow" (Permitir).');
    console.log('Depois volte para esta janela.');
    const login = wrangler(['login'], { ver: true });
    if (!login.ok) falhar('O login na Cloudflare não foi concluído.');
    quem = wrangler(['whoami']);
  }
  const email = (/[\w.+-]+@[\w-]+(\.[\w-]+)+/.exec(quem.saida) || [])[0];
  console.log('OK: conectado' + (email ? ' como ' + email : '') + '.');

  // 2. Banco na nuvem (cria se não existir) e anota o código dele no wrangler.toml
  titulo(2, 'criar o banco de dados na nuvem');
  const achar = () => {
    const l = wrangler(['d1', 'list', '--json']);
    const lista = lerJson(l.saida);
    return Array.isArray(lista) ? lista.find((b) => b.name === BANCO) : null;
  };
  let banco = achar();
  if (!banco) {
    const c = wrangler(['d1', 'create', BANCO]);
    banco = achar();
    if (!banco) falhar('Não consegui criar o banco "estoque".\n' + c.saida);
    console.log('OK: banco criado.');
  } else console.log('OK: o banco já existia.');
  let conf = fs.readFileSync(toml, 'utf8');
  const id = banco.uuid || banco.database_id || banco.id;
  if (!conf.includes(id)) {
    conf = conf.replace(/database_id = ".*"/, `database_id = "${id}"`);
    fs.writeFileSync(toml, conf);
  }
  console.log('Código do banco: ' + id);

  // 3. Tabelas
  titulo(3, 'criar as tabelas');
  const sch = wrangler(['d1', 'execute', BANCO, '--remote', '--yes', '--file=schema.sql']);
  if (!sch.ok) falhar('Erro ao criar as tabelas.\n' + sch.saida);
  console.log('OK: tabelas prontas.');

  // 4. Dados do computador -> nuvem (só se a nuvem ainda estiver vazia)
  titulo(4, 'copiar os dados do computador para a nuvem');
  const cont = wrangler(['d1', 'execute', BANCO, '--remote', '--json', '--command', '"SELECT (SELECT COUNT(*) FROM produtos) AS p, (SELECT COUNT(*) FROM usuarios) AS u"']);
  const r = lerJson(cont.saida);
  const linha = Array.isArray(r) && r[0] && r[0].results && r[0].results[0];
  if (!linha) falhar('Não consegui consultar o banco da nuvem.\n' + cont.saida);
  if (linha.p > 0 || linha.u > 0) {
    console.log(`A nuvem já tem dados (${linha.p} produtos, ${linha.u} usuários): a cópia já foi feita antes. Pulando este passo.`);
  } else {
    console.log('IMPORTANTE: ninguém deve bipar no sistema do computador durante a cópia (leva menos de 1 minuto).');
    const [admin, senha] = await perguntar(
      async (t) => (await t.question('Nome do usuário administrador [gabriel]: ')).trim() || 'gabriel',
      async (t) => {
        for (;;) {
          const s = (await t.question('Escolha a SENHA NOVA desse administrador na nuvem (mínimo 8 caracteres): ')).trim();
          if (s.length >= 8) return s;
          console.log('Senha curta. Tente de novo.');
        }
      },
    );
    const exp = spawnSync(process.execPath, ['--disable-warning=ExperimentalWarning', 'scripts/exportar-para-nuvem.js', '--admin', admin, '--senha', senha], { cwd: pasta, encoding: 'utf8', env: { ...process.env, PUBLICANDO: '1' } });
    process.stdout.write((exp.stdout || '') + (exp.stderr || ''));
    if (exp.status !== 0) falhar('Não consegui ler o banco do computador.');
    const imp = wrangler(['d1', 'execute', BANCO, '--remote', '--yes', '--file=dados-migracao.sql']);
    if (!imp.ok) falhar('Erro ao enviar os dados para a nuvem.\n' + imp.saida);
    fs.rmSync(path.join(pasta, 'dados-migracao.sql'), { force: true }); // tem dados da empresa: não deixa o arquivo para trás
    console.log(`OK: dados copiados. Na nuvem, entre com "${admin}" e a senha nova que você escolheu.`);
  }

  // 5. Publicar o sistema
  titulo(5, 'publicar o sistema');
  console.log('Se a Cloudflare pedir para escolher um subdomínio (o começo do endereço), digite um nome, ex.: estoque-gabriel');
  const dep = wrangler(['deploy'], { ver: true });
  if (!dep.ok) falhar('Erro ao publicar (veja a mensagem acima).');

  // 6. Chave secreta do login (só na primeira vez)
  titulo(6, 'chave secreta do login');
  const seg = wrangler(['secret', 'list']);
  if (/JWT_SECRET/.test(seg.saida)) console.log('OK: a chave já existia.');
  else {
    const chave = crypto.randomBytes(48).toString('hex');
    const put = wrangler(['secret', 'put', 'JWT_SECRET'], { entrada: chave + '\n' });
    if (!put.ok) falhar('Erro ao gravar a chave secreta.\n' + put.saida);
    console.log('OK: chave criada (fica guardada só na Cloudflare).');
  }

  console.log('\n==================================================');
  console.log(' PRONTO! O sistema está na nuvem.');
  console.log(' O endereço está no passo 5 acima: termina em ".workers.dev".'); 
  console.log(' 1. Abra o endereço e entre com o administrador e a senha nova.');
  console.log(' 2. Em Usuários, redefina a senha de cada operador.');
  console.log(' 3. No iPhone: abra no Safari > Compartilhar > Adicionar à Tela de Início.');
  console.log(' 4. Depois de conferir, desligue o servidor do computador (parar-estoque.bat).');
  console.log('==================================================');
}

main().catch((e) => { if (e.message !== 'parado') { console.log('\nErro inesperado: ' + (e.stack || e)); process.exitCode = 1; } })
;
