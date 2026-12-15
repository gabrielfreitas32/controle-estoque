// Uso: npm run trocar-senha -- <nome> <nova-senha>
const config = require('../src/config');
const { abrirBanco } = require('../src/db');
const { criarUsuarios } = require('../src/usuarios');

const [nome, senha] = process.argv.slice(2);
if (!nome || !senha) {
  console.error('Uso: npm run trocar-senha -- <nome> <nova-senha>');
  process.exit(1);
}
try {
  const db = abrirBanco(config.dbArquivo);
  const u = criarUsuarios(db).trocarSenha({ nome, senha });
  console.log(`Senha alterada: ${u.nome} (${u.perfil})`);
  db.close();
} catch (e) {
  console.error('Erro:', e.message);
  process.exit(1);
}
