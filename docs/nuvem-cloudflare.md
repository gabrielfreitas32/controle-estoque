# Colocar o Controle de Estoque na nuvem (Cloudflare)

Depois destes passos o sistema abre de qualquer lugar, pelo endereço `https://controle-estoque.SUA-CONTA.workers.dev`,
sem depender do computador da empresa ligado. Custo: zero (plano gratuito da Cloudflare, sem cartão).

- **Telas:** as mesmas de hoje (pasta `frontend`).
- **Servidor:** a pasta `nuvem` (mesmas regras do servidor do computador, adaptadas para a Cloudflare).
- **Banco:** Cloudflare D1 (SQLite na nuvem). HTTPS automático: a câmera do iPhone funciona sem certificado.

## Jeito fácil: dois cliques

1. Faça no **fim do dia, sem ninguém bipando**.
2. Na pasta do projeto, dê **dois cliques em `publicar-na-nuvem.bat`**.
3. Na primeira vez ele instala a ferramenta da Cloudflare (1 a 3 minutos).
4. O navegador abre: entre na sua conta da Cloudflare e clique em **Allow**. Volte para a janela preta.
5. Ele pergunta o nome do administrador (Enter = gabriel) e a **senha nova** para a nuvem.
6. Se perguntar um subdomínio, digite um nome curto (ex.: `estoque-gabriel`).
7. No fim aparece **PRONTO** e o endereço (termina em `.workers.dev`).

Se algo der errado, a janela mostra **PAROU AQUI**: tire um print e mande para o Claude.
Pode abrir o arquivo de novo depois: ele pula o que já foi feito.

## Jeito manual (os mesmos passos, comando por comando)

Use o terminal do VS Code com **Prompt de Comando** (no PowerShell o `npx` pode ser bloqueado no Windows):
no terminal, clique na setinha ao lado do **+** e escolha **Command Prompt**.

## 1. Instalar a ferramenta da Cloudflare e entrar na conta

```
cd nuvem
npm install
npx wrangler login
```

O navegador abre: entre com a sua conta da Cloudflare e clique em **Allow**.

## 2. Criar o banco na nuvem

```
npx wrangler d1 create estoque
```

A resposta mostra um `database_id` (um código longo). Abra `nuvem/wrangler.toml` e troque
`COLE_AQUI_O_ID_DO_BANCO` por esse código. (Se o wrangler perguntar se pode adicionar sozinho ao arquivo, responda que sim.)

Depois crie as tabelas:

```
npx wrangler d1 execute estoque --remote --file=schema.sql
```

## 3. Copiar os dados do computador para a nuvem

Faça isto **no fim do dia, sem ninguém bipando**: o que for bipado no servidor do computador depois da cópia não vai para a nuvem.

```
node scripts/exportar-para-nuvem.js --admin gabriel --senha "UmaSenhaNovaForte"
npx wrangler d1 execute estoque --remote --file=dados-migracao.sql
```

- Vão produtos, kits, histórico completo e a contagem de inventário em andamento.
- **Senhas:** o administrador informado recebe a senha nova. Os outros usuários entram depois que você redefinir a senha deles (tela **Usuários > Redefinir senha**).
- O arquivo `dados-migracao.sql` tem os seus dados: ele está no `.gitignore` e **não deve ir para o GitHub**. Pode apagar depois.

## 4. Publicar

```
npx wrangler deploy
```

A resposta mostra o endereço do sistema (`https://controle-estoque....workers.dev`).

Agora crie a chave secreta do login (só uma vez). Gere um valor aleatório:

```
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
```

Copie o resultado e cole quando este comando pedir:

```
npx wrangler secret put JWT_SECRET
```

## 5. Usar

1. Abra o endereço no computador e entre com o administrador e a senha nova.
2. Em **Usuários**, redefina a senha de cada operador.
3. No iPhone: abra o endereço no Safari, toque em **Compartilhar > Adicionar à Tela de Início**. Vira um app, em tela cheia.
4. Quando tudo estiver certo, desligue o servidor do computador (`parar-estoque.bat`) para ninguém bipar no lugar errado.
   **Não use os dois ao mesmo tempo:** os dados ficariam divididos.

## Publicar sozinho a cada push no GitHub (opcional)

No painel da Cloudflare: **Workers & Pages > controle-estoque > Settings > Build > Connect** e escolha o
repositório `controle-estoque`. Em **Root directory** coloque `nuvem`. A partir daí, cada push na branch `main`
publica a versão nova. (O código não tem senha nem chave: a JWT_SECRET fica guardada só na Cloudflare.)

## Backup

- **Automático (Time Travel):** a Cloudflare guarda 7 dias de histórico do banco no plano gratuito.
  Para voltar o banco a um momento anterior (sobrescreve o banco atual, use com cuidado):
  `npx wrangler d1 time-travel restore estoque --timestamp=2026-10-20T18:00:00-03:00`
- **Cópia semanal no OneDrive** (recomendado):
  `npx wrangler d1 export estoque --remote --output="C:\Users\gabri\OneDrive\Backup Estoque\nuvem-AAAA-MM-DD.sql"`

## Limites do plano gratuito (sobra muito para a empresa)

| Recurso | Limite por dia |
|---|---|
| Acessos ao sistema | 100 mil |
| Leituras no banco | 5 milhões de linhas |
| Gravações no banco | 100 mil linhas |
| Espaço do banco | 5 GB no total |

Se algum dia passar do limite, o sistema para até a meia-noite (horário UTC, 21h em Brasília) e volta sozinho. Nada é cobrado.

## Testes da versão em nuvem

```
cd nuvem
npm test
```
