-- Banco do Controle de Estoque na nuvem (Cloudflare D1, compatível com SQLite).
-- Rodar uma vez: npx wrangler d1 execute estoque --remote --file=schema.sql

CREATE TABLE IF NOT EXISTS produtos (
  ean            TEXT PRIMARY KEY,
  nome           TEXT NOT NULL,
  sku            TEXT UNIQUE COLLATE NOCASE,
  localizacao    TEXT NOT NULL DEFAULT '',
  estoque_minimo INTEGER NOT NULL DEFAULT 0 CHECK (estoque_minimo >= 0),
  saldo          INTEGER NOT NULL DEFAULT 0 CHECK (saldo >= 0),
  preco_custo_centavos INTEGER NOT NULL DEFAULT 0 CHECK (preco_custo_centavos >= 0),
  criado_em      INTEGER NOT NULL,
  fornecedor     TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS kits (
  codigo    TEXT PRIMARY KEY,
  nome      TEXT NOT NULL,
  criado_em INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS kit_itens (
  kit_codigo  TEXT NOT NULL REFERENCES kits (codigo) ON DELETE CASCADE,
  produto_ean TEXT NOT NULL REFERENCES produtos (ean),
  quantidade  INTEGER NOT NULL CHECK (quantidade > 0),
  PRIMARY KEY (kit_codigo, produto_ean)
);

CREATE TABLE IF NOT EXISTS movimentacoes (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  produto_ean  TEXT NOT NULL,
  produto_nome TEXT NOT NULL,
  tipo         TEXT NOT NULL CHECK (tipo IN ('entrada','saida','ajuste','inventario')),
  quantidade   INTEGER NOT NULL,
  saldo_apos   INTEGER NOT NULL,
  referencia   TEXT NOT NULL DEFAULT '',
  observacao   TEXT NOT NULL DEFAULT '',
  usuario      TEXT NOT NULL DEFAULT '',
  criado_em    INTEGER NOT NULL,
  grupo        TEXT,
  estorno_de   INTEGER,
  estornado_por INTEGER
);
CREATE INDEX IF NOT EXISTS idx_mov_ean ON movimentacoes (produto_ean);
CREATE INDEX IF NOT EXISTS idx_mov_criado ON movimentacoes (criado_em);
CREATE INDEX IF NOT EXISTS idx_mov_grupo ON movimentacoes (grupo);

CREATE TABLE IF NOT EXISTS contagem_inventario (
  produto_ean   TEXT PRIMARY KEY REFERENCES produtos (ean) ON DELETE CASCADE,
  quantidade    INTEGER NOT NULL CHECK (quantidade >= 0),
  usuario       TEXT NOT NULL DEFAULT '',
  atualizado_em INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS bipes_recebidos (
  id_cliente TEXT PRIMARY KEY,
  resposta   TEXT NOT NULL,
  criado_em  INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS usuarios (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  nome       TEXT NOT NULL UNIQUE COLLATE NOCASE,
  senha_hash TEXT NOT NULL,
  perfil     TEXT NOT NULL CHECK (perfil IN ('admin','operador')),
  ativo      INTEGER NOT NULL DEFAULT 1,
  criado_em  INTEGER NOT NULL
);

-- Tentativas de login erradas (bloqueio de 15 minutos após 5 erros)
CREATE TABLE IF NOT EXISTS tentativas_login (
  chave         TEXT PRIMARY KEY,
  n             INTEGER NOT NULL,
  janela        INTEGER NOT NULL,
  bloqueado_ate INTEGER NOT NULL
);
