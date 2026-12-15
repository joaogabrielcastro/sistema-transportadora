# Helper do CIOT

Serviço .NET pequeno que gera o **IdOperacaoTransporte** (código de 12 dígitos
da operação de transporte) com a **DLL oficial da ANTT**, como exige o DCS PEF
v1.2 (regra B4). Não guarda dados, não usa certificado e não declara nada: a
declaração continua no backend, com o certificado ICP-Brasil do cliente.

## Rotas

```
GET  /health
→ { "status": "ok", "ambiente": "homologacao", "dllSha256": "..." }

POST /ciot/id
Authorization: Bearer <CIOT_HELPER_TOKEN>
{ "cnpj": "11222333000181", "ambiente": "homologacao" }
→ { "idOperacao": "560000659352", "ambiente": "homologacao" }
```

Erros: 401 (token), 400 (CNPJ/CPF inválido), 409 (ambiente diferente do helper),
502 (ANTT recusou ou respondeu fora do padrão), 504 (ANTT demorou).

## Variáveis

| Variável | Uso |
|---|---|
| `CIOT_AMBIENTE` | `homologacao` ou `producao` (obrigatória) |
| `CIOT_HELPER_TOKEN` | segredo compartilhado com a API, ≥ 24 caracteres (obrigatória) |
| `CIOT_DLL_PATH` | opcional; padrão `dll/<ambiente>/GeradorCIOTShared.dll` |
| `PORT` | opcional; padrão `8080` |

O helper **não sobe** se a DLL for de outro ambiente (confere o endereço da
ANTT gravado dentro dela). Não exponha o helper na internet.

## DLLs da ANTT

Baixadas da página oficial ("Documentos técnicos" do CIOT Para Todos):

- homologação: `https://appservices-hml.antt.gov.br/pefServices/Downloads/GeradorCIOT_DLL.zip`
- produção: `https://appservices.antt.gov.br/pefServices/Downloads/GeradorCIOT_DLL.zip`

Versões em uso: `dll/SHA256SUMS`. Quando a ANTT publicar uma DLL nova, troque
o arquivo na pasta do ambiente, atualize o `SHA256SUMS` e faça o deploy só do
helper; a API não muda.

## Rodar

```bash
docker build -t atrack-ciot-helper ciot-helper
docker run -e CIOT_AMBIENTE=homologacao -e CIOT_HELPER_TOKEN=um-segredo-com-24-caracteres -p 8080:8080 atrack-ciot-helper
```

No ambiente local completo: `docker compose --profile ciot up --build`.
