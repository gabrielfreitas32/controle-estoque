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

-- Conferência de pedidos: pedidos importados do UpSeller (só o necessário: nada de nome ou endereço do comprador).
CREATE TABLE IF NOT EXISTS pedidos (
  id            TEXT PRIMARY KEY,            -- nº do pedido na plataforma (Shopee, TikTok, Mercado Livre)
  rastreio      TEXT NOT NULL DEFAULT '',     -- código de barras da etiqueta
  plataforma    TEXT NOT NULL DEFAULT '',
  loja          TEXT NOT NULL DEFAULT '',
  prazo         TEXT NOT NULL DEFAULT '',
  nota          TEXT NOT NULL DEFAULT '',     -- observação do comprador
  status        TEXT NOT NULL DEFAULT 'pendente' CHECK (status IN ('pendente','conferido')),
  importado_em  INTEGER NOT NULL,
  conferido_em  INTEGER,
  conferido_por TEXT
);
CREATE INDEX IF NOT EXISTS idx_ped_rastreio ON pedidos (rastreio);
CREATE INDEX IF NOT EXISTS idx_ped_status ON pedidos (status);

CREATE TABLE IF NOT EXISTS pedido_itens (
  pedido_id  TEXT NOT NULL REFERENCES pedidos (id) ON DELETE CASCADE,
  linha      INTEGER NOT NULL,
  sku        TEXT NOT NULL DEFAULT '',        -- SKU do anúncio
  anuncio    TEXT NOT NULL DEFAULT '',
  variacao   TEXT NOT NULL DEFAULT '',
  quantidade INTEGER NOT NULL CHECK (quantidade > 0),
  PRIMARY KEY (pedido_id, linha)
);

-- O que cada SKU de anúncio é no estoque: um produto (×quantidade), um kit, ou "não controlar" (decantes, amostras).
CREATE TABLE IF NOT EXISTS vinculos (
  chave      TEXT PRIMARY KEY COLLATE NOCASE,  -- "SKU" (qualquer variação) ou "SKU|variação"
  tipo       TEXT NOT NULL CHECK (tipo IN ('produto','kit','ignorar')),
  alvo       TEXT NOT NULL DEFAULT '',
  quantidade INTEGER NOT NULL DEFAULT 1 CHECK (quantidade > 0),
  criado_por TEXT NOT NULL DEFAULT '',
  criado_em  INTEGER NOT NULL
);

-- Entrada de mercadoria pelo XML da NF-e: cada nota entra uma vez só (a chave de acesso é única).
CREATE TABLE IF NOT EXISTS notas_entrada (
  chave       TEXT PRIMARY KEY,               -- chave de acesso da NF-e (44 dígitos)
  numero      TEXT NOT NULL DEFAULT '',
  fornecedor  TEXT NOT NULL DEFAULT '',
  cnpj        TEXT NOT NULL DEFAULT '',
  emitida_em  TEXT NOT NULL DEFAULT '',
  itens       INTEGER NOT NULL DEFAULT 0,
  unidades    INTEGER NOT NULL DEFAULT 0,
  valor_centavos INTEGER NOT NULL DEFAULT 0,
  usuario     TEXT NOT NULL DEFAULT '',
  criado_em   INTEGER NOT NULL,
  status      TEXT NOT NULL DEFAULT 'recebida',  -- a_caminho (nota chegou, caixa não), recebida, registrada (já tinha entrado)
  pendente    TEXT NOT NULL DEFAULT '',          -- itens da nota a caminho (JSON), até a caixa chegar
  recebida_em INTEGER,
  recebida_por TEXT NOT NULL DEFAULT ''
);

-- Código do produto no fornecedor (CNPJ + código da nota) -> EAN do nosso estoque, para a próxima nota já vir certa.
CREATE TABLE IF NOT EXISTS nota_vinculos (
  chave     TEXT PRIMARY KEY,                 -- "CNPJ|código do produto na nota"
  ean       TEXT NOT NULL,
  criado_em INTEGER NOT NULL
);

-- Produtos que zeraram: lembrete para pausar os anúncios e, quando voltar a ter estoque, para reativar.
CREATE TABLE IF NOT EXISTS alertas_zerados (
  ean         TEXT PRIMARY KEY,
  zerou_em    INTEGER NOT NULL,
  pausado_em  INTEGER,                        -- alguém marcou "já pausei os anúncios"
  pausado_por TEXT NOT NULL DEFAULT '',
  voltou_em   INTEGER                         -- voltou a ter estoque depois de pausado: falta reativar
);

-- CNPJ do emitente da nota -> nome do fornecedor usado no sistema (ex.: PONTELAND DISTRIBUICAO SA -> Granado/Phebo).
CREATE TABLE IF NOT EXISTS nota_fornecedores (
  cnpj          TEXT PRIMARY KEY,
  fornecedor    TEXT NOT NULL,
  atualizado_em INTEGER NOT NULL
);

-- Configurações compartilhadas por todos os aparelhos (ex.: tabela de taxas dos marketplaces da tela Preços).
CREATE TABLE IF NOT EXISTS configuracoes (
  chave         TEXT PRIMARY KEY,
  valor         TEXT NOT NULL,              -- JSON
  usuario       TEXT NOT NULL DEFAULT '',
  atualizado_em INTEGER NOT NULL
);
