// Notas de compra (XML da NF-e). O navegador lê o XML e manda só o necessário:
// cada produto da nota já ligado a um EAN do nosso estoque, a quantidade em unidades e o custo unitário.
//
// Os fornecedores mandam a nota dias antes da mercadoria. Por isso a nota tem três situações:
//   a_caminho  - a nota chegou, a caixa ainda não: guarda os itens, NÃO mexe no estoque;
//   recebida   - a caixa chegou (bipe da DANFE) ou a nota foi lançada com a caixa na mão: estoque entra;
//   registrada - nota antiga cuja mercadoria já entrou pela bipagem: só registra, para não entrar duas vezes.
// Cada nota existe uma vez só (chave de acesso única).
import { ErroNegocio, invalido } from './erros.js';

const texto = (v) => String(v ?? '').trim();
const violouUnico = (e) => /UNIQUE constraint failed/i.test(String(e && e.message));
const MODOS = ['a_caminho', 'receber', 'registrar'];

// Colunas criadas depois da primeira versão da tabela (o servidor as adiciona sozinho).
export const COLUNAS_NOTAS = [
  "ALTER TABLE notas_entrada ADD COLUMN status TEXT NOT NULL DEFAULT 'recebida'",
  "ALTER TABLE notas_entrada ADD COLUMN pendente TEXT NOT NULL DEFAULT ''",
  'ALTER TABLE notas_entrada ADD COLUMN recebida_em INTEGER',
  "ALTER TABLE notas_entrada ADD COLUMN recebida_por TEXT NOT NULL DEFAULT ''",
];

const publica = (n) => {
  if (!n) return n;
  const { pendente, ...resto } = n;
  let itens = [];
  try { itens = pendente ? JSON.parse(pendente).itens || [] : []; } catch (e) { itens = []; }
  return { ...resto, itens_pendentes: itens };
};

export function criarNotas(db) {
  const st = (sql, ...a) => db.prepare(sql).bind(...a);
  const um = (sql, ...a) => st(sql, ...a).first();
  const todos = async (sql, ...a) => (await st(sql, ...a).all()).results;

  // Confere os produtos e soma linhas repetidas do mesmo EAN (custo: média ponderada).
  async function prepararItens(lista, { exigir = true } = {}) {
    if (!Array.isArray(lista)) lista = [];
    if (exigir && !lista.length) throw invalido('Nenhum produto marcado para dar entrada.');
    if (lista.length > 500) throw invalido('A nota tem produtos demais (máximo 500).');
    const porEan = new Map();
    for (const i of lista) {
      const ean = texto(i.ean);
      const q = Math.round(Number(i.quantidade));
      const c = Math.round(Number(i.custo_centavos));
      if (!ean) throw invalido('Há produto sem EAN escolhido.');
      if (!Number.isFinite(q) || q < 0 || q > 100000) throw invalido(`Quantidade inválida para ${ean}.`);
      if (!Number.isFinite(c) || c < 0 || c > 100000000) throw invalido(`Custo inválido para ${ean}.`);
      const a = porEan.get(ean) || { ean, quantidade: 0, total: 0, cprods: new Set() };
      a.quantidade += q;
      a.total += q * c;
      for (const cp of [].concat(i.cprod || [], i.cprods || [])) if (cp) a.cprods.add(texto(cp).slice(0, 60));
      porEan.set(ean, a);
    }
    const itens = [...porEan.values()].map((a) => ({ ...a, custo: a.quantidade ? Math.round(a.total / a.quantidade) : 0 }));
    const eans = itens.map((i) => i.ean);
    const existentes = new Map();
    for (let k = 0; k < eans.length; k += 90) {
      const parte = eans.slice(k, k + 90);
      (await todos(`SELECT ean, nome, saldo, preco_custo_centavos, fornecedor FROM produtos WHERE ean IN (${parte.map(() => '?').join(',')})`, ...parte))
        .forEach((p) => existentes.set(p.ean, p));
    }
    const faltam = eans.filter((e) => !existentes.has(e));
    if (faltam.length) throw new ErroNegocio(`Produto não cadastrado: ${faltam.join(', ')}. Cadastre ou escolha outro produto.`, { status: 404, codigo: 'NAO_CADASTRADO' });
    return { itens, existentes };
  }

  // Comandos que põem os itens no estoque (saldo, custo, fornecedor e movimentação).
  function comandosEntrada(itens, { numero, fornecedor, atualizarCusto, preencherForn, usuario, agora }) {
    const grupo = `nf-${agora}-${Math.random().toString(36).slice(2, 8)}`;
    const cmds = [];
    for (const i of itens.filter((x) => x.quantidade > 0)) {
      cmds.push(st(`UPDATE produtos SET saldo = saldo + ?${atualizarCusto ? ', preco_custo_centavos = ?' : ''}${preencherForn ? ", fornecedor = CASE WHEN fornecedor = '' THEN ? ELSE fornecedor END" : ''} WHERE ean = ?`,
        ...[i.quantidade, ...(atualizarCusto ? [i.custo] : []), ...(preencherForn ? [fornecedor] : []), i.ean]));
      cmds.push(st(`INSERT INTO movimentacoes (produto_ean, produto_nome, tipo, quantidade, saldo_apos, referencia, observacao, usuario, criado_em, grupo)
        SELECT ean, nome, 'entrada', ?, saldo, ?, ?, ?, ?, ? FROM produtos WHERE ean = ?`, i.quantidade, `NF ${numero}`.trim(), `Nota de ${fornecedor}`.slice(0, 120), usuario || '', agora, grupo, i.ean));
    }
    return cmds;
  }

  const resultadoProdutos = (itens, existentes, atualizarCusto) => itens.map((i) => {
    const p = existentes.get(i.ean);
    return { ean: i.ean, nome: p.nome, quantidade: i.quantidade, saldo: p.saldo + i.quantidade, custo_antes: p.preco_custo_centavos, custo_novo: atualizarCusto && i.quantidade > 0 ? i.custo : p.preco_custo_centavos };
  });

  async function executar(stmts) {
    try {
      await db.batch(stmts);
    } catch (e) {
      if (violouUnico(e)) throw new ErroNegocio('Essa nota acabou de ser lançada ou recebida em outro aparelho.', { status: 409, codigo: 'NOTA_JA_LANCADA' });
      throw e;
    }
  }

  return {
    // Notas (mais recentes primeiro). As "a caminho" vêm todas, por mais antigas que sejam.
    async listar() {
      const aCaminho = await todos("SELECT * FROM notas_entrada WHERE status = 'a_caminho' ORDER BY criado_em");
      const outras = await todos("SELECT * FROM notas_entrada WHERE status <> 'a_caminho' ORDER BY COALESCE(recebida_em, criado_em) DESC LIMIT 60");
      return { a_caminho: aCaminho.map(publica), historico: outras.map(publica) };
    },
    situacao: async (chave) => ({ lancada: publica(await um('SELECT * FROM notas_entrada WHERE chave = ?', texto(chave).replace(/\D/g, ''))) }),

    // Quanto de cada produto está a caminho (notas que chegaram, mercadoria ainda não).
    async quantidadesACaminho() {
      const por = {};
      for (const n of await todos("SELECT pendente FROM notas_entrada WHERE status = 'a_caminho'")) {
        try { for (const i of JSON.parse(n.pendente).itens || []) por[i.ean] = (por[i.ean] || 0) + i.quantidade; } catch (e) { /* nota sem itens legíveis */ }
      }
      return por;
    },

    // Códigos deste fornecedor já ligados a produtos nossos (para a próxima nota vir pronta).
    async vinculos(cnpj) {
      cnpj = texto(cnpj).replace(/\D/g, '');
      if (!cnpj) return [];
      return todos("SELECT substr(chave, instr(chave, '|') + 1) AS cprod, ean FROM nota_vinculos WHERE chave LIKE ?", cnpj + '|%');
    },

    // Nome do fornecedor no sistema já usado para este CNPJ (para a próxima nota vir certa).
    async fornecedorDoCnpj(cnpj) {
      cnpj = texto(cnpj).replace(/\D/g, '');
      const r = cnpj ? await um('SELECT fornecedor FROM nota_fornecedores WHERE cnpj = ?', cnpj) : null;
      return { fornecedor: r ? r.fornecedor : '' };
    },

    // modo: 'a_caminho' (padrão: guarda a nota, estoque só entra ao receber), 'receber' (a caixa já está aqui)
    // ou 'registrar' (mercadoria já entrou antes pela bipagem: só registra a nota).
    async lancar(dados, usuario, agora = Date.now()) {
      const modo = dados.modo || 'receber';
      if (!MODOS.includes(modo)) throw invalido('Modo inválido.');
      const chave = texto(dados.chave).replace(/\D/g, '');
      if (chave.length !== 44) throw invalido('Chave de acesso da nota inválida (precisa ter 44 dígitos).');
      const cnpj = texto(dados.cnpj).replace(/\D/g, '');
      const fornecedorNota = texto(dados.fornecedor).slice(0, 80);
      // Nome no sistema (ex.: "Granado/Phebo"), que pode ser diferente da razão social da nota.
      const fornecedorSistema = texto(dados.fornecedor_sistema).replace(/\s+/g, ' ');
      if (fornecedorSistema.length > 80) throw invalido('O nome do fornecedor é longo demais (máximo 80 caracteres).');
      const fornecedor = fornecedorSistema || fornecedorNota || cnpj;
      const numero = texto(dados.numero).slice(0, 20);

      const { itens, existentes } = await prepararItens(dados.itens, { exigir: modo !== 'registrar' });
      if (await um('SELECT chave FROM notas_entrada WHERE chave = ?', chave)) {
        throw new ErroNegocio(`A nota ${numero || chave} já foi lançada. Ela não entra duas vezes.`, { status: 409, codigo: 'NOTA_JA_LANCADA' });
      }

      const atualizarCusto = dados.atualizar_custo !== false;
      const preencherForn = !!dados.preencher_fornecedor && !!fornecedor;
      const unidades = itens.reduce((s, i) => s + i.quantidade, 0);
      const valor = itens.reduce((s, i) => s + i.total, 0);
      const status = modo === 'a_caminho' ? 'a_caminho' : modo === 'receber' ? 'recebida' : 'registrada';
      const pendente = modo === 'a_caminho'
        ? JSON.stringify({ atualizar_custo: atualizarCusto, preencher_fornecedor: preencherForn, itens: itens.map((i) => ({ ean: i.ean, quantidade: i.quantidade, custo: i.custo })) })
        : '';
      const stmts = [
        // Primeiro registra a nota: se outra pessoa lançar a mesma nota ao mesmo tempo, a chave repetida cancela o lote.
        st(`INSERT INTO notas_entrada (chave, numero, fornecedor, cnpj, emitida_em, itens, unidades, valor_centavos, usuario, criado_em, status, pendente, recebida_em, recebida_por)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        chave, numero, fornecedor, cnpj, texto(dados.emitida_em).slice(0, 30), itens.length, unidades, valor, usuario || '', agora,
        status, pendente, modo === 'a_caminho' ? null : agora, modo === 'a_caminho' ? '' : usuario || ''),
      ];
      if (cnpj && fornecedorSistema) {
        stmts.push(st('INSERT INTO nota_fornecedores (cnpj, fornecedor, atualizado_em) VALUES (?, ?, ?) ON CONFLICT (cnpj) DO UPDATE SET fornecedor = excluded.fornecedor, atualizado_em = excluded.atualizado_em',
          cnpj, fornecedorSistema, agora));
      }
      if (cnpj) {
        for (const i of itens) for (const cp of i.cprods) {
          stmts.push(st('INSERT INTO nota_vinculos (chave, ean, criado_em) VALUES (?, ?, ?) ON CONFLICT (chave) DO UPDATE SET ean = excluded.ean, criado_em = excluded.criado_em', `${cnpj}|${cp}`, i.ean, agora));
        }
      }
      if (modo === 'receber') stmts.push(...comandosEntrada(itens, { numero, fornecedor, atualizarCusto, preencherForn, usuario, agora }));
      if (modo === 'registrar' && preencherForn) {
        for (const i of itens) stmts.push(st("UPDATE produtos SET fornecedor = ? WHERE ean = ? AND fornecedor = ''", fornecedor, i.ean));
      }
      await executar(stmts);
      return {
        ok: true, chave, numero, status, itens: itens.length, unidades, valor_centavos: valor,
        produtos: modo === 'receber' ? resultadoProdutos(itens, existentes, atualizarCusto) : [],
      };
    },

    // A caixa chegou: dá entrada nos itens da nota "a caminho". Quantidades podem ser ajustadas
    // (veio menos que a nota); sem lista, entra o que a nota diz.
    async receber(chave, recebidos, usuario, agora = Date.now()) {
      chave = texto(chave).replace(/\D/g, '');
      const n = await um('SELECT * FROM notas_entrada WHERE chave = ?', chave);
      if (!n) throw new ErroNegocio('Nota não encontrada. Abra o XML dela primeiro.', { status: 404, codigo: 'NAO_ENCONTRADA' });
      if (n.status !== 'a_caminho') throw new ErroNegocio(`A nota ${n.numero} já deu entrada no estoque. Ela não entra duas vezes.`, { status: 409, codigo: 'NOTA_JA_LANCADA' });
      const p = JSON.parse(n.pendente || '{}');
      const esperado = new Map((p.itens || []).map((i) => [i.ean, i]));
      let lista = (p.itens || []).map((i) => ({ ean: i.ean, quantidade: i.quantidade, custo_centavos: i.custo }));
      if (Array.isArray(recebidos)) {
        lista = recebidos.map((r) => {
          const e = esperado.get(texto(r.ean));
          if (!e) throw invalido(`O produto ${texto(r.ean)} não está nesta nota.`);
          return { ean: e.ean, quantidade: r.quantidade, custo_centavos: e.custo };
        });
      }
      const { itens, existentes } = await prepararItens(lista);
      const unidades = itens.reduce((s, i) => s + i.quantidade, 0);
      if (!unidades) throw invalido('Nenhuma unidade para dar entrada.');
      const stmts = [
        // Trava: a mesma nota não é recebida duas vezes, nem em dois aparelhos ao mesmo tempo.
        st('INSERT INTO bipes_recebidos (id_cliente, resposta, criado_em) VALUES (?, ?, ?)', 'nota:' + chave, '{}', agora),
        st("UPDATE notas_entrada SET status = 'recebida', recebida_em = ?, recebida_por = ?, unidades = ? WHERE chave = ? AND status = 'a_caminho'", agora, usuario || '', unidades, chave),
        ...comandosEntrada(itens, { numero: n.numero, fornecedor: n.fornecedor, atualizarCusto: p.atualizar_custo !== false, preencherForn: !!p.preencher_fornecedor, usuario, agora }),
      ];
      await executar(stmts);
      const faltou = (p.itens || []).reduce((s, i) => s + i.quantidade, 0) - unidades;
      return { ok: true, chave, numero: n.numero, unidades, faltou, produtos: resultadoProdutos(itens, existentes, p.atualizar_custo !== false) };
    },

    // Nota guardada por engano ou cancelada pelo fornecedor: tira da lista "a caminho" (nada entrou no estoque).
    async descartar(chave) {
      chave = texto(chave).replace(/\D/g, '');
      const r = await st("DELETE FROM notas_entrada WHERE chave = ? AND status = 'a_caminho'", chave).run();
      if (!r.meta.changes) throw new ErroNegocio('Só dá para descartar nota que ainda está a caminho.', { status: 409, codigo: 'NAO_DESCARTAVEL' });
      return { ok: true };
    },
  };
}
