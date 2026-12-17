# Checklist Coolify — ATrack (frontend + API)

Use este guia quando o site mostrar **Bad Gateway (502)**, versão antiga em alguns PCs, ou após mudanças no código.

## Diagnóstico rápido (antes de mexer no Coolify)

No seu PC (PowerShell):

```powershell
curl.exe -sI https://abbroto.jwsoftware.com.br
curl.exe -sI https://api-abbroto.jwsoftware.com.br/health
curl.exe -s https://api-abbroto.jwsoftware.com.br/health
```

| Resultado | Significado |
|-----------|-------------|
| Site = **502**, API = **200** | Problema só no **serviço frontend** (container nginx parado ou porta errada). |
| Site = **200**, mas UI velha | Cache do navegador / **PWA (service worker)** — ver seção [Atualizar nos navegadores](#atualizar-nos-navegadores-dos-usuários). |
| API ≠ **200** | Problema no **backend** (logs, `DATABASE_URL`, migrações). |

**Apagar storage do Chrome não causa 502.** Só remove cache local e pode fazer o navegador ir direto ao servidor — se o frontend estiver fora, aparece o 502.

---

## Serviço 1 — Frontend (`abbroto.jwsoftware.com.br`)

### Configuration → General

| Campo | Valor |
|-------|--------|
| Domínio | `abbroto.jwsoftware.com.br` (HTTPS ativo) |
| **Ports Exposes** | `80` |
| **Port Mappings** | vazio ou `80` → container `80` (não use 5173) |

### Configuration → Build

| Campo | Valor |
|-------|--------|
| **Build Pack** | `Dockerfile` (não Nixpacks / Railpack automático) |
| **Base Directory** | `frontend` |
| **Dockerfile** | `Dockerfile` |
| **Build Arguments** | `VITE_API_URL=https://api-abbroto.jwsoftware.com.br` |
| | `VITE_AUTH_REQUIRED=true` |
| | `VITE_SENTRY_DSN=` (DSN do projeto **frontend** no Sentry) |

A URL da API **não** deve terminar com `/api`.

### Configuration → Environment

Não é obrigatório variável de runtime para o SPA; o que importa é o **build argument** acima (valor vai embutido no JS no `npm run build`).

### Deploy

1. **Deploy** → marque **Clear build cache** (ou equivalente).
2. Aguarde build terminar sem erro.
3. Confirme status **Running** (não Restarting).
4. Abra **Logs**: deve aparecer nginx iniciando na porta 80, sem crash em loop.

### Se o build falhar em `npm ci` (exit code 255)

O log costuma cortar antes do erro real. Causas comuns no Coolify:

| Sintoma | Ação |
|---------|------|
| Para em `RUN npm ci` com exit **255** | Servidor sem RAM (OOM). O Dockerfile já evita download do Playwright; confira **≥ 2 GB** livres no host durante o build. |
| Build muito lento | **Clear build cache** e redeploy; primeira build baixa ~700 pacotes npm. |
| `npm ci` com erro de lockfile | Commitar `package-lock.json` atualizado junto com `package.json`. |

No deploy: marque **Clear build cache**, abra **Show Debug Logs** até o fim, e confira se `npm run build` e o estágio nginx completam.

### Se continuar 502

1. **Logs** do container: OOM, “address already in use”, build falhou?
2. **Restart** o serviço uma vez.
3. Confirme que não há outro serviço Coolify usando o mesmo domínio.
4. Em **Server** → recursos: disco/RAM suficientes.
5. Teste de novo: `curl.exe -sI https://abbroto.jwsoftware.com.br` → esperado **HTTP/1.1 200**.

---

## Serviço 2 — API (`api-abbroto.jwsoftware.com.br`)

### Configuration → Build

| Campo | Valor |
|-------|--------|
| **Build Pack** | `Dockerfile` |
| **Base Directory** | `backend` |
| **Dockerfile** | `Dockerfile` |

Alternativa: Base Directory `.` e Dockerfile na raiz (copia `backend/`).

### Configuration → Environment (mínimo)

| Variável | Exemplo / nota |
|----------|----------------|
| `DATABASE_URL` | PostgreSQL de produção |
| `PORT` | `3020` (ou a porta que o Coolify mapeia) |
| `NODE_ENV` | `production` — **somente Runtime** (desmarque “Available at Buildtime”). No build, o Coolify avisa/falha se `NODE_ENV=production` pular `devDependencies` (Vite no front). |
| `AUTH_ENABLED` | `true` |
| `JWT_SECRET` | senha longa aleatória (≥ 16 caracteres) |
| `API_TOKEN` | opcional — só para scripts/CI (não embutir no frontend) |
| `CORS_ORIGINS` | `https://abbroto.jwsoftware.com.br` |
| `DB_SSL_MODE` | `require` ou `no-verify` (evite `disable` em produção) |
| `PRISMA_CLIENT_ENGINE_TYPE` | `library` |
| `REDIS_URL` | URL interna do Redis Coolify (fila ordem de coleta / BullMQ) |
| SMTP | `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM` (obrigatório para senha/convite) |
| `SENTRY_DSN` | DSN do projeto **backend** no Sentry (opcional, recomendado) |
| `BACKUP_ENABLED` | `true` para dump diário na API (`BACKUP_DIR=/app/backups`) |
| `BILLING_TRIAL_DAYS` | `5` (ou remova a variável para usar o padrão do código). Se ficar `15`, novos cadastros ainda entram com trial antigo. Empresas já cadastradas com trial maior: `npm run tenant:ajustar-trial` (mostra) e `npm run tenant:ajustar-trial -- --aplicar` (grava). |

**Remova** `PUPPETEER_EXECUTABLE_PATH=/usr/bin/chromium` se existir — o Dockerfile instala Chrome em `/app/.cache/puppeteer`.

### Redis (fila ordem de coleta)

No Coolify, adicione no serviço da **API**:

```
REDIS_URL=redis://default:SENHA@HOST_INTERNO:6379/0
```

Use a URL **interna** do serviço Redis (mesma rede do container da API). Sem `REDIS_URL`, a fila cai para memória e jobs podem se perder em restart/multi-réplica.

Após redeploy, confira `/health` → `redis.ok: true` e `redis.queueMode: "redis"`.

### Storage → Volume (obrigatório para PDFs)

| Mount path no container |
|-------------------------|
| `/app/uploads` |

Sem volume, PDFs de caminhões somem a cada redeploy.

### Deploy

1. **Clear build cache** no redeploy após mudanças no Dockerfile.
2. Build precisa de RAM (≥ 4 GB no servidor ajuda no export da imagem).
3. Valide: `curl.exe -s https://api-abbroto.jwsoftware.com.br/health`  
   - HTTP **200** e `status`: `healthy`  
   - `database.ok`: `true`  
   - `pdf.ready`: `true`  
   - `uploads.writable`: `true`  
   - Se `status` for `degraded` ou HTTP **503**, veja o array `issues` na resposta.

### Migrações (se API sobe mas dá erro de tabela)

No terminal do container backend (ou one-off):

```bash
npm run db:migrate
```

---

## Telemetria com rastreador emprestado (Stripe)

O cliente contrata na tela **Assinatura**: escolhe quantos caminhões e paga no Stripe.
A telemetria liga sozinha quando o pagamento é aprovado e desliga se a assinatura for cancelada.

1. No Stripe, em **Produtos**, crie o produto "Telemetria ATrack" com dois preços:
   - **Mensal, recorrente:** R$ 150,00 por mês (por unidade = por caminhão).
   - **Adesão, pagamento único:** R$ 500,00 (por unidade = por caminhão).
   - **Adesão Gestão Total, pagamento único:** R$ 250,00 (por caminhão; metade da adesão para o plano Gestão Total).
2. Na API do Coolify, adicione as variáveis com os IDs dos preços (`price_...`):
   - `STRIPE_PRICE_TELEMETRIA_MENSAL`
   - `STRIPE_PRICE_TELEMETRIA_ADESAO`
   - `STRIPE_PRICE_TELEMETRIA_ADESAO_TOTAL` (sem ela, o Gestão Total paga a adesão cheia)
   - `BILLING_NOTIFY_EMAIL`: seu e-mail, para receber o aviso de cada contratação ou cancelamento (precisa do SMTP configurado).
3. O webhook do Stripe já existente atende a telemetria; não precisa de outro endpoint.
4. Se mudar os valores no Stripe, mude também `TELEMETRY_COMODATO` em `frontend/src/commercial.js`
   e `backend/src/utils/telemetryOffer.js`, que mostram a oferta nas telas.

O contrato mínimo de 12 meses e a devolução do rastreador valem pelo contrato assinado com o cliente:
o Stripe não impede o cancelamento antes do prazo. Quando isso acontece, o aviso por e-mail diz que
foi antes do fim da fidelidade.

## Planos Gestão, Gestão Pro e Gestão Total (Stripe)

Os planos continuam com os mesmos identificadores internos (`starter`, `fiscal`, `complete`);
mudaram o nome, o limite do Gestão e os preços do Gestão Pro e do Gestão Total.

| Plano | Preço | Limite | Variável |
|---|---|---|---|
| Gestão | R$ 249/mês (sem mudança) | 5 caminhões, 2 usuários | `STRIPE_PRICE_STARTER` |
| Gestão Pro | **R$ 749/mês** (era R$ 649) | 40 caminhões, 8 usuários | `STRIPE_PRICE_FISCAL` |
| Gestão Total | **R$ 1.490/mês** (era R$ 999) | 100 caminhões, 20 usuários | `STRIPE_PRICE_COMPLETE` |
| Adicional fiscal (só no Gestão) | R$ 149/mês | CT-e, MDF-e, contrato de frete e averbação | `STRIPE_PRICE_ADICIONAL_FISCAL` |

1. No Stripe, crie os preços novos (recorrentes, mensais): R$ 749, R$ 1.490 e R$ 149 (produto "Adicional fiscal ATrack").
   **Não apague os preços antigos:** os clientes que já assinam continuam neles.
2. No Coolify, troque `STRIPE_PRICE_FISCAL` e `STRIPE_PRICE_COMPLETE` pelos IDs novos e adicione `STRIPE_PRICE_ADICIONAL_FISCAL`.
3. Clientes do Gestão criados antes de 11/12/2026 continuam com o limite de 8 caminhões.
4. Ao subir do Gestão para o Gestão Pro ou Gestão Total, o adicional fiscal é cancelado automaticamente.
5. CNPJs emissores ativos: 1 no Gestão (com adicional) e no Gestão Pro, até 5 no Gestão Total; isentos sem limite.
   Cada CNPJ custa R$ 49,80/mês na Brasil NFe. Quem já tinha mais CNPJs ativos continua emitindo, mas não ativa outro.

## Helper do CIOT (só quando houver cliente para declarar CIOT)

Serviço separado que roda a DLL oficial da ANTT e devolve o código da operação.
Sem ele, o resto do sistema funciona normalmente; só o registro de CIOT fica
indisponível.

1. **New Resource → Dockerfile**, mesmo repositório, **Base Directory** `/ciot-helper`.
2. **Sem domínio público**: deixe só na rede interna do Coolify (porta 8080).
3. **Environment** do helper:
   - `CIOT_AMBIENTE=homologacao` (troque para `producao` depois da homologação)
   - `CIOT_HELPER_TOKEN=` um segredo longo (≥ 24 caracteres)
4. **Environment** da API:
   - `FISCAL_CIOT_URL=https://appservices-hml.antt.gov.br/pefServices/api` (produção: `https://appservices.antt.gov.br/pefServices/api`)
   - `FISCAL_CIOT_HELPER_URL=http://<nome-interno-do-helper>:8080`
   - `FISCAL_CIOT_HELPER_TOKEN=` o mesmo segredo do helper
5. Confira: no terminal da API, `curl http://<nome-interno-do-helper>:8080/health` deve responder `"status":"ok"` com o ambiente certo.

Ao passar para produção, troque **juntos** `CIOT_AMBIENTE` (helper) e `FISCAL_CIOT_URL` (API).

## Ordem recomendada de deploy

1. **API** — health OK.
2. **Frontend** — site 200 e login/listagens funcionando.
3. Teste em aba anônima: `https://abbroto.jwsoftware.com.br`.

---

## Atualizar nos navegadores dos usuários

Depois deste deploy do frontend, o app detecta versão nova sozinho:

1. Consulta `/version.json` a cada ~1 minuto e ao voltar para a aba.
2. Mostra faixa **“Nova versão disponível → Atualizar agora”** (não precisa pedir hard refresh).
3. No login, atualiza automaticamente.
4. O service worker também tenta `autoUpdate`.

**Primeiro deploy desta melhoria:** clientes que ainda estão na versão antiga precisam **abrir o site uma vez** (ou um hard refresh / desinstalar o atalho PWA). Depois disso, deploys futuros atualizam sozinhos em todos os tenants.

Se alguém continuar na tela velha:

1. Clique em **Atualizar agora** na faixa amarela, se aparecer.
2. Ou feche todas as abas do domínio e abra de novo.
3. Último recurso: F12 → Application → Service Workers → Unregister → limpar site data.

---

## Checklist pós-deploy (copiar e marcar)

- [ ] `curl.exe -sI https://abbroto.jwsoftware.com.br` → **200**
- [ ] `curl.exe -s https://api-abbroto.jwsoftware.com.br/health` → `status: "healthy"` (HTTP 200)
- [ ] Login e uma tela crítica (ex.: caminhões, ordem de coleta)
- [ ] Gerar/abrir um PDF de teste
- [ ] Aba anônima mostra menus/funcionalidades novas
- [ ] Um PC que estava “velho” testado após fechar todas as abas

---

## Tamanho do banco (conferir todo mês)

No terminal da API no Coolify:

```bash
node scripts/db-size.mjs
```

Mostra o tamanho do banco, as 10 maiores tabelas e quantos pontos brutos do rastreador existem. Os pontos brutos (`telemetry_events`) são apagados sozinhos depois de `TELEMETRY_RAW_RETENTION_DAYS` dias (padrão 90, entre 7 e 730). O resumo diário, o estado atual e os eventos de condução não são apagados. Se o disco do Coolify apertar, baixe o prazo (por exemplo, 60) e faça o Redeploy da API e do worker.

## Backup (recomendado)

| O quê | Como |
|-------|------|
| **PostgreSQL** | `BACKUP_ENABLED=true` na API (dump gzip diário às `BACKUP_HOUR_UTC`, padrão 06:00 UTC) **ou** snapshot do provedor |
| **PDFs em `/app/uploads`** | Backup do volume Coolify (caminhão documentos somem sem ele) |

### Backup automático na API (preferido)

No serviço da API:

```
BACKUP_ENABLED=true
BACKUP_DIR=/app/backups
BACKUP_RETENTION_DAYS=7
BACKUP_HOUR_UTC=6
```

Monte um volume em `/app/backups`. A imagem já inclui `pg_dump` e `psql`. Dumps com mais de 7 dias são apagados. Se S3/R2 estiver configurado, o arquivo também sobe para `BACKUP_S3_PREFIX` (padrão `backups/`). O arquivo `.last-backup.json` no mesmo diretório guarda duração, tamanho e erro, sem URL de conexão. O `/health` lê esse status. Dump concluído não prova restore: use `npm run db:restore -- --file <dump.sql.gz> --target <URL de um banco vazio diferente>`. O script recusa se o destino for o mesmo host e o mesmo database de `DATABASE_URL`.

Não combine isso com um cron do mesmo comando no mesmo container — geraria dump duplicado.

### Agendar backup no Coolify (alternativa)

Só use se `BACKUP_ENABLED` estiver desligado. Cron diário, por exemplo às 03:00:

```bash
cd /app && npm run db:backup -- --out=/app/backups
```

---

## Worker PDF / e-mail e averbação

A API enfileira. O processamento pesado pode rodar em outro processo, no mesmo repositório.

Modo compatível (um serviço só): deixe `RUN_ORDEM_WORKER_IN_API` ausente ou `true`. O worker sobe dentro da API e grava heartbeat no Redis.

Modo separado (recomendado antes de telemetria):

1. Na API: `RUN_ORDEM_WORKER_IN_API=false`
2. Novo serviço, mesmo `backend/Dockerfile`, comando `npm run worker`
3. Mesmas `DATABASE_URL` e `REDIS_URL`. Sem porta pública. Health interno em `WORKER_HEALTH_PORT` (padrão 3021), `GET /health`
4. Sem Redis a API de produção não inicia e a fila em memória é recusada.

`npm run worker:ordem-coleta` e `npm run worker:averbacao` continuam válidos para um processo por fila.

### Digest semanal

Cron (ex.: segunda 08:00 America/Sao_Paulo):

```bash
npm run job:weekly-digest
```

Requer SMTP (e WhatsApp se habilitado no tenant).

### Resumo mensal ao dono

Cron no dia 1 de cada mês (ex.: 08:00 America/Sao_Paulo):

```bash
npm run job:monthly-summary
```

Envia o resumo do mês anterior: lucro das viagens, resultado de cada caminhão depois da manutenção, caminhões no prejuízo, pior viagem e documentos/CNH para resolver. Vai para o e-mail de alertas da empresa (ou o primeiro administrador). Usa a mesma opção de resumos por e-mail do digest semanal e não reenvia o mesmo mês. Requer SMTP; o link do relatório usa `FRONTEND_URL`.

### Uso por empresa (só para você)

```bash
npm run tenant:usage
```

Lista as empresas ativas da mais parada para a mais ativa: última ação, quantas ações nos últimos 30 dias, quantos usuários usaram e os módulos mais usados. Marca "PARADA" com 14 dias sem lançamentos e "esfriando" com 7. Só lê o banco. Use `-- --dias=60` para mudar a janela.

### Sentry

Crie um projeto Node e um projeto React no Sentry (https://sentry.io). Sem DSN, o sistema segue normal — só não chega alerta de 500.

| Onde | Variável |
|------|----------|
| API (runtime) | `SENTRY_DSN` |
| Frontend (**Build Argument**) | `VITE_SENTRY_DSN` |

O `/health` mostra `sentry.configured` e `mail.configured` (informativo — falta de SMTP/Sentry **não** deixa a API `degraded`).

---

## Referência no repositório

- Frontend Docker: `frontend/Dockerfile`, `frontend/nginx.conf`
- API Docker: `backend/Dockerfile`
- PWA: `frontend/vite.config.js`
- README: seções *Deploy do backend* e *Deploy do frontend*
