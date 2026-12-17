import test from "node:test";
import assert from "node:assert/strict";
import {
  buildMonthlySummaryHtml,
  mesAnteriorBrasilia,
} from "../../src/services/MonthlySummaryService.js";

test("mês anterior no horário de Brasília (virada do ano e do dia)", () => {
  const jan = mesAnteriorBrasilia(new Date("2027-01-01T12:00:00Z"));
  assert.equal(jan.chave, "2026-12");
  assert.equal(jan.nome, "dezembro de 2026");
  assert.equal(jan.de.toISOString(), "2026-12-01T03:00:00.000Z");
  assert.equal(jan.ate.toISOString(), "2027-01-01T02:59:59.999Z");
  // 1º de março 01h UTC ainda é 28/02 em Brasília → mês anterior = janeiro
  assert.equal(mesAnteriorBrasilia(new Date("2027-03-01T01:00:00Z")).chave, "2027-01");
});

test("resumo mostra lucro, caminhão no prejuízo, pior viagem e escapa HTML", () => {
  const html = buildMonthlySummaryHtml({
    tenantNome: "Trans <Teste>",
    mesNome: "novembro de 2026",
    relatorio: {
      viagens: [
        { numero: 7, placa: "ABC1D23", origem: "Colombo", destino: "Maringá", receita: 4000, lucro: -500 },
        { numero: 8, placa: "XYZ9K88", origem: "Iretama", destino: "SFS", receita: 6000, lucro: 2500 },
      ],
      por_caminhao: [
        { nome: "ABC1D23", viagens: 1, lucro: -500, resultado_periodo: -900 },
        { nome: "XYZ9K88", viagens: 1, lucro: 2500, resultado_periodo: 2500 },
      ],
    },
    alertas: { alerts: [{ type: "doc_expired", title: "Documento vencido: CRLV", message: "Placa ABC1D23" }] },
    appUrl: "https://app.exemplo.com/",
  });
  assert.match(html, /Trans &lt;Teste&gt;/);
  assert.match(html, /1 caminhão\(ões\) no prejuízo:<\/strong> ABC1D23/);
  assert.match(html, /Pior viagem/);
  assert.match(html, /Documento vencido: CRLV/);
  assert.match(html, /https:\/\/app\.exemplo\.com\/viagens\?aba=relatorio/);
  assert.ok(html.indexOf("ABC1D23") < html.indexOf("XYZ9K88"));
});

test("resumo sem viagens não quebra", () => {
  const html = buildMonthlySummaryHtml({ tenantNome: "X", mesNome: "m", relatorio: {}, alertas: {} });
  assert.match(html, /Nenhuma viagem com frete/);
  assert.doesNotMatch(html, /Pior viagem/);
});
