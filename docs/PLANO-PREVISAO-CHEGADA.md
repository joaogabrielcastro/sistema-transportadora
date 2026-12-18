# Plano: previsão de chegada da viagem (CT-e + telemetria)

> **Situação:** planejado, ainda não começado. Ideia aprovada pelo dono do produto para mais pra frente (dez/2026).

## Objetivo

Quando o cliente emitir um CT-e para um caminhão com rastreador, o ATrack mostra **quanto tempo a viagem vai levar e o horário previsto de chegada**, já contando almoço, descansos obrigatórios e o tempo de carga e descarga.

Exemplo do que aparece:

> Saída 07:00 → **chegada prevista 15:40**
> 6h10 dirigindo + 1h almoço + 30 min descanso + 1h descarga

A pergunta que isso responde é a que o dono faz todo dia: **"que horas o caminhão chega?"**

## O que já existe no ATrack

| Dado | Onde está |
|---|---|
| Posição atual do caminhão | Telemetria (última posição do rastreador) |
| Origem e destino | CT-e (cidades de início e fim e o endereço do destinatário) |
| Mapa | Frontend já usa Leaflet (Monitoramento e Histórico) |
| Tempos reais de viagens antigas | Histórico da telemetria e viagens encerradas |

O que falta é um **serviço de rotas** (km e tempo dirigindo) e as **regras das paradas**.

## Como funciona

### Etapa 1: previsão na emissão do CT-e (começar por aqui)

1. **Partida:** a posição atual do caminhão pelo rastreador. Sem rastreador, usa a cidade de origem do CT-e.
2. **Destino:** o endereço do destinatário do CT-e. Se o endereço não for encontrado, usa a cidade de destino.
3. **Rota:** o serviço de mapas devolve os km e o tempo dirigindo.
4. **Ajuste para caminhão:** limitar a velocidade média, por exemplo a 80 km/h, porque os serviços de mapas calculam como carro.
5. **Paradas somadas:**
   - **Almoço:** 1h, se a viagem passar pela janela do almoço (padrão 11h30–13h00, ajustável por empresa).
   - **Lei do Motorista (Lei 13.103/2015):** 30 min de descanso a cada 5h30 dirigindo e 11h de descanso a cada 24h em viagens longas. Antes de implementar, conferir as regras em vigor.
   - **Carga e descarga:** tempo padrão por empresa, por exemplo 1h, ajustável no CT-e.
6. **Resultado:** horário de chegada e a explicação do cálculo, no CT-e e na viagem ligada a ele.

### Etapa 2: previsão ao vivo durante a viagem

- A cada poucos minutos, recalcular a chegada a partir da posição atual do rastreador.
- No Monitoramento: "Chega às 15:55 (15 min atrasado)".
- Alerta quando o atraso passar de um limite definido pela empresa.
- Para economizar consultas: recalcular só quando o caminhão andar uma distância mínima ou passar um tempo mínimo.

### Etapa 3: ajuste pelo histórico

- Guardar o tempo real de cada viagem (saída → chegada) junto com a previsão feita.
- Usar a média real daquela rota e daquele caminhão para corrigir as próximas previsões.
- Com o tempo, a previsão fica mais precisa que a do mapa.

## Serviço de mapas

| Opção | Prós | Contras |
|---|---|---|
| **Google Maps (Routes API + Geocoding)** | Endereços muito precisos no Brasil; trânsito em tempo real | Pago por consulta (há cota grátis mensal); calcula como carro |
| **HERE** | Rota própria para caminhão (peso, altura, restrições) | Pago; menos conhecido |
| **OpenRouteService / OSRM** | Grátis ou barato; perfil de caminhão | Sem trânsito em tempo real; endereços menos precisos |

**Recomendação:** começar com o **Google**, aplicando o ajuste de velocidade para caminhão e guardando as consultas (mesma origem e destino) para não pagar duas vezes. Confirmar os preços e a cota grátis do Google na hora de implementar, porque mudam com frequência.

Cuidados técnicos:
- A chave da API fica **só no backend**, em uma variável do Coolify (ex.: `MAPS_API_KEY`). Nunca no frontend nem no repositório.
- Restringir a chave à API de rotas e geocodificação, no console do Google.
- Se o serviço de mapas falhar, a emissão do CT-e continua normalmente; só a previsão não aparece.
- Respeitar o isolamento entre empresas: o cache de rotas pode ser compartilhado (é só geografia), mas as previsões e o histórico são por empresa.

## Em qual plano entra

A previsão ao vivo depende do rastreador, então faz sentido entrar junto da **telemetria**. A etapa 1 (só a previsão no CT-e) pode funcionar sem rastreador, usando a cidade de origem.

## O que precisa antes de começar

1. **Chave da API do Google:** criar no Google Cloud e colocar no Coolify (e no ambiente de desenvolvimento como segredo).
2. **Regras padrão das paradas:** horário de almoço e tempo médio de carga e descarga.
3. **Decisão do plano:** só telemetria ou todos os planos com fiscal.

## Fora do escopo (por enquanto)

- Roteirização com várias entregas na mesma viagem.
- Escolha de rota por restrições do caminhão (altura, peso, pedágio).
- Aviso automático ao cliente final (WhatsApp ou e-mail com a previsão).
