import test from "node:test";
import assert from "node:assert/strict";
import {
  TELEMETRY_COMODATO,
  contractEndsAt,
  isTelemetryStripeObject,
  mapTelemetryStatus,
} from "../../src/utils/telemetryOffer.js";

test("oferta de telemetria com rastreador emprestado", () => {
  assert.equal(TELEMETRY_COMODATO.mensalPorCaminhaoBrl, 150);
  assert.equal(TELEMETRY_COMODATO.adesaoPorCaminhaoBrl, 500);
  assert.equal(TELEMETRY_COMODATO.fidelidadeMeses, 12);
});

test("status do Stripe vira status do contrato", () => {
  assert.equal(mapTelemetryStatus("active"), "active");
  assert.equal(mapTelemetryStatus("trialing"), "active");
  assert.equal(mapTelemetryStatus("past_due"), "past_due");
  assert.equal(mapTelemetryStatus("unpaid"), "past_due");
  assert.equal(mapTelemetryStatus("canceled"), "canceled");
  assert.equal(mapTelemetryStatus("incomplete_expired"), "canceled");
  assert.equal(mapTelemetryStatus("incomplete"), "pending");
});

test("fidelidade termina 12 meses depois, ajustando fim de mês", () => {
  assert.equal(
    contractEndsAt(new Date("2026-12-10T15:00:00Z")).toISOString(),
    "2027-12-10T15:00:00.000Z",
  );
  assert.equal(
    contractEndsAt(new Date("2028-02-29T12:00:00Z")).toISOString(),
    "2029-02-28T12:00:00.000Z",
  );
  assert.equal(
    contractEndsAt(new Date("2026-01-31T12:00:00Z"), 1).toISOString(),
    "2026-02-28T12:00:00.000Z",
  );
});

test("identifica assinatura de telemetria por metadata ou preço", () => {
  assert.equal(isTelemetryStripeObject({ metadata: { kind: "telemetria" } }, ""), true);
  assert.equal(
    isTelemetryStripeObject({ items: { data: [{ price: { id: "price_tel" } }] } }, "price_tel"),
    true,
  );
  assert.equal(
    isTelemetryStripeObject(
      { metadata: { plan: "starter" }, items: { data: [{ price: { id: "price_starter" } }] } },
      "price_tel",
    ),
    false,
  );
  assert.equal(isTelemetryStripeObject({ items: { data: [] } }, ""), false);
});

test("adicional fiscal: assinatura identificada por metadata ou preço", async () => {
  const { FISCAL_ADDON, isFiscalAddonStripeObject } = await import("../../src/utils/telemetryOffer.js");
  assert.equal(FISCAL_ADDON.mensalBrl, 149);
  assert.equal(isFiscalAddonStripeObject({ metadata: { kind: "adicional_fiscal" } }, ""), true);
  assert.equal(
    isFiscalAddonStripeObject({ items: { data: [{ price: { id: "price_fiscal_addon" } }] } }, "price_fiscal_addon"),
    true,
  );
  assert.equal(isFiscalAddonStripeObject({ metadata: { kind: "telemetria" } }, "price_x"), false);
});
