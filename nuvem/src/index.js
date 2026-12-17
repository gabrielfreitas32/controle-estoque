// Controle de Estoque na nuvem: rotas da API (/api/...) com login e permissões.
// As telas (pasta frontend) são entregues pela própria Cloudflare (env.ASSETS).
import { ErroNegocio } from './erros.js';
import { criarEstoque, garantirEsquema } from './estoque.js';
import { criarUsuarios } from './usuarios.js';
import { criarPedidos } from './pedidos.js';
import { criarNotas } from './notas.js';
import { criarAlertas } from './alertas.js';
import { criarTaxas } from './taxas.js';
import { criarToken, verificarToken } from './auth.js';

const ADMIN = ['admin'];
const TODOS = ['admin', 'operador'];
const MAX_CORPO = 1_000_000;

const json = (status, dados) => new Response(JSON.stringify(dados ?? {}), {
  status,
  headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' },
});

// Rotas: [método, caminho com :parâmetros, opções, função]
function rotas(estoque, usuarios, env) {
  const pedidos = criarPedidos(env.DB);
  const notas = criarNotas(env.DB);
  const alertas = criarAlertas(env.DB);
  const taxas = criarTaxas(env.DB);
  // Reposição descontando o que já está a caminho (nota chegou, mercadoria ainda não): não sugere comprar de novo.
  const reposicao = async (params, comCusto = false) => {
    const rep = await estoque.reposicao(params, comCusto);
    const ac = await notas.quantidadesACaminho();
    for (const i of rep.itens) {
      i.a_caminho = ac[i.ean] || 0;
      if (i.a_caminho) i.sugestao = Math.max(0, i.sugestao - i.a_caminho);
    }
    rep.resumo.unidades_sugeridas = rep.itens.reduce((s, i) => s + i.sugestao, 0);
    rep.resumo.unidades_a_caminho = Object.values(ac).reduce((s, q) => s + q, 0);
    if (comCusto) rep.resumo.valor_sugerido_centavos = rep.itens.reduce((s, i) => s + i.sugestao * (i.preco_custo_centavos || 0), 0);
    return rep;
  };
  const tokenHoras = Number(env.TOKEN_HORAS || 12);
  const lista = [];
  const r = (metodo, caminho, opcoes, fn) => {
    const nomes = [];
    const re = new RegExp('^' + caminho.replace(/:[a-z]+/gi, (m) => { nomes.push(m.slice(1)); return '([^/]+)'; }) + '$');
    lista.push({ metodo, re, nomes, opcoes, fn });
  };

  r('GET', '/api/saude', { publico: true }, () => ({ ok: true }));
  r('POST', '/api/auth/login', { publico: true }, async ({ body, ip }) => {
    await limiteTentativas(env.DB, 'login:' + ip);
    const u = await usuarios.autenticar(body.nome, body.senha);
    if (!u) {
      await registrarErro(env.DB, 'login:' + ip);
      throw new ErroNegocio('Usuário ou senha incorretos.', { status: 401, codigo: 'LOGIN_INVALIDO' });
    }
    await env.DB.prepare('DELETE FROM tentativas_login WHERE chave = ?').bind('login:' + ip).run();
    return { token: await criarToken({ sub: u.id }, env.JWT_SECRET, tokenHoras), usuario: { nome: u.nome, perfil: u.perfil } };
  });
  r('POST', '/api/auth/senha', {}, async ({ body, usuario }) => {
    const chave = 'senha:' + usuario.id;
    await limiteTentativas(env.DB, chave);
    try {
      const res = await usuarios.alterarMinhaSenha(usuario.id, body.atual, body.nova);
      await env.DB.prepare('DELETE FROM tentativas_login WHERE chave = ?').bind(chave).run();
      return res;
    } catch (e) {
      if (e.codigo === 'SENHA_ATUAL_INCORRETA') await registrarErro(env.DB, chave);
      throw e;
    }
  });
  r('GET', '/api/auth/eu', {}, ({ usuario }) => ({ nome: usuario.nome, perfil: usuario.perfil }));

  r('GET', '/api/produtos', {}, ({ usuario }) => estoque.listarProdutos(usuario.perfil === 'admin'));
  r('GET', '/api/ranking', {}, ({ query, usuario }) => estoque.ranking(query.periodo || 'hoje', usuario.perfil === 'admin'));
  r('GET', '/api/resumo', {}, ({ usuario }) => estoque.resumoEstoque(usuario.perfil === 'admin'));
  r('POST', '/api/produtos', { perfis: ADMIN, status: 201 }, ({ body, usuario }) => estoque.criarProduto(body, usuario.nome));
  r('PUT', '/api/produtos/:ean', { perfis: ADMIN }, ({ params, body, usuario }) => estoque.atualizarProduto(params.ean, body, usuario.nome));
  r('DELETE', '/api/produtos/:ean', { perfis: ADMIN }, ({ params }) => estoque.excluirProduto(params.ean));
  r('POST', '/api/fornecedor/lote', { perfis: ADMIN }, ({ body }) => estoque.definirFornecedor(body.eans, body.fornecedor));
  // Conferência de pedidos (bancada): importar, abrir pela etiqueta, concluir com baixa. Vínculos: só administrador.
  r('POST', '/api/pedidos/importar', { perfis: TODOS }, ({ body, usuario }) => pedidos.importar(body.pedidos, usuario.nome));
  r('GET', '/api/pedidos', { perfis: TODOS }, () => pedidos.listar());
  r('GET', '/api/pedidos/sem-vinculo', { perfis: TODOS }, () => pedidos.semVinculo());
  r('GET', '/api/pedidos/separacao', { perfis: TODOS }, ({ query }) => pedidos.separacao(query.ate || ''));
  r('GET', '/api/pedidos/abrir/:codigo', { perfis: TODOS }, ({ params }) => pedidos.abrir(params.codigo));
  r('POST', '/api/pedidos/concluir', { perfis: TODOS }, ({ body, usuario }) => pedidos.concluir(body.id, body.bipes, usuario.nome));
  r('POST', '/api/pedidos/remover-pendentes', { perfis: ADMIN }, () => pedidos.removerPendentes());
  // Entrada de mercadoria pelo XML da NF-e (administrador).
  // Produtos zerados: lista de anúncios para pausar e, quando o estoque volta, para reativar.
  r('GET', '/api/zerados', { perfis: TODOS }, async () => {
    const rep = await reposicao({ janela: 30, cobertura: 30, alerta: 15, parado: 60 });
    return alertas.listar(Date.now(), rep.itens);
  });
  r('POST', '/api/zerados/:ean/:acao', { perfis: TODOS }, ({ params, usuario }) => alertas.marcar(params.ean, params.acao, usuario.nome));
  // Lucro por pedido: custo das linhas do export do UpSeller (o navegador faz o resto da conta).
  r('POST', '/api/lucro/custos', { perfis: ADMIN }, ({ body }) => pedidos.custoDasLinhas(body.linhas));
  // Tabela de taxas dos marketplaces (tela Preços e Lucro), a mesma em todos os aparelhos.
  r('GET', '/api/taxas', { perfis: ADMIN }, () => taxas.ler());
  r('PUT', '/api/taxas', { perfis: ADMIN }, ({ body, usuario }) => taxas.salvar(body, usuario.nome));
  r('GET', '/api/notas', { perfis: ADMIN }, () => notas.listar());
  r('POST', '/api/notas/:chave/receber', { perfis: ADMIN }, ({ params, body, usuario }) => notas.receber(params.chave, body.itens, usuario.nome));
  r('POST', '/api/notas/:chave/descartar', { perfis: ADMIN }, ({ params }) => notas.descartar(params.chave));
  r('GET', '/api/notas/vinculos/:cnpj', { perfis: ADMIN }, ({ params }) => notas.vinculos(params.cnpj));
  r('GET', '/api/notas/fornecedor/:cnpj', { perfis: ADMIN }, ({ params }) => notas.fornecedorDoCnpj(params.cnpj));
  r('GET', '/api/notas/situacao/:chave', { perfis: ADMIN }, ({ params }) => notas.situacao(params.chave));
  r('POST', '/api/notas/entrada', { perfis: ADMIN }, ({ body, usuario }) => notas.lancar(body, usuario.nome));
  r('GET', '/api/vinculos', { perfis: ADMIN }, () => pedidos.listarVinculos());
  r('POST', '/api/vinculos', { perfis: ADMIN }, ({ body, usuario }) => pedidos.vincular(body, usuario.nome));
  r('POST', '/api/vinculos/excluir', { perfis: ADMIN }, ({ body }) => pedidos.desvincular(body.chave));
  // Relatório (semanal por padrão): vendas, mais vendidos, o que repor, parados, curva ABC e conferência, numa resposta só.
  r('GET', '/api/relatorio', { perfis: ADMIN }, async ({ query }) => {
    const vendas = await estoque.ranking(query.periodo || 'semana-passada', true);
    const rep = await reposicao({ janela: 30, cobertura: 30, alerta: 15, parado: 60 }, true);
    const conferencia = await pedidos.resumo(vendas.inicio, vendas.fim);
    // Ordem: zerados primeiro; depois curva A, B, C; depois quem acaba antes.
    const urg = { zerado: 0, repor: 1 };
    const curva = { A: 0, B: 1, C: 2 };
    const repor = rep.itens.filter((i) => i.status in urg)
      .sort((a, b) => urg[a.status] - urg[b.status] || (curva[a.curva] ?? 3) - (curva[b.curva] ?? 3) || (a.dias_restantes ?? 0) - (b.dias_restantes ?? 0));
    const parados = rep.itens.filter((i) => i.status === 'parado').sort((a, b) => b.valor_estoque_centavos - a.valor_estoque_centavos);
    return {
      gerado_em: Date.now(),
      vendas: { ...vendas, produtos: vendas.produtos.slice(0, 15) },
      reposicao: { resumo: rep.resumo, repor: repor.slice(0, 30), total_repor: repor.length, parados: parados.slice(0, 10) },
      conferencia,
    };
  });
  r('GET', '/api/reposicao', {}, ({ query, usuario }) => reposicao(query, usuario.perfil === 'admin'));

  r('GET', '/api/kits', {}, () => estoque.listarKits());
  r('POST', '/api/kits', { perfis: ADMIN, status: 201 }, ({ body }) => estoque.criarKit(body));
  r('DELETE', '/api/kits/:codigo', { perfis: ADMIN }, ({ params }) => estoque.excluirKit(params.codigo));

  r('POST', '/api/movimentacoes', { perfis: TODOS }, ({ body, usuario }) => estoque.movimentar({ ...body, usuario: usuario.nome }));
  r('POST', '/api/movimentacoes/:id/estorno', { perfis: ADMIN }, ({ params, body, usuario }) => estoque.estornar(params.id, body.motivo, usuario.nome));
  r('POST', '/api/movimentacoes/:id/desfazer', { perfis: TODOS }, ({ params, usuario }) => estoque.desfazer(params.id, usuario.nome));
  r('GET', '/api/movimentacoes', {}, ({ query }) => estoque.listarMovimentacoes(query));

  r('POST', '/api/inventario', { perfis: ADMIN }, ({ body, usuario }) => estoque.aplicarInventario(body.contagens, usuario.nome));
  r('GET', '/api/inventario/contagem', { perfis: ADMIN }, () => estoque.contagemAtual());
  r('POST', '/api/inventario/contagem', { perfis: ADMIN }, ({ body, usuario }) => estoque.contarItem({ codigo: body.codigo, delta: body.delta ?? 1, usuario: usuario.nome }));
  r('DELETE', '/api/inventario/contagem', { perfis: ADMIN }, () => estoque.zerarContagem());
  r('POST', '/api/inventario/contagem/aplicar', { perfis: ADMIN }, ({ usuario }) => estoque.aplicarContagem(usuario.nome));

  r('GET', '/api/usuarios', { perfis: ADMIN }, () => usuarios.listar());
  r('POST', '/api/usuarios', { perfis: ADMIN, status: 201 }, ({ body }) => usuarios.criar(body));
  r('PUT', '/api/usuarios/:id/senha', { perfis: ADMIN }, ({ params, body }) => usuarios.definirSenha(Number(params.id), body.nova));
  r('PUT', '/api/usuarios/:id/ativo', { perfis: ADMIN }, ({ params, body, usuario: eu }) => usuarios.definirAtivo(Number(params.id), !!body.ativo, eu.id));
  return lista;
}

// 5 erros em 15 minutos bloqueiam por 15 minutos (guardado no banco: vale para todos os servidores da Cloudflare).
async function limiteTentativas(db, chave) {
  const t = await db.prepare('SELECT * FROM tentativas_login WHERE chave = ?').bind(chave).first();
  if (t && t.bloqueado_ate > Date.now()) throw new ErroNegocio('Muitas tentativas. Aguarde alguns minutos e tente novamente.', { status: 429, codigo: 'MUITAS_TENTATIVAS' });
}
async function registrarErro(db, chave) {
  const agora = Date.now();
  const t = await db.prepare('SELECT * FROM tentativas_login WHERE chave = ?').bind(chave).first();
  const n = (t && t.janela > agora ? t.n : 0) + 1;
  await db.prepare('INSERT INTO tentativas_login (chave, n, janela, bloqueado_ate) VALUES (?, ?, ?, ?) ON CONFLICT (chave) DO UPDATE SET n = excluded.n, janela = excluded.janela, bloqueado_ate = excluded.bloqueado_ate')
    .bind(chave, n, agora + 15 * 60_000, n >= 5 ? agora + 15 * 60_000 : 0).run();
}

async function lerCorpo(request) {
  const bruto = (await request.text()).trim();
  if (bruto.length > MAX_CORPO) throw new ErroNegocio('Requisição grande demais.', { status: 413, codigo: 'GRANDE_DEMAIS' });
  if (!bruto) return {};
  let dados;
  try { dados = JSON.parse(bruto); } catch { dados = null; }
  if (dados === null || typeof dados !== 'object' || Array.isArray(dados)) throw new ErroNegocio('Corpo da requisição inválido (esperado um objeto JSON).', { status: 400, codigo: 'JSON_INVALIDO' });
  return dados;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (!url.pathname.startsWith('/api/')) return env.ASSETS.fetch(request);
    try {
      if (!env.JWT_SECRET || env.JWT_SECRET.length < 32) {
        return json(500, { erro: 'Servidor sem JWT_SECRET configurado. Veja docs/nuvem-cloudflare.md.', codigo: 'CONFIGURACAO' });
      }
      await garantirEsquema(env.DB);
      const fuso = Number(env.FUSO_MINUTOS ?? -180);
      const estoque = criarEstoque(env.DB, { fuso });
      const usuarios = criarUsuarios(env.DB);
      let achada = null, existe = false, params = {};
      for (const rota of rotas(estoque, usuarios, env)) {
        const m = rota.re.exec(url.pathname);
        if (!m) continue;
        existe = true;
        if (rota.metodo !== request.method) continue;
        try { rota.nomes.forEach((n, i) => { params[n] = decodeURIComponent(m[i + 1]); }); } catch {
          throw new ErroNegocio('Endereço inválido.', { status: 400, codigo: 'DADO_INVALIDO' });
        }
        achada = rota;
        break;
      }
      if (!achada) return json(existe ? 405 : 404, { erro: existe ? 'Método não permitido.' : 'Rota não encontrada.', codigo: existe ? 'METODO' : 'ROTA' });

      let usuario = null;
      if (!achada.opcoes.publico) {
        const m = /^Bearer (.+)$/.exec(request.headers.get('Authorization') || '');
        const dados = m && await verificarToken(m[1], env.JWT_SECRET);
        usuario = dados && await usuarios.porId(dados.sub); // consulta o banco: perfil e "ativo" valem na hora
        if (!usuario) return json(401, { erro: 'Faça login para continuar.', codigo: 'NAO_AUTENTICADO' });
        if (achada.opcoes.perfis && !achada.opcoes.perfis.includes(usuario.perfil)) return json(403, { erro: 'Você não tem permissão para esta ação.', codigo: 'SEM_PERMISSAO' });
      }
      const body = ['POST', 'PUT', 'PATCH'].includes(request.method) ? await lerCorpo(request) : {};
      const ip = request.headers.get('CF-Connecting-IP') || 'local';
      const dados = await achada.fn({ body, params, query: Object.fromEntries(url.searchParams), usuario, ip });
      return json(achada.opcoes.status || 200, dados);
    } catch (e) {
      if (e instanceof ErroNegocio) return json(e.status, { erro: e.message, codigo: e.codigo });
      console.error('Erro inesperado:', e && e.stack || e);
      return json(500, { erro: 'Erro interno do servidor.', codigo: 'ERRO_INTERNO' });
    }
  },
};
