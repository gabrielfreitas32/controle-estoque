const test = require('node:test');
const assert = require('node:assert/strict');
const { abrirBanco } = require('../src/db');
const { criarUsuarios } = require('../src/usuarios');

test('trocar senha: a antiga deixa de valer e a nova passa a valer', () => {
  const u = criarUsuarios(abrirBanco(':memory:'));
  u.criar({ nome: 'admin', senha: 'senha-antiga', perfil: 'admin' });
  assert.ok(u.autenticar('admin', 'senha-antiga'));
  u.trocarSenha({ nome: 'admin', senha: 'senha-nova-123' });
  assert.equal(u.autenticar('admin', 'senha-antiga'), null);
  assert.equal(u.autenticar('admin', 'senha-nova-123').perfil, 'admin');
});

test('trocar senha: recusa senha curta e usuário inexistente', () => {
  const u = criarUsuarios(abrirBanco(':memory:'));
  u.criar({ nome: 'maria', senha: 'senha-maria', perfil: 'operador' });
  assert.throws(() => u.trocarSenha({ nome: 'maria', senha: '123' }), /pelo menos 6/);
  assert.throws(() => u.trocarSenha({ nome: 'ninguem', senha: 'senha-valida' }), /Não existe usuário/);
  assert.ok(u.autenticar('maria', 'senha-maria')); // a senha antiga continua valendo
});

function comUsuarios() {
  const u = criarUsuarios(abrirBanco(':memory:'));
  u.criar({ nome: 'admin', senha: 'senha-admin', perfil: 'admin' });
  u.criar({ nome: 'maria', senha: 'senha-maria', perfil: 'operador' });
  return u;
}
const id = (u, nome) => u.listar().find((x) => x.nome === nome).id;

test('trocar a própria senha: exige a senha atual e valida a nova', () => {
  const u = comUsuarios();
  const maria = id(u, 'maria');
  assert.throws(() => u.alterarSenhaPropria(maria, 'errada', 'nova-senha-1'), (e) => e.codigo === 'SENHA_ATUAL_INCORRETA');
  assert.throws(() => u.alterarSenhaPropria(maria, 'senha-maria', '123'), /pelo menos 6/);
  assert.throws(() => u.alterarSenhaPropria(maria, 'senha-maria', 'senha-maria'), /diferente da atual/);
  assert.ok(u.autenticar('maria', 'senha-maria'), 'nada mudou nas tentativas inválidas');
  u.alterarSenhaPropria(maria, 'senha-maria', 'nova-senha-1');
  assert.equal(u.autenticar('maria', 'senha-maria'), null);
  assert.ok(u.autenticar('maria', 'nova-senha-1'));
});

test('desativar bloqueia o login, reativar devolve; o histórico do usuário é mantido', () => {
  const u = comUsuarios();
  u.definirAtivo({ nome: 'maria', ativo: false, quem: 'admin' });
  assert.equal(u.autenticar('maria', 'senha-maria'), null);
  assert.equal(u.porId(id(u, 'maria')), null, 'quem já está logado também perde o acesso');
  assert.equal(u.listar().find((x) => x.nome === 'maria').ativo, false);
  u.definirAtivo({ nome: 'maria', ativo: true, quem: 'admin' });
  assert.ok(u.autenticar('maria', 'senha-maria'));
});

test('desativar: não permite o próprio usuário, usuário inexistente ou valor que não seja verdadeiro/falso', () => {
  const u = comUsuarios();
  assert.throws(() => u.definirAtivo({ nome: 'admin', ativo: false, quem: 'admin' }), (e) => e.codigo === 'AUTO_DESATIVAR');
  assert.throws(() => u.definirAtivo({ nome: 'ADMIN', ativo: false, quem: 'admin' }), (e) => e.codigo === 'AUTO_DESATIVAR', 'sem diferenciar maiúsculas');
  assert.throws(() => u.definirAtivo({ nome: 'ninguem', ativo: false, quem: 'admin' }), /Não existe usuário/);
  for (const v of ['false', 0, null, undefined]) assert.throws(() => u.definirAtivo({ nome: 'maria', ativo: v, quem: 'admin' }), (e) => e.codigo === 'DADO_INVALIDO');
  assert.ok(u.autenticar('maria', 'senha-maria'));
});
