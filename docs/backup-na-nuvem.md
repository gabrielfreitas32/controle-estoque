# Backup automático na nuvem

O banco de dados (`backend/data/estoque.db`) tem todo o estoque, o histórico e os usuários. Se o computador quebrar, é isso que precisa estar a salvo.

## Como funciona

- Ao ligar, e depois a cada 30 minutos, o servidor confere se já passou o intervalo desde a última cópia (padrão: **24 horas**).
- Se passou, cria uma cópia do banco na pasta escolhida, **confere se a cópia está íntegra** e só então a guarda.
- Ficam guardadas as **30 cópias mais recentes** (cerca de 30 dias). As mais antigas são apagadas sozinhas.
- Se a pasta for sincronizada com Google Drive, OneDrive ou Dropbox, a cópia vai para a nuvem sem você fazer nada.
- Se a pasta estiver indisponível, o sistema **não para**: mostra o aviso "Backup automático falhou" na janela do servidor e tenta de novo depois.

## Como ligar (uma vez só)

1. No computador do servidor, instale e entre no aplicativo de sincronização da nuvem, usando a conta da **empresa** (de preferência com verificação em duas etapas):
   Google Drive para computador, OneDrive (já vem no Windows) ou Dropbox.
2. Dentro dele, crie uma pasta, por exemplo `Backup Estoque`. **Não compartilhe essa pasta**: o banco tem custos, histórico e as senhas (criptografadas) dos usuários.
3. Na pasta `backend`, abra o arquivo `.env` (se não existir, copie o `.env.example` e renomeie para `.env`) e acrescente a linha com o caminho da sua pasta:

   ```
   BACKUP_PASTA=C:\Users\SeuNome\Google Drive\Backup Estoque
   ```

   Opcional: `BACKUP_HORAS=24` (de quantas em quantas horas fazer uma cópia nova).
4. Feche a janela do servidor (`iniciar.bat`) e abra de novo. Devem aparecer duas mensagens:
   `Backup automático ligado: ...` e `Backup criado: ... (N produtos)`.
5. Confira se o arquivo `estoque-AAAA-MM-DD-HHMM.db` apareceu na pasta e também no site da nuvem.

Para fazer uma cópia na hora, com o servidor ligado ou desligado: na pasta `backend`, `npm run backup`.

## Como restaurar

Use quando o banco estragar ou o computador for trocado.

1. Feche a janela do servidor (`iniciar.bat`).
2. Na pasta `backend\data`, renomeie `estoque.db` para `estoque-antes-da-restauracao.db`. Apague `estoque.db-wal` e `estoque.db-shm`, se existirem.
3. Copie para `backend\data` o backup que você quer (o mais recente, em geral) e renomeie para `estoque.db`.
4. Abra o `iniciar.bat`.

Tudo o que foi bipado **depois** da data do backup escolhido não estará nele. Por isso o sistema faz uma cópia por dia.

## Cuidados

- O computador do servidor precisa ficar ligado ao menos uma vez por dia. Se ficar desligado vários dias, a primeira vez que ligar já faz uma cópia.
- Uma vez por mês, copie um backup também para um pen drive ou HD externo, guardado em outro lugar.
- Teste a restauração uma vez (em outro computador ou pasta), para saber que o passo a passo funciona antes de precisar dele.
