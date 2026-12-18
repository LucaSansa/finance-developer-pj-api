# Finance Developer PJ API

## Visão geral

API REST para apoiar o controle financeiro de profissionais que atuam como pessoa jurídica (PJ). O projeto reúne dados de faturamento, custos operacionais e despesas pessoais em fechamentos mensais, com autenticação de usuários e geração assíncrona de relatórios. A interface web está disponível no [Finance PJ Frontend](https://github.com/LucaSansa/finance-developer-pj-api-front).

## Objetivos

- Centralizar informações financeiras PJ e pessoais por período mensal.
- Calcular valores derivados do faturamento, como impostos sobre notas.
- Permitir que cada usuário consulte e altere somente os próprios dados.
- Gerar relatórios PDF e CSV sem manter a requisição HTTP aberta durante o processamento.

## Funcionalidades implementadas

- Cadastro de usuário com validação de e-mail e CNPJ e confirmação por e-mail; o perfil permite informar um percentual de imposto.
- Autenticação com access token JWT e refresh token em cookie `HttpOnly`, além de logout e renovação de tokens.
- Recuperação de senha, alteração de senha e solicitação/confirmação de alteração de e-mail.
- Consulta e atualização do perfil autenticado.
- Criação, consulta paginada com filtros de data, atualização e exclusão de fechamentos mensais.
- Registro e atualização dos dados operacionais do PJ, incluindo notas fiscais e cálculo do imposto total.
- Registro, atualização e exclusão de despesas pessoais associadas a um fechamento; consulta dos tipos de despesa disponíveis.
- Solicitação assíncrona de relatórios PDF ou CSV, consulta do estado e download do arquivo enquanto disponível.

`Invoice` faz parte do modelo de dados e as notas são incluídas nos dados operacionais do fechamento. Não há endpoints independentes de CRUD de faturas. Os módulos `email` e `invoice` também não oferecem recursos HTTP de gerenciamento próprios.

## Tecnologias

| Tecnologia | Papel no projeto |
| --- | --- |
| Node.js 20 | Runtime da API e do worker; versão usada pela imagem Docker e pelo workflow de CI. |
| TypeScript | Linguagem da aplicação. |
| NestJS 11 | Framework HTTP, módulos, injeção de dependências e composição dos serviços. |
| PostgreSQL 15 | Persistência relacional. |
| TypeORM | Entidades, repositórios, transações e execução de migrations. |
| Passport, `passport-jwt` e `@nestjs/jwt` | Estratégias e emissão/validação dos tokens JWT. |
| `bcrypt` | Hash e comparação de senhas. |
| `class-validator` e `class-transformer` | Validação e transformação dos DTOs recebidos pela API. |
| Nodemailer | Envio de mensagens de confirmação, recuperação e alteração de e-mail. |
| RabbitMQ (`amqplib`) | Fila de trabalho para a geração de relatórios. |
| PDFKit e `csv-stringify` | Geração de arquivos PDF e CSV. |
| Swagger | Documentação interativa em `/docs` quando `NODE_ENV=development`. |
| Jest e Supertest | Testes unitários e de integração HTTP. |
| Docker Compose, Mailpit e pgAdmin | Ambiente local com serviços auxiliares para e-mail e banco. |

## Organização e conceitos aplicados

- **Módulos por domínio:** `user`, `auth`, `monthly-closing`, `operacional-pj`, `personal-expenses` e `reports` mantêm seus controladores, serviços, DTOs e entidades próximos. `AppModule` reúne esses módulos.
- **Separação de responsabilidades e injeção de dependências:** controllers definem a interface HTTP, serviços concentram os fluxos de negócio, entidades representam dados persistidos e o TypeORM fornece a camada de persistência. Há repositórios específicos em alguns domínios; outros serviços injetam diretamente os repositórios do TypeORM. A estrutura não impõe uma camada de repositório uniforme a todo o código.
- **Transações:** criação, atualização e exclusão de fechamentos coordenam alterações relacionadas com `QueryRunner` e transações para preservar a consistência entre fechamento, dados operacionais, notas e despesas.
- **Validação de entrada:** um `ValidationPipe` global transforma os valores recebidos e aplica `whitelist`; os DTOs usam regras de `class-validator`, incluindo formato de data, paginação, percentuais e campos obrigatórios.
- **Autenticação e proteção de dados:** rotas privadas usam guards JWT. O refresh token é enviado em cookie `HttpOnly`; seu hash é armazenado para rotação e invalidação. Senhas são armazenadas com bcrypt e os serviços restringem operações aos registros pertencentes ao usuário autenticado.
- **Tratamento de erros:** os serviços lançam exceções NestJS específicas, como `BadRequestException`, `UnauthorizedException`, `ConflictException` e `NotFoundException`, convertidas em respostas HTTP pelo framework.
- **Processamento assíncrono:** pedidos de relatório são persistidos no banco e publicados em uma fila RabbitMQ por um worker separado. O worker consome um pedido por vez, atualiza seu estado e grava o arquivo em armazenamento local compartilhado pelos containers.
- **Persistência controlada por migrations:** `synchronize` está desativado; a inicialização da API executa as migrations configuradas, incluindo a criação do esquema inicial.

Essa organização aplica separação de responsabilidades e injeção de dependências, sem afirmar conformidade integral com os princípios SOLID: os serviços ainda dependem de classes concretas e de recursos do TypeORM.

## Pré-requisitos

- Git.
- Docker Engine e Docker Compose (plugin `docker compose`).
- Portas `3000`, `5432`, `5050`, `1025`, `8025`, `5672` e `15672` livres para todos os serviços locais.

O fluxo documentado abaixo usa Docker Compose. O container da API instala as dependências com `npm ci` e compila o projeto durante a construção da imagem.

## Configuração e execução local

### 1. Obtenha o código e configure o ambiente

Clone o repositório e entre na pasta do projeto:

```bash
git clone https://github.com/LucaSansa/finance-developer-pj-api.git
cd finance-developer-pj-api
```

Crie `.env` na raiz do repositório com as variáveis abaixo:

```env
NODE_ENV=development
PORT=3000
FRONTEND_URL=http://localhost:5173

POSTGRES_HOST=db
POSTGRES_PORT=5432
POSTGRES_USER=finance
POSTGRES_PASSWORD=finance
POSTGRES_DB=finance_developer_pj

JWT_ACCESS_SECRET=defina-um-segredo-aleatorio-forte
JWT_ACCESS_EXPIRES_IN=15m
JWT_REFRESH_SECRET=defina-outro-segredo-aleatorio-forte
JWT_REFRESH_EXPIRES_IN=1d

MAIL_HOST=mailpit
MAIL_PORT=1025
MAIL_SECURE=false
MAIL_USER=
MAIL_PASSWORD=
MAIL_FROM=no-reply@example.local

RABBITMQ_USER=finance
RABBITMQ_PASSWORD=finance
RABBITMQ_HOST=rabbitmq
RABBITMQ_PORT=5672
REPORTS_DIR=/var/app/reports
```

`db`, `mailpit` e `rabbitmq` são nomes de serviços acessíveis dentro da rede do Compose. As credenciais acima são apenas para desenvolvimento local. Gere segredos JWT próprios e diferentes; não use os valores de exemplo em outros ambientes. O `.env` é ignorado pelo Git.

`FRONTEND_URL` é usado nos links enviados por e-mail. O CORS configurado em [src/main.ts](./src/main.ts) permite `http://localhost:5173` e `https://app.financepj.com.br` em desenvolvimento; fora desse ambiente, permite apenas `https://app.financepj.com.br`. Alterar `FRONTEND_URL` não altera a lista de origens do CORS.

### 2. Inicie os serviços

Para iniciar a aplicação e os serviços:

```bash
docker compose up --build
```

O Compose constrói a imagem, instala as dependências com `npm ci` e inicia PostgreSQL, pgAdmin, Mailpit, RabbitMQ, API e `report-worker`. A API roda em modo de desenvolvimento com observação de alterações. Durante a inicialização, ela executa as migrations pendentes antes de começar a receber requisições. Aguarde a inicialização; use `Ctrl+C` para parar os serviços.

Para iniciar em segundo plano:

```bash
docker compose up -d --build
docker compose ps
docker compose logs -f api
```

Se o `package-lock.json` mudar e o volume de dependências já existir, atualize as dependências no container:

```bash
docker compose exec api npm ci
docker compose restart api
```

### 3. Acesse os serviços

| Serviço | Endereço |
| --- | --- |
| API | `http://localhost:3000` |
| Swagger (apenas em desenvolvimento) | `http://localhost:3000/docs` |
| Mailpit | `http://localhost:8025` |
| pgAdmin | `http://localhost:5050` |
| RabbitMQ Management | `http://localhost:15672` |

A API não define uma rota `GET /`; portanto, uma resposta `404` nesse caminho não indica, por si só, falha na inicialização. O Mailpit captura mensagens localmente e não as entrega a endereços reais. Para completar os fluxos pelos links enviados, execute também um frontend configurado para `FRONTEND_URL`; alternativamente, use os endpoints de confirmação no Swagger.

No pgAdmin local, o Compose define `admin@admin.com` / `admin`. Ao registrar o servidor, use `db` como host, `5432` como porta e as credenciais PostgreSQL configuradas no `.env`.

### Exemplo: cadastro e autenticação

1. No Swagger, envie `POST /users` com nome, CNPJ válido de 14 dígitos, e-mail e senha de 8 a 12 caracteres que contenha maiúscula, minúscula, número e símbolo.
2. Consulte o e-mail de confirmação no Mailpit. Extraia o valor do parâmetro `token` do link.
3. Envie `POST /auth/verify-email` com `{"token":"<token recebido>"}`.
4. Envie `POST /auth/login` com o e-mail e a senha cadastrados. A resposta inclui `access_token`; o refresh token é enviado no cookie `refresh_token`.
5. Use o access token como `Authorization: Bearer <access_token>` para chamar uma rota protegida, por exemplo `GET /users/me`.

O CNPJ e o e-mail precisam ser válidos e ainda não cadastrados. O login exige que o e-mail tenha sido confirmado.

## Banco de dados

A aplicação conecta ao PostgreSQL usando `POSTGRES_HOST`, `POSTGRES_PORT`, `POSTGRES_USER`, `POSTGRES_PASSWORD` e `POSTGRES_DB`. No Compose local, o host deve ser `db`. O volume persistente padrão é nomeado pelo projeto Compose; pode-se definir `POSTGRES_DATA_VOLUME` e `POSTGRES_DATA_EXTERNAL=true` para apontar a um volume externo já existente. Nesse caso, confirme o nome e faça backup antes de iniciar. O volume externo precisa existir.

O TypeORM carrega as entidades dos módulos, mantém `synchronize: false` e executa as migrations em [src/migrations/](./src/migrations/) na inicialização da API. Em um banco vazio, elas criam o esquema inicial, inserem tipos de despesas padrão e criam a tabela de pedidos de relatório.

As relações principais do modelo são:

- `user`: possui vários fechamentos mensais.
- `monthly_closing`: pertence a um usuário e pode ter um registro operacional PJ e várias despesas pessoais.
- `operacional_pj`: pertence a um fechamento e pode conter várias notas em `invoice`.
- `personal_expense`: pertence a um fechamento e referencia um `expense_type`.
- `report_job`: registra o pedido de relatório, seu usuário, fechamento e estado de processamento.

Valores monetários usados pelas entidades financeiras são convertidos entre reais na API e centavos inteiros no banco. O percentual de imposto do usuário é armazenado como decimal.

As variáveis `POSTGRES_USER`, `POSTGRES_PASSWORD` e `POSTGRES_DB` inicializam um volume PostgreSQL vazio. Alterá-las depois não modifica as credenciais ou o banco já criado. `docker compose down` preserva os volumes; evite `docker compose down -v` se quiser conservar dados.

## Endpoints

As rotas privadas abaixo exigem `Authorization: Bearer <access_token>`, salvo quando indicado que usam cookie. Corpos e formatos completos estão descritos no Swagger em desenvolvimento.

### Autenticação — `/auth`

| Método | Rota | Acesso e finalidade |
| --- | --- | --- |
| `POST` | `/auth/login` | Público; recebe `email` e `password` e emite access token e cookie de refresh. |
| `POST` | `/auth/refresh` | Cookie `refresh_token`; rotaciona os tokens. |
| `POST` | `/auth/logout` | Access token; invalida o refresh token e limpa o cookie. |
| `POST` | `/auth/verify-email` | Público; recebe `token` de confirmação. |
| `POST` | `/auth/resend-verification-email` | Público; recebe `email` e solicita nova confirmação. |
| `POST` | `/auth/forgot-password` | Público; recebe `email` e solicita link de recuperação. |
| `POST` | `/auth/reset-password` | Público; recebe `token` e nova senha em `password`. |
| `POST` | `/auth/confirm-email-change` | Público; recebe `token` enviado ao novo e-mail. |

### Usuários — `/users`

| Método | Rota | Acesso e finalidade |
| --- | --- | --- |
| `POST` | `/users` | Público; recebe `name`, `cnpj`, `email` e `password` e inicia confirmação de e-mail. |
| `PATCH` | `/users` | Access token; atualiza `name`, `cnpj` e/ou `taxPercentage`. |
| `GET` | `/users/me` | Access token; consulta o perfil autenticado. |
| `POST` | `/users/me/email-change` | Access token; recebe o novo endereço em `email`. |
| `POST` | `/users/change-password` | Access token; recebe `currentPassword` e `newPassword`. |

### Fechamentos mensais — `/monthly-closing`

Todas as rotas exigem access token.

| Método | Rota | Parâmetros / finalidade |
| --- | --- | --- |
| `POST` | `/monthly-closing` | Cria fechamento. Recebe `closingDate` e pode incluir `taxPercentage`, `operacionalPj` e `personalExpense`. |
| `GET` | `/monthly-closing/find-all` | Lista com `page`, `limit`, `startDate` e `endDate` opcionais. Datas no formato `YYYY-MM-DD`. |
| `GET` | `/monthly-closing/invoice-companies?q=<busca>` | Busca até 20 pares distintos de nome e CNPJ nas notas ativas do usuário por trecho do nome ou do CNPJ. |
| `GET` | `/monthly-closing/find-one?id=<id>` | Consulta pelo ID na query string, incluindo nome e CNPJ de cada nota fiscal. |
| `PATCH` | `/monthly-closing/:id` | Atualiza o fechamento identificado pelo parâmetro `id`. |
| `DELETE` | `/monthly-closing/:id` | Exclui logicamente o fechamento do usuário autenticado. |

Na criação ou atualização, informe `taxPercentage` se não houver percentual cadastrado no perfil. Ao atualizar, os campos `operacionalPj.invoice` e `personalExpense`, quando enviados, substituem as respectivas listas existentes; listas vazias removem os itens.

A busca de empresas aceita CNPJ parcial com ou sem pontuação e nomes sem distinção entre maiúsculas e minúsculas. O parâmetro `q` é obrigatório; a resposta é uma lista com `companyName` e `cnpj`, que podem ser nulos.

Exemplo de consulta paginada:

```http
GET /monthly-closing/find-all?page=1&limit=10&startDate=2025-01-01&endDate=2025-01-31
Authorization: Bearer <access_token>
```

Exemplo de criação de fechamento com uma nota:

```bash
curl -X POST http://localhost:3000/monthly-closing \
  -H 'Authorization: Bearer <access_token>' \
  -H 'Content-Type: application/json' \
  -d '{
    "closingDate": "2025-01-31",
    "taxPercentage": 10,
    "operacionalPj": {
      "invoice": [{ "value": 1000 }]
    }
  }'
```

### Dados operacionais PJ — `/operacional-pj`

Todas as rotas exigem access token. No `POST`, `:id` é o ID do fechamento mensal; no `PATCH` e `DELETE`, `:id` é o ID do registro operacional.

| Método | Rota | Finalidade |
| --- | --- | --- |
| `POST` | `/operacional-pj/:id` | Cria dados operacionais para um fechamento. |
| `PATCH` | `/operacional-pj/:id` | Atualiza um registro operacional. |
| `DELETE` | `/operacional-pj/:id` | Exclui um registro operacional. |

### Despesas pessoais — `/personal-expenses`

Todas as rotas exigem access token. Em `POST`, `:id` identifica o fechamento mensal; em `PATCH` e `DELETE`, identifica a despesa.

| Método | Rota | Finalidade |
| --- | --- | --- |
| `POST` | `/personal-expenses/:id` | Cria despesa com `name`, `value`, `expenseTypeId` e `description` opcional. |
| `PATCH` | `/personal-expenses/:id` | Atualiza uma despesa. |
| `DELETE` | `/personal-expenses/:id` | Exclui uma despesa. |
| `GET` | `/personal-expenses/expense-types` | Lista os tipos de despesa cadastrados. |

### Relatórios — PDF e CSV

Todas as rotas exigem access token. O corpo da solicitação de relatório aceita `{"format":"pdf"}` ou `{"format":"csv"}`.

| Método | Rota | Finalidade |
| --- | --- | --- |
| `POST` | `/monthly-closing/:id/reports` | Solicita relatório do fechamento; retorna `202 Accepted` e o ID do pedido. |
| `GET` | `/reports/:id` | Consulta estado, formato e disponibilidade do relatório. |
| `GET` | `/reports/:id/download` | Baixa o arquivo quando estiver concluído e não expirado. |

Exemplo de solicitação de relatório PDF:

```bash
curl -X POST 'http://localhost:3000/monthly-closing/<closing_id>/reports' \
  -H 'Authorization: Bearer <access_token>' \
  -H 'Content-Type: application/json' \
  -d '{"format":"pdf"}'
```

O processamento é assíncrono: consulte o estado até `completed` e use o endpoint de download. Os arquivos expiram após 24 horas. Se o estado permanecer `queued`, confira o worker:

```bash
docker compose logs -f report-worker
```

Uma falha de geração marca o pedido como `failed`; não há nova tentativa automática nesta versão. Ao reiniciar, o worker reencaminha pedidos que ficaram em `processing`.

## Testes e qualidade

Para executar os testes fora dos containers da aplicação, use Node.js 20 e npm e instale as dependências na raiz do projeto:

```bash
npm ci
```

Testes unitários:

```bash
npm test -- --runInBand
```

### Testes de integração

Os testes e2e usam PostgreSQL e **truncam tabelas**. Nunca os execute contra produção ou um banco com dados que precisem ser preservados. O exemplo abaixo cria um banco descartável separado, acessível somente pela máquina local. A porta `55432` e o nome do container precisam estar livres:

```bash
docker run -d --rm --name finance-pj-test-db \
  -e POSTGRES_USER=finance_test \
  -e POSTGRES_PASSWORD=finance_test \
  -e POSTGRES_DB=finance_test \
  -p 127.0.0.1:55432:5432 postgres:15
```

Confirme que o PostgreSQL está pronto antes de continuar:

```bash
docker exec finance-pj-test-db pg_isready -U finance_test -d finance_test
```

Configure `.env.test` na raiz com os valores abaixo. Se o arquivo já existir, preserve seu conteúdo antes de alterá-lo. **Esse arquivo é rastreado pelo Git:** não comite credenciais reais nem alterações locais nele.

```env
NODE_ENV=test
POSTGRES_HOST=127.0.0.1
POSTGRES_PORT=55432
POSTGRES_USER=finance_test
POSTGRES_PASSWORD=finance_test
POSTGRES_DB=finance_test
FRONTEND_URL=http://localhost:5173
JWT_ACCESS_SECRET=segredo-descartavel-access
JWT_ACCESS_EXPIRES_IN=15m
JWT_REFRESH_SECRET=segredo-descartavel-refresh
JWT_REFRESH_EXPIRES_IN=1d
MAIL_HOST=localhost
MAIL_PORT=1025
MAIL_SECURE=false
MAIL_FROM=no-reply@example.local
```

Compile e aplique as migrations no banco descartável. O código abaixo verifica host, porta e nome do banco antes de conectar:

```bash
npm run build && node <<'NODE'
require('dotenv').config({ path: '.env.test', override: true });

if (
  process.env.NODE_ENV !== 'test' ||
  process.env.POSTGRES_HOST !== '127.0.0.1' ||
  process.env.POSTGRES_PORT !== '55432' ||
  process.env.POSTGRES_DB !== 'finance_test' ||
  process.env.POSTGRES_USER !== 'finance_test'
) {
  throw new Error('Configuração inesperada para o banco de testes.');
}

const { NestFactory } = require('@nestjs/core');
const { DataSource } = require('typeorm');
const { AppModule } = require('./dist/app.module');

async function prepare() {
  const app = await NestFactory.createApplicationContext(
    AppModule,
    { abortOnError: false },
  );
  try {
    await app.get(DataSource).runMigrations();
  } finally {
    await app.close();
  }
}

prepare().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
NODE
```

Execute os testes em sequência:

```bash
npm run test:e2e -- --runInBand
```

Quando terminar, encerre o container descartável:

```bash
docker stop finance-pj-test-db
```

Com `--rm`, os dados desse container descartável são removidos ao encerrá-lo. O workflow [.github/workflows/deploy.yml](./.github/workflows/deploy.yml) também prepara um PostgreSQL temporário, aplica as migrations a um banco vazio e executa as suítes.

### Cobertura, build e lint

```bash
npm run test:cov
npm run build
npm run lint
```

`npm run lint` executa ESLint com `--fix` e pode alterar arquivos. Para usar esses comandos dentro do ambiente Compose, prefixe cada um com `docker compose exec api`.

## Encerrar o ambiente

```bash
docker compose down
```

Esse comando remove os containers, mas preserva os volumes de dados. Não use `docker compose down -v` se quiser manter o banco, a fila e os arquivos persistidos.

## Licença

O [package.json](./package.json) declara a licença como `UNLICENSED`; o repositório não declara uma licença de uso ou redistribuição.
