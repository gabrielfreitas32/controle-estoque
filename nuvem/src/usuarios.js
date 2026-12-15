// Usuários e perfis na nuvem. admin: tudo. operador: bipar (entrada/saída) e consultar.
import { ErroNegocio } from './erros.js';
import { hashSenha, conferirSenha } from './auth.js';

export const PERFIS = ['admin', 'operador'];
const MIN_SENHA = 8;

function validarSenha(senha) {
  if (senha.length < MIN_SENHA) throw new ErroNegocio(`A senha deve ter pelo menos ${MIN_SENHA} caracteres.`, { codigo: 'DADO_INVALIDO' });
  if (senha.length > 200) throw new ErroNegocio('A senha é grande demais.', { codigo: 'DADO_INVALIDO' });
}

export function criarUsuarios(db) {
  const um = (sql, ...a) => db.prepare(sql).bind(...a).first();
  const run = (sql, ...a) => db.prepare(sql).bind(...a).run();
  const existente = async (id) => {
    const u = await um('SELECT * FROM usuarios WHERE id = ?', id);
    if (!u) throw new ErroNegocio('Usuário não encontrado.', { status: 404, codigo: 'NAO_ENCONTRADO' });
    return u;
  };

  return {
    async criar({ nome, senha, perfil }) {
      nome = String(nome ?? '').trim();
      senha = String(senha ?? '');
      if (nome.length < 3 || nome.length > 40) throw new ErroNegocio('O nome de usuário deve ter de 3 a 40 caracteres.', { codigo: 'DADO_INVALIDO' });
      validarSenha(senha);
      if (!PERFIS.includes(perfil)) throw new ErroNegocio('Perfil inválido. Use admin ou operador.', { codigo: 'DADO_INVALIDO' });
      if (await um('SELECT id FROM usuarios WHERE nome = ?', nome)) throw new ErroNegocio('Já existe um usuário com esse nome.', { status: 409, codigo: 'USUARIO_EXISTE' });
      await run('INSERT INTO usuarios (nome, senha_hash, perfil, ativo, criado_em) VALUES (?, ?, ?, 1, ?)', nome, await hashSenha(senha), perfil, Date.now());
      return { nome, perfil };
    },
    async autenticar(nome, senha) {
      const u = await um('SELECT * FROM usuarios WHERE nome = ?', String(nome ?? '').trim());
      const ok = await conferirSenha(String(senha ?? ''), u ? u.senha_hash : '');
      return u && u.ativo && ok ? { id: u.id, nome: u.nome, perfil: u.perfil } : null;
    },
    async porId(id) {
      const u = await um('SELECT * FROM usuarios WHERE id = ?', id);
      return u && u.ativo ? { id: u.id, nome: u.nome, perfil: u.perfil } : null;
    },
    async alterarMinhaSenha(id, atual, nova) {
      const u = await existente(id);
      nova = String(nova ?? '');
      if (!await conferirSenha(String(atual ?? ''), u.senha_hash)) {
        throw new ErroNegocio('A senha atual está incorreta.', { status: 400, codigo: 'SENHA_ATUAL_INCORRETA' });
      }
      validarSenha(nova);
      if (nova === String(atual)) throw new ErroNegocio('A nova senha precisa ser diferente da atual.', { codigo: 'DADO_INVALIDO' });
      await run('UPDATE usuarios SET senha_hash = ? WHERE id = ?', await hashSenha(nova), id);
      return { ok: true };
    },
    async definirSenha(id, nova) {
      const u = await existente(id);
      nova = String(nova ?? '');
      validarSenha(nova);
      await run('UPDATE usuarios SET senha_hash = ? WHERE id = ?', await hashSenha(nova), u.id);
      return { ok: true };
    },
    async definirAtivo(id, ativo, solicitanteId) {
      const u = await existente(id);
      if (!ativo) {
        if (id === solicitanteId) throw new ErroNegocio('Você não pode desativar o seu próprio usuário.', { status: 409, codigo: 'REGRA_NEGOCIO' });
        const n = (await um("SELECT COUNT(*) AS n FROM usuarios WHERE perfil = 'admin' AND ativo = 1")).n;
        if (u.perfil === 'admin' && u.ativo && n <= 1) throw new ErroNegocio('Precisa existir pelo menos um administrador ativo.', { status: 409, codigo: 'REGRA_NEGOCIO' });
      }
      await run('UPDATE usuarios SET ativo = ? WHERE id = ?', ativo ? 1 : 0, id);
      return { ok: true };
    },
    listar: async () => (await db.prepare('SELECT id, nome, perfil, ativo, criado_em FROM usuarios ORDER BY nome').all()).results.map((u) => ({ ...u, ativo: !!u.ativo })),
  };
}
