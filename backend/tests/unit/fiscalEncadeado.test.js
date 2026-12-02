import test from "node:test";
import assert from "node:assert/strict";
import {
  contratoFreteSugeridoDoCte,
  mdfeHerdaDosCtes,
} from "../../src/services/fiscal/fiscalEncadeado.js";

/** Documentos encadeados: o MDF-e e o contrato de frete herdam dos CT-e. */

const cte = (extra = {}) => ({
  id: 1,
  caminhao_id: 20,
  motorista_id: 5,
  contrato_frete_id: 3,
  uf_ini: "PR",
  uf_fim: "SP",
  payload_json: {
    remetente: { endereco: { codigo_municipio: "4106902", nome_municipio: "Curitiba", uf: "PR" } },
    destinatario: {
      cnpj_cpf: "11222333000181",
      endereco: { codigo_municipio: "3548500", nome_municipio: "Santos", uf: "SP" },
    },
    carga: { produto_predominante: "Soja", peso: 27000, valor_carga: 50000 },
  },
  ...extra,
});

test("MDF-e vazio herda veículo, motorista, UFs, município de carga, produto e contrato", () => {
  const { dto, herdados, conflitos } = mdfeHerdaDosCtes({ cte_ids: [1] }, [cte()]);
  assert.deepEqual(conflitos, []);
  assert.equal(dto.caminhao_id, 20);
  assert.equal(dto.motorista_id, 5);
  assert.equal(dto.uf_carregamento, "PR");
  assert.equal(dto.uf_descarregamento, "SP");
  assert.deepEqual(dto.municipios_carrega, [{ codigo_municipio: "4106902", nome_municipio: "Curitiba" }]);
  assert.equal(dto.prod_pred.descricao, "Soja");
  assert.equal(dto.contrato_frete_id, 3);
  assert.ok(herdados.includes("veículo") && herdados.includes("produto predominante"));
});

test("o que o usuário informou vence a herança", () => {
  const { dto } = mdfeHerdaDosCtes(
    { caminhao_id: 99, uf_carregamento: "SC", prod_pred: { descricao: "Milho" }, municipios_carrega: [{ codigo_municipio: "4205407" }] },
    [cte()],
  );
  assert.equal(dto.caminhao_id, 99);
  assert.equal(dto.uf_carregamento, "SC");
  assert.equal(dto.prod_pred.descricao, "Milho");
  assert.deepEqual(dto.municipios_carrega, [{ codigo_municipio: "4205407" }]);
});

test("vários CT-e: municípios de carga sem repetição; veículo diferente não é adivinhado", () => {
  const outro = cte({
    id: 2,
    caminhao_id: 21,
    payload_json: {
      expedidor: { endereco: { codigo_municipio: "4115200", nome_municipio: "Maringá", uf: "PR" } },
      remetente: { endereco: { codigo_municipio: "4106902", uf: "PR" } },
      destinatario: { endereco: { codigo_municipio: "3550308", uf: "SP" } },
      carga: { produto_predominante: "Soja" },
    },
  });
  const { dto } = mdfeHerdaDosCtes({}, [cte(), cte({ id: 3 }), outro]);
  assert.deepEqual(dto.municipios_carrega.map((m) => m.codigo_municipio), ["4106902", "4115200"]);
  assert.equal(dto.caminhao_id, undefined, "CT-e com caminhões diferentes: usuário escolhe");
  assert.equal(dto.prod_pred.descricao, "Soja");
});

test("CT-e de UFs diferentes geram conflito claro (um MDF-e por UF)", () => {
  const { conflitos } = mdfeHerdaDosCtes({}, [cte(), cte({ id: 2, uf_ini: "SC" })]);
  assert.ok(conflitos.some((c) => c.includes("PR, SC")));
});

test("contrato de frete sugerido a partir do CT-e", () => {
  assert.deepEqual(contratoFreteSugeridoDoCte(cte()), {
    cte_id: 1,
    caminhao_id: 20,
    cpf_cnpj_destinatario: "11222333000181",
    codigo_municipio_origem: "4106902",
    codigo_municipio_destino: "3548500",
    peso_carga: 27000,
    valor_carga: 50000,
  });
});
