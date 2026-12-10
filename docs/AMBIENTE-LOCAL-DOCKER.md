# Ambiente de testes no seu computador (Docker)

Sobe o ATrack completo (banco, API, telemetria e site) para testar pelo navegador,
sem mexer na produção.

## Antes de começar

- Instale o **Docker Desktop** e deixe-o aberto.
- Tenha o projeto no computador (`git clone` ou a pasta que você já usa).

## 1. Baixar a versão que quer testar

```bash
git fetch origin claude/gallant-dijkstra-c1pct4
git checkout claude/gallant-dijkstra-c1pct4
```

## 2. Subir o ambiente

Na pasta raiz do projeto (onde está o `docker-compose.yml`):

```bash
docker compose up --build -d
```

A primeira vez leva alguns minutos. Para acompanhar: `docker compose logs -f backend`
(aparece "Servidor rodando" quando a API estiver pronta).

## 3. Criar a empresa de demonstração

```bash
docker compose exec backend node scripts/seed-demo.mjs
```

Cria a **Transportadora Horizonte** com 8 veículos, 6 motoristas, 17 viagens
(com cliente, carga, frete e recebimentos), 6 meses de gastos, manutenções,
pneus e 10 dias de telemetria de 5 caminhões. Leva cerca de 20 segundos.

## 4. Abrir no navegador

<http://localhost:8080>

| Usuário | Senha | Perfil |
|---|---|---|
| `gestor@horizonte.local` | `Senha12345` | Administrador (vê tudo) |
| `operador@horizonte.local` | `Senha12345` | Operador |
| `admin@abrotto.local` | `admin123456` | Empresa padrão (vazia) |

A demonstração é isenta de cobrança e tem todos os módulos ligados: fretes a
receber, pacote do contador, telemetria e ranking de motoristas.

## O que conferir

- **Planos:** página de planos e home (Gestão, Gestão Pro, Gestão Total e adicionais).
- **Operação → Viagens** e **Fretes a receber** (marcar um frete como recebido).
- **Relatórios → Pacote para o contador** (baixar o .zip do mês).
- **Telemetria → Monitoramento, Condução e Ranking de motoristas.**
- **Cliente novo:** em "Criar conta" a empresa entra no teste do plano Gestão
  (limite de 5 caminhões e adicional fiscal em Assinatura).

## Comandos úteis

| Para | Comando |
|---|---|
| Recriar a demonstração do zero | `docker compose exec backend node scripts/seed-demo.mjs --recriar` |
| Parar (mantém os dados) | `docker compose down` |
| Parar e apagar tudo | `docker compose down -v` |
| Atualizar depois de baixar código novo | `git pull` e `docker compose up --build -d` |

## Observações

- Sem as chaves do Stripe, os botões de contratar mostram "Falar com a gente".
- CT-e, MDF-e e CIOT precisam de certificado A1 e não emitem neste ambiente.
- O mapa usa a internet para carregar as imagens de fundo.
- O script de demonstração só roda em banco local; ele se recusa a rodar em produção.
