// Entrada de mercadoria pelo XML da NF-e. O navegador lê o XML e manda só o necessário:
// cada produto da nota já ligado a um EAN do nosso estoque, a quantidade em unidades e o custo unitário.
// A nota entra uma vez só (chave de acesso única) e tudo entra num lote: ou entra a nota inteira, ou nada.
import { ErroNegocio, invalido } from './erros.js';

const texto = (v) => String(v ?? '').trim();
const violouUnico = (e) => /UNIQUE constraint failed/i.test(String(e && e.message));

export function criarNotas(db) {
  const st = (sql, ...a) => db.prepare(sql).bind(...a);
  const um = (sql, ...a) => st(sql, ...a).first();
  const todos = async (sql, ...a) => (await st(sql, ...a).all()).results;

  return {
    // Notas já lançadas (mais recentes primeiro) e se uma chave específica já entrou.
    listar: () => todos('SELECT * FROM notas_entrada ORDER BY criado_em DESC LIMIT 60'),
    situacao: async (chave) => ({ lancada: await um('SELECT * FROM notas_entrada WHERE chave = ?', texto(chave)) }),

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

    async lancar(dados, usuario, agora = Date.now()) {
      const chave = texto(dados.chave).replace(/\D/g, '');
      if (chave.length !== 44) throw invalido('Chave de acesso da nota inválida (precisa ter 44 dígitos).');
      const cnpj = texto(dados.cnpj).replace(/\D/g, '');
      const fornecedorNota = texto(dados.fornecedor).slice(0, 80);
      // Nome no sistema (ex.: "Granado/Phebo"), que pode ser diferente da razão social da nota.
      const fornecedorSistema = texto(dados.fornecedor_sistema).replace(/\s+/g, ' ');
      if (fornecedorSistema.length > 80) throw invalido('O nome do fornecedor é longo demais (máximo 80 caracteres).');
      const fornecedor = fornecedorSistema || fornecedorNota;
      const numero = texto(dados.numero).slice(0, 20);
      if (!Array.isArray(dados.itens) || !dados.itens.length) throw invalido('Nenhum produto marcado para dar entrada.');
      if (dados.itens.length > 500) throw invalido('A nota tem produtos demais (máximo 500).');

      // Soma linhas do mesmo produto (a nota pode trazer o mesmo EAN em duas linhas). Custo: média ponderada.
      const porEan = new Map();
      for (const i of dados.itens) {
        const ean = texto(i.ean);
        const q = Math.round(Number(i.quantidade));
        const c = Math.round(Number(i.custo_centavos));
        if (!ean) throw invalido('Há produto sem EAN escolhido.');
        if (!Number.isFinite(q) || q < 1 || q > 100000) throw invalido(`Quantidade inválida para ${ean}.`);
        if (!Number.isFinite(c) || c < 0 || c > 100000000) throw invalido(`Custo inválido para ${ean}.`);
        const a = porEan.get(ean) || { ean, quantidade: 0, total: 0, cprods: new Set() };
        a.quantidade += q;
        a.total += q * c;
        if (i.cprod) a.cprods.add(texto(i.cprod).slice(0, 60));
        porEan.set(ean, a);
      }
      const itens = [...porEan.values()].map((a) => ({ ...a, custo: Math.round(a.total / a.quantidade) }));
      const eans = itens.map((i) => i.ean);
      const existentes = new Map();
      for (let k = 0; k < eans.length; k += 90) {
        const parte = eans.slice(k, k + 90);
        (await todos(`SELECT ean, nome, saldo, preco_custo_centavos, fornecedor FROM produtos WHERE ean IN (${parte.map(() => '?').join(',')})`, ...parte))
          .forEach((p) => existentes.set(p.ean, p));
      }
      const faltam = eans.filter((e) => !existentes.has(e));
      if (faltam.length) throw new ErroNegocio(`Produto não cadastrado: ${faltam.join(', ')}. Cadastre ou escolha outro produto.`, { status: 404, codigo: 'NAO_CADASTRADO' });
      if (await um('SELECT chave FROM notas_entrada WHERE chave = ?', chave)) {
        throw new ErroNegocio(`A nota ${numero || chave} já teve entrada. Ela não entra duas vezes.`, { status: 409, codigo: 'NOTA_JA_LANCADA' });
      }

      const atualizarCusto = dados.atualizar_custo !== false;
      const preencherForn = !!dados.preencher_fornecedor && fornecedor;
      const grupo = `nf-${agora}-${Math.random().toString(36).slice(2, 8)}`;
      const unidades = itens.reduce((s, i) => s + i.quantidade, 0);
      const valor = itens.reduce((s, i) => s + i.total, 0);
      const stmts = [
        // Primeiro registra a nota: se outra pessoa lançar a mesma nota ao mesmo tempo, a chave repetida cancela o lote.
        st('INSERT INTO notas_entrada (chave, numero, fornecedor, cnpj, emitida_em, itens, unidades, valor_centavos, usuario, criado_em) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
          chave, numero, fornecedor, cnpj, texto(dados.emitida_em).slice(0, 30), itens.length, unidades, valor, usuario || '', agora),
      ];
      if (cnpj && fornecedorSistema) {
        stmts.push(st('INSERT INTO nota_fornecedores (cnpj, fornecedor, atualizado_em) VALUES (?, ?, ?) ON CONFLICT (cnpj) DO UPDATE SET fornecedor = excluded.fornecedor, atualizado_em = excluded.atualizado_em',
          cnpj, fornecedorSistema, agora));
      }
      for (const i of itens) {
        stmts.push(st(`UPDATE produtos SET saldo = saldo + ?${atualizarCusto ? ', preco_custo_centavos = ?' : ''}${preencherForn ? ", fornecedor = CASE WHEN fornecedor = '' THEN ? ELSE fornecedor END" : ''} WHERE ean = ?`,
          ...[i.quantidade, ...(atualizarCusto ? [i.custo] : []), ...(preencherForn ? [fornecedor] : []), i.ean]));
        stmts.push(st(`INSERT INTO movimentacoes (produto_ean, produto_nome, tipo, quantidade, saldo_apos, referencia, observacao, usuario, criado_em, grupo)
          SELECT ean, nome, 'entrada', ?, saldo, ?, ?, ?, ?, ? FROM produtos WHERE ean = ?`, i.quantidade, `NF ${numero}`.trim(), `Nota de ${fornecedor || cnpj}`.slice(0, 120), usuario || '', agora, grupo, i.ean));
        if (cnpj) for (const cp of i.cprods) {
          stmts.push(st('INSERT INTO nota_vinculos (chave, ean, criado_em) VALUES (?, ?, ?) ON CONFLICT (chave) DO UPDATE SET ean = excluded.ean, criado_em = excluded.criado_em', `${cnpj}|${cp}`, i.ean, agora));
        }
      }
      try {
        await db.batch(stmts);
      } catch (e) {
        if (violouUnico(e)) throw new ErroNegocio('Essa nota acabou de ter entrada em outro aparelho.', { status: 409, codigo: 'NOTA_JA_LANCADA' });
        throw e;
      }
      return {
        ok: true, chave, numero, itens: itens.length, unidades, valor_centavos: valor,
        produtos: itens.map((i) => {
          const p = existentes.get(i.ean);
          return { ean: i.ean, nome: p.nome, quantidade: i.quantidade, saldo: p.saldo + i.quantidade, custo_antes: p.preco_custo_centavos, custo_novo: atualizarCusto ? i.custo : p.preco_custo_centavos };
        }),
      };
    },
  };
}
