# 📦 Controle de Estoque por EAN

Sistema web de controle interno de estoque para e-commerce. Cada produto é identificado pelo **EAN**, e as entradas e saídas são feitas **bipando** o código de barras. A baixa acontece na hora do envio, e o inventário deixa de ser uma tarefa gigante.

O sistema roda num computador da empresa (servidor) e os demais computadores e celulares acessam pelo navegador, na rede Wi-Fi local, todos vendo o mesmo estoque. **Sem custo de hospedagem e sem dependências externas.**

## Problema

Fazer balanço ou inventário completo do estoque demanda muito tempo e atrapalha a operação. Além disso, o mesmo produto é vendido avulso e em kits (ex.: shampoo, condicionador e máscara), o que dificulta saber o saldo real de cada item.

## Funcionalidades

- **Bipar:** entrada e saída por EAN, com som de confirmação/erro, referência opcional (pedido ou conta) e bloqueio de saída sem saldo. Bipes rápidos em sequência são processados em ordem, sem perder nenhum.
- **Kits virtuais:** o kit não tem saldo próprio; a saída do kit dá baixa em cada componente, tudo ou nada (montagem só na hora do envio).
- **Estoque:** busca, localização, estoque mínimo, alertas de estoque baixo/zerado, kits possíveis e exportação em CSV.
- **Histórico:** toda movimentação registrada com data, produto, quantidade, saldo após, referência e **usuário**.
- **Usuários e senhas pela tela:** o administrador cria usuários, redefine senhas e desativa acessos; cada usuário troca a própria senha. Campos de senha têm o botão Mostrar/Ocultar. Senhas com no mínimo 8 caracteres.
- **Preço de custo e valor do estoque:** cada produto tem custo; a tela Estoque mostra o valor total a preço de custo (somente administrador).
- **Inventário rápido:** contagem por bipagem, comparação com o sistema e aplicação de ajustes.
- **Login e perfis:** `admin` (tudo) e `operador` (bipar e consultar). As permissões são validadas no servidor.

## Telas

Capturas reais do sistema com dados de demonstração (produtos e marcas fictícios).

| Bipar (entrada e saída) | Estoque e kits |
|---|---|
| ![Bipar](docs/img/02-bipar-saida.png) | ![Estoque](docs/img/06-estoque.png) |

| Cadastro | Histórico |
|---|---|
| ![Cadastro](docs/img/08-cadastro.png) | ![Histórico](docs/img/09-historico.png) |

| Inventário | No celular |
|---|---|
| ![Inventário](docs/img/10-inventario.png) | ![Celular](docs/img/11-celular-bipar.png) |

## Tecnologias

- **Front-end:** HTML, CSS e JavaScript puro.
- **Back-end:** Node.js (22.13 ou superior) usando apenas módulos nativos: `http`, `crypto` e `node:sqlite`. **Não precisa de `npm install`.**
- **Banco de dados:** SQLite (um único arquivo).
- **Segurança:** senhas com scrypt, login por token JWT (HS256), bloqueio após tentativas erradas, validação de todos os dados no servidor.

## Como rodar

1. Instale o [Node.js](https://nodejs.org) (versão LTS, 22.13 ou superior).
2. Abra o terminal na pasta `backend`.
3. Crie o administrador (troque a senha) e inicie o servidor:
   ```bash
   npm run criar-usuario -- admin SUA-SENHA admin
   npm start
   ```
4. O terminal mostra os endereços de acesso. No próprio computador use `http://localhost:3000`; nos outros aparelhos da rede, o endereço "Na rede da empresa" (ex.: `http://192.168.0.10:3000`).
5. Crie os demais usuários quando quiser:
   ```bash
   npm run criar-usuario -- maria SENHA-DA-MARIA operador
   ```

Veja o passo a passo completo para Windows (firewall, IP fixo, início automático com o computador e backup automático) em [docs/implantacao.md](docs/implantacao.md).
Para ler códigos com a câmera do celular (HTTPS na rede interna), veja [docs/https-celular.md](docs/https-celular.md).

## Testes

```bash
cd backend
npm test
```

Cobrem as regras de negócio (saldo, kits tudo ou nada, unicidade, inventário), a autenticação, as permissões por perfil, o bloqueio de logins errados e a proteção contra acesso a arquivos fora do front-end.

## Estrutura do projeto

```
controle-estoque/
├── frontend/
│   ├── index.html
│   ├── css/style.css
│   └── js/            # api, dados, bipar, estoque, cadastro, histórico, inventário, main...
├── backend/
│   ├── src/
│   │   ├── server.js    # ponto de entrada
│   │   ├── app.js       # rotas, autenticação e permissões
│   │   ├── estoque.js   # regras de negócio
│   │   ├── usuarios.js  # usuários e perfis
│   │   ├── auth.js      # senha (scrypt) e token (JWT)
│   │   ├── db.js        # SQLite, tabelas e transações
│   │   ├── http.js      # roteador, JSON e arquivos estáticos
│   │   ├── config.js    # variáveis de ambiente
│   │   └── errors.js
│   ├── scripts/         # criar-usuario.js, backup.js
│   ├── tests/
│   ├── .env.example
│   └── package.json
└── docs/                # requisitos, modelo de dados, implantação
```

## API

Todas as rotas (exceto login e `/api/saude`) exigem o cabeçalho `Authorization: Bearer <token>`.

| Método e rota | Perfil | Descrição |
|---|---|---|
| `POST /api/auth/login` | público | entrar (devolve o token) |
| `GET /api/auth/eu` | todos | dados do usuário logado |
| `GET /api/produtos` | todos | listar produtos (custo e valor em estoque só para admin) |
| `POST /api/auth/senha` | todos | o usuário troca a própria senha (informa a atual) |
| `PUT /api/usuarios/:id/senha` | admin | redefine a senha de outro usuário |
| `GET /api/ranking?periodo=hoje|semana|mes` | todos | ranking de saídas do período (custo só para admin) |
| `PUT /api/usuarios/:id/ativo` | admin | ativa ou desativa um usuário (nunca o último admin) |
| `GET /estoque-ca.crt` | público | baixa o certificado da autoridade local para instalar no celular (HTTPS) |
| `POST /api/movimentacoes/:id/estorno` | admin | estorna uma entrada/saída (corpo: `{motivo}`); kit é estornado por inteiro |
| `GET /api/resumo` | todos | totais do estoque; valor em R$ a preço de custo só para admin |
| `POST /api/produtos` | admin | criar produto |
| `PUT /api/produtos/:ean` | admin | editar produto (alterar saldo gera ajuste) |
| `DELETE /api/produtos/:ean` | admin | excluir (bloqueado se estiver em kit) |
| `GET /api/kits` | todos | listar kits |
| `POST /api/kits` | admin | criar kit |
| `DELETE /api/kits/:codigo` | admin | excluir kit |
| `POST /api/movimentacoes` | todos | entrada/saída de produto ou saída de kit |
| `GET /api/movimentacoes` | todos | histórico (`?limite=` e `?busca=`) |
| `POST /api/inventario` | admin | aplicar contagem |
| `GET /api/usuarios`, `POST /api/usuarios` | admin | listar e criar usuários |

## Limitações atuais

- Por padrão a conexão usa HTTP (sem criptografia) dentro da rede da empresa; a porta HTTPS opcional protege a senha (docs/https-celular.md). Use uma rede Wi-Fi protegida e senhas fortes. Para acesso pela internet seria preciso HTTPS.
- O computador servidor precisa estar ligado durante o uso, e o backup automático grava cópias diárias (pasta configurável em `BACKUP_DIR`), e vale guardá-las em uma pasta sincronizada com a nuvem.
- Não há tela para gerenciar usuários (criação pelo terminal ou pela API).
- Sem integração com marketplaces (decisão do projeto: controle apenas interno).

## Roadmap

- [x] Backend com banco de dados compartilhado, login e perfis
- [ ] Tela de gerenciamento de usuários
- [ ] Relatórios (giro, produtos parados, valor em estoque)
- [x] HTTPS na rede local e leitura por câmera (docs/https-celular.md)
- [ ] Migração opcional para PostgreSQL / hospedagem em nuvem
- [ ] Impressão de etiquetas

## Publicar no GitHub

```bash
git add .
git commit -m "feat: backend com login, perfis e banco SQLite"
git push
```

> **Atenção:** o GitHub Pages hospeda apenas arquivos estáticos e não executa o servidor Node. Esta versão precisa rodar em um computador com Node.js; o antigo site do GitHub Pages (versão sem servidor) deixa de funcionar porque a página inicial agora fica em `frontend/`.

## Licença

MIT. Veja o arquivo [LICENSE](LICENSE).
