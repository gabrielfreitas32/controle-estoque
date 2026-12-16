// Gerado a partir do schema.sql (tabelas criadas depois da primeira versão). Usado por garantirEsquema().
export const ESQUEMA_PEDIDOS = [
  `CREATE TABLE IF NOT EXISTS pedidos ( id TEXT PRIMARY KEY, rastreio TEXT NOT NULL DEFAULT '', plataforma TEXT NOT NULL DEFAULT '', loja TEXT NOT NULL DEFAULT '', prazo TEXT NOT NULL DEFAULT '', nota TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'pendente' CHECK (status IN ('pendente','conferido')), importado_em INTEGER NOT NULL, conferido_em INTEGER, conferido_por TEXT )`,
  `CREATE INDEX IF NOT EXISTS idx_ped_rastreio ON pedidos (rastreio)`,
  `CREATE INDEX IF NOT EXISTS idx_ped_status ON pedidos (status)`,
  `CREATE TABLE IF NOT EXISTS pedido_itens ( pedido_id TEXT NOT NULL REFERENCES pedidos (id) ON DELETE CASCADE, linha INTEGER NOT NULL, sku TEXT NOT NULL DEFAULT '', anuncio TEXT NOT NULL DEFAULT '', variacao TEXT NOT NULL DEFAULT '', quantidade INTEGER NOT NULL CHECK (quantidade > 0), PRIMARY KEY (pedido_id, linha) )`,
  `CREATE TABLE IF NOT EXISTS vinculos ( chave TEXT PRIMARY KEY COLLATE NOCASE, tipo TEXT NOT NULL CHECK (tipo IN ('produto','kit','ignorar')), alvo TEXT NOT NULL DEFAULT '', quantidade INTEGER NOT NULL DEFAULT 1 CHECK (quantidade > 0), criado_por TEXT NOT NULL DEFAULT '', criado_em INTEGER NOT NULL )`,
  `CREATE TABLE IF NOT EXISTS notas_entrada ( chave TEXT PRIMARY KEY, numero TEXT NOT NULL DEFAULT '', fornecedor TEXT NOT NULL DEFAULT '', cnpj TEXT NOT NULL DEFAULT '', emitida_em TEXT NOT NULL DEFAULT '', itens INTEGER NOT NULL DEFAULT 0, unidades INTEGER NOT NULL DEFAULT 0, valor_centavos INTEGER NOT NULL DEFAULT 0, usuario TEXT NOT NULL DEFAULT '', criado_em INTEGER NOT NULL, status TEXT NOT NULL DEFAULT 'recebida', pendente TEXT NOT NULL DEFAULT '', recebida_em INTEGER, recebida_por TEXT NOT NULL DEFAULT '' )`,
  `CREATE TABLE IF NOT EXISTS nota_vinculos ( chave TEXT PRIMARY KEY, ean TEXT NOT NULL, criado_em INTEGER NOT NULL )`,
  `CREATE TABLE IF NOT EXISTS alertas_zerados ( ean TEXT PRIMARY KEY, zerou_em INTEGER NOT NULL, pausado_em INTEGER, pausado_por TEXT NOT NULL DEFAULT '', voltou_em INTEGER )`,
  `CREATE TABLE IF NOT EXISTS nota_fornecedores ( cnpj TEXT PRIMARY KEY, fornecedor TEXT NOT NULL, atualizado_em INTEGER NOT NULL )`,
  `CREATE TABLE IF NOT EXISTS configuracoes ( chave TEXT PRIMARY KEY, valor TEXT NOT NULL, usuario TEXT NOT NULL DEFAULT '', atualizado_em INTEGER NOT NULL )`,
];
