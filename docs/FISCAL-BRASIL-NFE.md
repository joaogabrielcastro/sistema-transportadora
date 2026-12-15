# Integração fiscal Brasil NFe (CT-e e MDF-e)

Este sistema emite **CT-e (modelo 57)** e **MDF-e (modelo 58)** pela API da
[Brasil NFe](https://www.brasilnfe.com.br). **Não há emissão de NF-e nem NFS-e.**
Chaves de NF-e só aparecem como documentos transportados (infDoc / infMunDescarga).

Ambiente homologação/produção é só configuração. A URL da API é a mesma; o
campo `TipoAmbiente` / `tipoAmbiente` no payload vale:

- `1` = produção
- `2` = homologação

Documentação oficial usada na implementação:

- https://www.brasilnfe.com.br/api/ct-e
- https://www.brasilnfe.com.br/api/mdf-e
- https://www.brasilnfe.com.br/api/empresas
- https://www.brasilnfe.com.br/api/consultas
- https://www.brasilnfe.com.br/autentication

## Contrato conferido (dez/2026)

A tradução para a API está em `backend/src/services/fiscal/brasilNfe/`:

- `cteContrato.js` — `EnviarConhecimentoTransporte`: participantes
  `{CpfCnpj, Nome, Ie, Endereco{CodMunicipio, Municipio, Uf...}, Contato}`,
  `Tomador.TipoTomador` / `IndicadorIe` (deduzidos), `Servico` com município de
  início/fim (endereço do expedidor/remetente e do recebedor/destinatário),
  `Carga{ValorTotal, ProdutoPredominante, Detalhes, Documentos[].Chave}`,
  `Modal{Tipo:1, Rodoviario{OCCs}}`, `ChavesComplementadas` / `ChaveSubstituida`.
- `mdfeContrato.js` — `EnviarManifestoTransporte`: `Rodoviario` com tração
  completa (tara/UF/RENAVAM/carroceria de *Dados fiscais do veículo*), `reboques`,
  `CIOT`, `condutores`, `contratantes`; CT-e vinculados em
  `descarregamentos[].chaveDfe` (município do recebedor/destinatário do CT-e);
  `valor` = valor da mercadoria e `peso` = soma do peso dos CT-e.

Antes de transmitir, o sistema lista em português o que falta (`pendenciasCte` /
`pendenciasMdfe`) em vez de esperar a rejeição da SEFAZ. Testes:
`tests/unit/cteContratoBrasilNfe.test.js` e `tests/unit/mdfeContratoBrasilNfe.test.js`.

Simples Nacional: a Brasil NFe usa CST 90 automaticamente (não precisa informar ICMS).

Regime normal (Lucro Real / Presumido, CRT 3) — cobrado antes de enviar, na tela e na API:

- **ICMS**: CST obrigatório; em 00 e 20, base, alíquota e valor (20 também a
  redução da base). 40/41/90 sem valores.
- **IBS/CBS** (desde 05/01/2026): as alíquotas de IBS UF, IBS Município e CBS.
  CST e classificação tributária (cClassTrib) são opcionais: a Brasil NFe usa
  `000001` e o valor da prestação como base. As alíquotas e o CST do ICMS de
  cada operação vêm do contador do cliente — o sistema não as calcula.
NF em papel (modelo 1/1A) não existe no contrato da API — o CT-e é recusado com aviso.

## Checklist para colocar um cliente em produção

1. **Brasil NFe**: conta, CNPJ cadastrado, **Token** da empresa e **UserToken**.
2. **Certificado A1** (.pfx + senha) enviado em *Fiscal → Empresa fiscal*;
   conferir CRT, IE e RNTRC.
3. **Veículos**: em *Dados fiscais do veículo*, tara, UF, RENAVAM e carroceria do
   cavalo/truck e das carretas (o MDF-e não sai sem isso).
4. **Motoristas** com CPF cadastrado.
5. **Homologação** (`BRASIL_NFE_AMBIENTE=2`, servidor separado): emitir, consultar,
   cancelar um CT-e; emitir, encerrar e cancelar um MDF-e. Só depois produção.
6. **Averbação (AT&M)**: código, usuário e senha do cliente em *Seguro e averbação*;
   testar em homologação da AT&M com o XML de um CT-e autorizado.
7. **CIOT**: só é obrigatório quando o transporte é feito por TAC (autônomo) ou
   equiparado. O provedor ainda não está definido — sem ele, informe o CIOT obtido
   na operadora de pagamento de frete diretamente no MDF-e.
8. **Volume persistente** em `/app/uploads` (XML/PDF e certificado).

## Variáveis de ambiente

No `backend/.env`:

```env
BRASIL_NFE_AMBIENTE=2
BRASIL_NFE_BASE_URL=https://api.brasilnfe.com.br/services
BRASIL_NFE_USER_TOKEN=
FISCAL_SECRETS_KEY=
FISCAL_HTTP_TIMEOUT_MS=30000
```

- `BRASIL_NFE_USER_TOKEN` — UserToken da conta Brasil NFe (cadastro de certificado).
  Também pode ser gravado por empresa fiscal (cifrado).
- `FISCAL_SECRETS_KEY` — cifra Token da empresa, UserToken por empresa e senha do A1.
- Token da empresa **não** vai no `.env` do app: cadastra-se em **Fiscal → Empresa fiscal**.

Legado ainda aceito: `FISCAL_AMBIENTE=producao` e `FISCAL_CTE_MDFE_URL`.

## 1. Cadastrar a empresa na Brasil NFe

1. Crie a conta em https://www.brasilnfe.com.br.
2. Cadastre o CNPJ emissor (mesmo CNPJ da transportadora).
3. Anote o **UserToken** da conta e o **Token** da empresa.
4. No ATrack, ative a feature `transporte_fiscal` do tenant.
5. Abra **Fiscal → Empresa fiscal** e cadastre CNPJ, razão social, CRT, IE e Token.

Cada tenant tem as próprias empresas. Emissão usa só os dados do tenant autenticado.

**Mais de um CNPJ:** cada CNPJ tem o próprio Token e certificado. Com mais de um
ativo, CT-e e MDF-e mostram o campo **CNPJ emissor** (obrigatório); o contrato de
frete já tem o campo *Empresa fiscal (certificado)*. Complemento e substituto saem
do CNPJ do CT-e original, e o MDF-e precisa sair do mesmo CNPJ dos CT-e vinculados.
Empresa desativada não emite. Limite por plano: 1 ativo no Gestão e Gestão Pro,
até 5 no Gestão Total.

## 2. Configurar o certificado A1

1. Tenha o `.pfx` / `.p12` e a senha.
2. Em **Empresa fiscal**, selecione a empresa, envie o arquivo e a senha.
3. O backend chama `POST /empresa/AlterarCertificado` (`Senha`, `Base64CertificateFile`)
   com headers `UserToken` e `Token`.
4. A senha é cifrada (`FISCAL_SECRETS_KEY`). O frontend nunca recebe senha nem arquivo.

## 3. Configurar o UserToken

- Preferência: `BRASIL_NFE_USER_TOKEN` no servidor, ou
- Campo UserToken na empresa fiscal (cifrado).

Usado em certificado (`AlterarCertificado` / `VerificarCertificado`).

## 4. Configurar o Token da empresa

No cadastro da empresa fiscal, campo **Token da empresa**. Vai no header `Token`
de todas as chamadas `/fiscal/*`. Sem Token, a emissão retorna 503.

## 5. Ativar homologação

```env
BRASIL_NFE_AMBIENTE=2
```

Reinicie o backend. Novos documentos gravam `ambiente = 2`.

## 6. Criar CT-e de teste

1. Cadastre um **cliente/tomador** (CNPJ/CPF).
2. **Fiscal → CT-e → Emitir**.
3. Preencha CFOP, natureza, valores, participantes e documentos (NF-e relacionada
   é só chave de 44 dígitos — não emite NF-e).
4. **Salvar rascunho** (`POST /api/fiscal/cte`) ou emita direto.

Estados: `rascunho` → `processando` → `processado` | `rejeitado` | `erro`.

## 7. Emitir CT-e

- Formulário: **Emitir CT-e** → `POST /api/fiscal/cte/emitir`
- Lista: **Emitir** no rascunho → `POST /api/fiscal/cte/:id/emitir`

Fluxo: validação do formulário → validação de negócio (CRT, tomador, IBS/CBS) →
`POST /fiscal/EnviarConhecimentoTransporte` → SEFAZ.

Clique repetido em Emitir não reenvia: se já está `processado`, a API devolve o
mesmo documento; se está `processando` **e já foi enviado** (chave ou
identificador interno), consulta a Brasil NFe em vez de retransmitir. Sem chave
ainda (crash no meio do POST), o lock de 2 minutos devolve 409.

## 8. Consultar CT-e

Na lista: **Consultar** → `GET /api/fiscal/cte/:id/status`.

O backend reconcilia com a Brasil NFe:

1. `POST /fiscal/ObterNotasFiscais` (`IdentificadorInterno` = `cte-{id}`,
   `TipoDocumentoFiscal` 1 = saídas, `TipoAmbiente` da config).
2. Atualiza status, chave, protocolo e mensagem da SEFAZ.
3. Se autorizado e ainda sem XML: `POST /fiscal/ObterArquivoNotaFiscal`
   (`FileType` 1 = XML, `TipoDocumentoFiscal` 1).

XML/PDF: `GET /api/fiscal/cte/:id/xml` e `.../pdf`.

## 9. Cancelar CT-e

Só `processado`, em até 24h da autorização. Justificativa 15–1000 caracteres.
`POST /api/fiscal/cte/:id/cancelar` → `POST /fiscal/CancelarNotaFiscal`.

## 10. Criar MDF-e

**Fiscal → MDF-e → Emitir**. Informe UF de carga/descarga, veículo, motorista,
CT-e autorizados ainda sem manifesto, seguro e municípios. **Salvar rascunho**
grava `POST /api/fiscal/mdfe`.

## 11. Emitir MDF-e

`POST /api/fiscal/mdfe/emitir` ou `POST /api/fiscal/mdfe/:id/emitir` →
`POST /fiscal/EnviarManifestoTransporte`.

Status `2` da Brasil NFe permanece `processando` (lote aguardando SEFAZ).
Consulte depois.

## 12. Consultar MDF-e

**Consultar** → `GET /api/fiscal/mdfe/:id/status`.

Mesmo fluxo do CT-e (`ObterNotasFiscais` com `IdentificadorInterno` = `mdfe-{id}`,
depois XML via `ObterArquivoNotaFiscal`). Use isso quando o envio voltar
`status: 2` (lote aguardando SEFAZ) e o documento ficar `processando`.

XML/PDF nas rotas `/xml` e `/pdf`.

## 13. Encerrar MDF-e

Só `processado`. UF/município/data informados vão no evento
(`codMunicipio`, `uf`, `dataEncerramento` — opcionais na API; sem eles vale o
último município de descarregamento e a data do envio).

`POST /api/fiscal/mdfe/:id/encerrar` → status `encerrado`.

## 14. Cancelar MDF-e

Igual ao CT-e: só autorizado, 24h. Depois disso, encerre a viagem.

## 15. Interpretar rejeições

A tela de detalhe mostra `sefaz_codigo`, `sefaz_mensagem`, `sefaz_operacao` e
detalhes sanitizados (sem XML/certificado/tokens). Códigos da SEFAZ (ex.: 204)
vêm na mensagem da Brasil NFe (`DsMotivo` / `erros[]`). Corrija o rascunho
(`rejeitado` ou `erro`) e emita de novo.

## 16. Homologação → produção

1. Certificado A1 de produção e Token/UserToken de produção na Brasil NFe.
2. Confirme CRT, IE, RNTRC e série.
3. Altere **somente**:

```env
BRASIL_NFE_AMBIENTE=1
```

4. Reinicie o backend. Não misture Token de homologação com ambiente 1.

Em `NODE_ENV=production` o boot **recusa** subir sem `BRASIL_NFE_AMBIENTE=1` e
sem `FISCAL_SECRETS_KEY`. O ambiente SEFAZ é **global do processo** — não há
homologação e produção no mesmo deploy. Use um servidor de homologação
(`BRASIL_NFE_AMBIENTE=2`) separado.

## Persistência de XML, DACTE, DAMDFE e certificado A1

Arquivos fiscais ficam em disco, relativos a `UPLOADS_DIR` (default
`backend/uploads`):

- `uploads/fiscal/cte/{tenantId}/{chave}.xml|pdf`
- `uploads/fiscal/mdfe/{tenantId}/{chave}.xml|pdf`
- `uploads/fiscal/certificados/{tenantId}/{empresaId}.pfx`

**Produção:** monte volume persistente em `/app/uploads` (Coolify/Docker) e
faça backup. Sem volume, XML/PFX se perdem no restart e a averbação falha com
409. S3 ainda **não** cobre o módulo fiscal.

Se a gravação do XML falhar após autorização, o documento permanece autorizado;
`GET /cte|mdfe/:id/status` tenta `ObterArquivoNotaFiscal` de novo.

## O que ainda não está implementado (PENDÊNCIA EXTERNA / A10)

- Carta de correção (CCe)
- Inutilização de numeração
- Contingência FS-DA / SVC (`tpEmis` diferente de 1). O payload envia
  `TpEmis=1` (emissão normal). Não inventamos eventos da SEFAZ.

CIOT: ver a seção "CIOT direto na ANTT (DCS PEF v1.2)" abaixo. Não
considere CIOT pronto para produção até passar pela homologação da ANTT com o
certificado do cliente.

## CIOT direto na ANTT (DCS PEF v1.2)

O sistema monta as mensagens no formato do manual DCS PEF v1.2 da ANTT
(`backend/src/services/fiscal/antt/ciotContrato.js`) e chama os serviços
REST/JSON da ANTT com o certificado A1 da empresa (mTLS):

| Ação no sistema | Serviço ANTT |
|---|---|
| Registrar CIOT | `DeclaracaoOperacaoTransporte` |
| Cancelar (até 24h após o início) | `CancelamentoOperacaoTransporte` |
| Encerrar | `EncerramentoOperacaoTransporte` |
| Retificar (não vale para lotação) | `RetificacaoOperacaoTransporte` |
| Consultas | `ConsultarSituacaoTransportador`, `ConsultarFrotaTransportador`, `ConsultarCIOTGerado` |

O número da operação (`IdOperacaoTransporte`) é gerado com a DLL oficial da
ANTT (`GeradorCIOTShared.dll`, regra B4), que roda no **helper do CIOT**
(`ciot-helper/`): um serviço .NET separado, com uma rota só. O backend pede o
código, grava no registro do CIOT e só então declara. Se a declaração falhar,
o reenvio usa o mesmo código; nunca se gera outro para a mesma operação.
Detalhes e atualização das DLLs: `ciot-helper/README.md`.

### Variáveis de ambiente (Coolify)

API:

| Variável | Homologação | Produção |
|---|---|---|
| `FISCAL_CIOT_URL` | `https://appservices-hml.antt.gov.br/pefServices/api` | `https://appservices.antt.gov.br/pefServices/api` |
| `FISCAL_CIOT_HELPER_URL` | endereço interno do helper, ex. `http://ciot-helper:8080` | o mesmo |
| `FISCAL_CIOT_HELPER_TOKEN` | segredo compartilhado com o helper (≥ 24 caracteres) | o mesmo |

Helper (`ciot-helper/`):

| Variável | Homologação | Produção |
|---|---|---|
| `CIOT_AMBIENTE` | `homologacao` | `producao` |
| `CIOT_HELPER_TOKEN` | o mesmo de `FISCAL_CIOT_HELPER_TOKEN` | o mesmo |

O helper recusa subir se a DLL for de outro ambiente, e recusa gerar (409) se
o ambiente de `FISCAL_CIOT_URL` for diferente do dele.

### Limites de quem declara direto na ANTT

- A transportadora (ETC) só declara as viagens que ela mesma faz: o
  contratado é o CNPJ do certificado e os veículos precisam estar na frota
  dela no RNTRC. O sistema bloqueia antes de enviar se não for assim.
- TAC-Agregado e contratação de autônomos exigem uma instituição de
  pagamento (IPEF); por isso a opção TAC-Agregado não é enviada direto.
- Pagamento por cartão (meio 1) não é aceito para ETC direto (regra B118).
- O `AvisoTransportador` devolvido pela ANTT aparece no detalhe do contrato e
  deve ser repassado ao transportador.

### Conferir na homologação

1. Formato do peso no encerramento de lotação: o manual traz `PesoCarga` na
   tabela e `DadosCarga.PesoTotalCarga` no exemplo; enviamos os dois.
2. Se a resposta da declaração traz o número do CIOT com o dígito verificador
   ou se ele precisa ser montado a partir do código + verificador.
3. Mensagens de rejeição reais para ajustar os textos de erro.

## Rotas da API (prefixo `/api/fiscal`)

CT-e: `POST/GET /cte`, `GET/PUT/DELETE /cte/:id`, `POST /cte/emitir`,
`POST /cte/:id/emitir`, `GET /cte/:id/status`, `GET /cte/:id/xml|pdf`,
`POST /cte/:id/cancelar`.

MDF-e: o mesmo padrão + `POST /mdfe/:id/encerrar`.

Empresa: `GET/POST /empresas`, `PUT/DELETE /empresas/:id`,
`POST /empresas/:id/certificado`, `POST /empresas/:id/certificado/verificar`.
