import Stripe from "stripe";
import prisma from "../lib/prisma.js";
import { config } from "../config/index.js";
import { logger } from "../utils/logger.js";
import {
  buildBillingPublic,
  featuresForPlan,
  isValidPlan,
  PLANS,
} from "../utils/tenantFeatures.js";
import {
  buildPlansPublic,
  planUnavailableError,
  resolvePublicPlanByLid,
} from "../utils/planCatalog.js";
import { getQuotaUsage } from "../utils/planQuotas.js";
import {
  FISCAL_ADDON,
  TELEMETRY_ACTIVE_STATUSES,
  TELEMETRY_COMODATO,
  contractEndsAt,
  isFiscalAddonStripeObject,
  isTelemetryStripeObject,
  mapTelemetryStatus,
} from "../utils/telemetryOffer.js";
import { isMailConfigured, sendMail } from "../utils/mailer.js";

/** Contrato de telemetria ainda vigente (bloqueia nova contratação). */
const TELEMETRY_OPEN_STATUSES = [...TELEMETRY_ACTIVE_STATUSES, "pending"];

/**
 * Preço da adesão da telemetria conforme o plano: Gestão Total paga metade.
 * @param {object} tenant
 */
function telemetrySetupFor(tenant) {
  const { setup, setupTotal } = config.billing.telemetryPrices;
  if (tenant && !tenant.billing_exempt && tenant.plan === PLANS.complete) {
    return { priceId: setupTotal, adesao: TELEMETRY_COMODATO.adesaoGestaoTotalBrl };
  }
  return { priceId: setup, adesao: TELEMETRY_COMODATO.adesaoPorCaminhaoBrl };
}

function telemetryPricesConfigured(tenant) {
  const { monthly } = config.billing.telemetryPrices;
  return Boolean(config.billing.enabled && monthly && telemetrySetupFor(tenant).priceId);
}

function fiscalAddonConfigured() {
  return Boolean(config.billing.enabled && config.billing.fiscalAddonPrice);
}

/** Cancela no Stripe uma assinatura auxiliar (best-effort, não lança). */
async function cancelStripeSubscriptionQuietly(subscriptionId, motivo) {
  if (!subscriptionId || !config.billing.enabled) return;
  try {
    await getStripe().subscriptions.cancel(subscriptionId);
    logger.info("Assinatura auxiliar cancelada", { subscriptionId, motivo });
  } catch (err) {
    logger.warn("Falha ao cancelar assinatura auxiliar", {
      subscriptionId,
      motivo,
      error: err?.message,
    });
  }
}

/** Chaves de `features` contratadas à parte do plano (preservadas na renovação). */
const ADDON_FEATURE_KEYS = ["telemetria", "adicional_fiscal"];

function httpError(message, statusCode, code) {
  const err = new Error(message);
  err.statusCode = statusCode;
  if (code) err.code = code;
  return err;
}

/** Aviso por e-mail ao dono do ATrack. Não lança. */
async function notifyOwner(subject, text) {
  const to = config.billing.notifyEmail;
  if (!to || !isMailConfigured()) {
    logger.info("Aviso de telemetria (sem e-mail configurado)", { subject, text });
    return;
  }
  try {
    await sendMail({ to, subject, text });
  } catch (err) {
    logger.warn("Falha ao enviar aviso de telemetria", { subject, error: err?.message });
  }
}

function fmtData(d) {
  return d ? new Date(d).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" }) : "—";
}

let stripeClient = null;

export function getStripe() {
  if (!config.billing.enabled) {
    const err = new Error(
      "Stripe não configurado. Defina STRIPE_SECRET_KEY no ambiente.",
    );
    err.statusCode = 503;
    throw err;
  }
  if (!stripeClient) {
    stripeClient = new Stripe(config.billing.stripeSecretKey);
  }
  return stripeClient;
}

/** @param {string} plan */
export function priceIdForPlan(plan) {
  if (!isValidPlan(plan)) return null;
  const id = config.billing.prices[plan];
  return id || null;
}

/** @param {string | null | undefined} priceId */
export function planForPriceId(priceId) {
  if (!priceId) return null;
  const prices = config.billing.prices;
  for (const plan of Object.keys(PLANS)) {
    if (prices[plan] && prices[plan] === priceId) {
      return plan;
    }
  }
  return null;
}

/**
 * Mapeia status Stripe → nosso subscription_status.
 * @param {string | null | undefined} stripeStatus
 */
export function mapStripeSubscriptionStatus(stripeStatus) {
  switch (stripeStatus) {
    case "trialing":
      return "trialing";
    case "active":
      return "active";
    case "past_due":
    case "unpaid":
      return "past_due";
    case "canceled":
    case "incomplete_expired":
      return "canceled";
    case "incomplete":
    case "paused":
      return "none";
    default:
      return "none";
  }
}

export class BillingService {
  static async getStatus(tenantId) {
    const tenant = await prisma.tenants.findUnique({
      where: { id: Number(tenantId) },
    });
    if (!tenant) {
      const err = new Error("Empresa não encontrada");
      err.statusCode = 404;
      throw err;
    }

    const billing = buildBillingPublic(tenant);
    return {
      ...billing,
      quota: await getQuotaUsage(prisma, tenant),
      plans: buildPlansPublic({
        priceConfiguredFor: (key) => Boolean(priceIdForPlan(key)),
      }),
      stripeConfigured: config.billing.enabled,
      telemetry: await this.getTelemetryStatus(tenant),
      fiscalAddon: this.getFiscalAddonStatus(tenant),
    };
  }

  /**
   * Adicional fiscal do plano Gestão (CT-e, MDF-e, contrato de frete, CIOT).
   * @param {object} tenant
   */
  static getFiscalAddonStatus(tenant) {
    const status = tenant.fiscal_addon_status || null;
    const ativo = TELEMETRY_ACTIVE_STATUSES.includes(status);
    const elig = this.fiscalAddonEligibility(tenant);
    return {
      mensalBrl: FISCAL_ADDON.mensalBrl,
      disponivel: fiscalAddonConfigured(),
      status: status === "canceled" ? null : status,
      ativo,
      podeContratar: elig.ok && fiscalAddonConfigured(),
      motivo: elig.ok ? null : elig.message,
    };
  }

  static fiscalAddonEligibility(tenant) {
    if (["active", "past_due", "pending"].includes(tenant.fiscal_addon_status)) {
      return { ok: false, status: 409, code: "FISCAL_ADDON_ACTIVE", message: "O adicional fiscal já está contratado." };
    }
    if (tenant.billing_exempt) {
      return { ok: false, status: 400, code: "FISCAL_ADDON_EXEMPT", message: "Para liberar a emissão fiscal, fale com o suporte." };
    }
    if (tenant.plan && tenant.plan !== PLANS.starter) {
      return { ok: false, status: 400, code: "FISCAL_ADDON_INCLUDED", message: "Seu plano já inclui a emissão de CT-e e MDF-e." };
    }
    const st = tenant.subscription_status;
    if (st !== "active" && st !== "past_due") {
      return {
        ok: false,
        status: 400,
        code: "FISCAL_ADDON_NEEDS_PLAN",
        message: "Assine o plano Gestão antes de contratar o adicional fiscal.",
      };
    }
    return { ok: true };
  }

  /** Checkout do adicional fiscal (assinatura mensal separada do plano). */
  static async createFiscalAddonCheckout({ tenantId, email }) {
    if (!fiscalAddonConfigured()) {
      throw httpError(
        "Contratação online do adicional fiscal indisponível. Defina STRIPE_PRICE_ADICIONAL_FISCAL.",
        503,
        "FISCAL_ADDON_PRICE_MISSING",
      );
    }
    const tenant = await prisma.tenants.findUnique({ where: { id: Number(tenantId) } });
    if (!tenant) throw httpError("Empresa não encontrada", 404);
    const elig = this.fiscalAddonEligibility(tenant);
    if (!elig.ok) throw httpError(elig.message, elig.status, elig.code);

    const stripe = getStripe();
    const customerId = await this.ensureStripeCustomer(tenant, email);
    const base = config.billing.frontendUrl;
    const metadata = { kind: "adicional_fiscal", tenantId: String(tenant.id) };
    const session = await stripe.checkout.sessions.create({
      mode: "subscription",
      customer: customerId,
      line_items: [{ price: config.billing.fiscalAddonPrice, quantity: 1 }],
      success_url: `${base}/assinatura?fiscal=success`,
      cancel_url: `${base}/assinatura?fiscal=cancel`,
      client_reference_id: String(tenant.id),
      metadata,
      subscription_data: { metadata },
    });
    return { url: session.url, sessionId: session.id };
  }

  /**
   * Liga/desliga o adicional fiscal a partir da assinatura Stripe.
   * @param {import('stripe').Stripe.Subscription} subscription
   */
  static async applyFiscalAddonSubscription(subscription) {
    let tenant = null;
    if (subscription.metadata?.tenantId) {
      tenant = await prisma.tenants.findUnique({
        where: { id: Number(subscription.metadata.tenantId) },
      });
    }
    if (!tenant && typeof subscription.customer === "string") {
      tenant = await prisma.tenants.findFirst({
        where: { stripe_customer_id: subscription.customer },
      });
    }
    if (!tenant) {
      logger.warn("Webhook Stripe: tenant não encontrado para adicional fiscal", {
        subscriptionId: subscription.id,
      });
      return null;
    }

    const status = mapTelemetryStatus(subscription.status);
    // Assinatura antiga cancelada depois de uma nova: não mexe na atual.
    if (
      tenant.fiscal_addon_subscription_id &&
      tenant.fiscal_addon_subscription_id !== subscription.id &&
      status === "canceled"
    ) {
      return tenant;
    }

    const features =
      tenant.features && typeof tenant.features === "object" && !Array.isArray(tenant.features)
        ? { ...tenant.features }
        : {};
    if (status !== "pending") {
      features.adicional_fiscal = TELEMETRY_ACTIVE_STATUSES.includes(status);
    }

    const updated = await prisma.tenants.update({
      where: { id: tenant.id },
      data: {
        fiscal_addon_subscription_id: subscription.id,
        fiscal_addon_status: status,
        features,
      },
    });
    logger.info("Adicional fiscal aplicado", { tenantId: tenant.id, status });
    return updated;
  }

  /**
   * Oferta e contrato de telemetria com rastreador emprestado.
   * @param {object} tenant
   */
  static async getTelemetryStatus(tenant) {
    const row = await prisma.telemetry_subscriptions.findFirst({
      where: { tenant_id: tenant.id, stripe_subscription_id: { not: null } },
      orderBy: { id: "desc" },
    });
    const contrato =
      row && row.status !== "canceled"
        ? {
            status: row.status,
            caminhoes: row.seat_limit,
            mensalPorCaminhao: row.monthly_price != null ? Number(row.monthly_price) : null,
            adesaoPorCaminhao: row.setup_fee != null ? Number(row.setup_fee) : null,
            inicio: row.started_at ? row.started_at.toISOString() : null,
            fidelidadeAte: row.contract_ends_at ? row.contract_ends_at.toISOString() : null,
          }
        : null;

    const elig = this.telemetryEligibility(tenant, row);
    const { adesao } = telemetrySetupFor(tenant);
    return {
      offer: {
        ...TELEMETRY_COMODATO,
        adesaoPorCaminhaoBrl: adesao,
        disponivel: telemetryPricesConfigured(tenant),
      },
      contrato,
      podeContratar: elig.ok && telemetryPricesConfigured(tenant),
      motivo: elig.ok ? null : elig.message,
    };
  }

  /** Regras para contratar a telemetria. */
  static telemetryEligibility(tenant, openRow) {
    if (openRow && TELEMETRY_OPEN_STATUSES.includes(openRow.status)) {
      return {
        ok: false,
        status: 409,
        code: "TELEMETRY_ALREADY_ACTIVE",
        message:
          "A empresa já tem um contrato de telemetria. Para mudar a quantidade de caminhões, fale com o suporte.",
      };
    }
    const status = tenant.subscription_status;
    if (!tenant.billing_exempt && status !== "active" && status !== "past_due") {
      return {
        ok: false,
        status: 400,
        code: "TELEMETRY_NEEDS_PLAN",
        message: "Assine um plano do ATrack antes de contratar a telemetria.",
      };
    }
    return { ok: true };
  }

  /**
   * Checkout da telemetria: mensalidade por caminhão + adesão por caminhão (1ª fatura).
   * @param {{ tenantId: number, caminhoes: number, email?: string }} opts
   */
  static async createTelemetryCheckout({ tenantId, caminhoes, email }) {
    const qtd = Number(caminhoes);
    if (!Number.isInteger(qtd) || qtd < 1 || qtd > TELEMETRY_COMODATO.maxCaminhoes) {
      throw httpError(
        `Informe de 1 a ${TELEMETRY_COMODATO.maxCaminhoes} caminhões.`,
        400,
        "TELEMETRY_QTY",
      );
    }
    const tenant = await prisma.tenants.findUnique({ where: { id: Number(tenantId) } });
    if (!tenant) throw httpError("Empresa não encontrada", 404);

    if (!telemetryPricesConfigured(tenant)) {
      throw httpError(
        "Contratação online da telemetria indisponível. Defina STRIPE_PRICE_TELEMETRIA_MENSAL, STRIPE_PRICE_TELEMETRIA_ADESAO e STRIPE_PRICE_TELEMETRIA_ADESAO_TOTAL.",
        503,
        "TELEMETRY_PRICES_MISSING",
      );
    }

    const open = await prisma.telemetry_subscriptions.findFirst({
      where: {
        tenant_id: tenant.id,
        stripe_subscription_id: { not: null },
        status: { in: TELEMETRY_OPEN_STATUSES },
      },
      orderBy: { id: "desc" },
    });
    const elig = this.telemetryEligibility(tenant, open);
    if (!elig.ok) throw httpError(elig.message, elig.status, elig.code);

    const stripe = getStripe();
    const customerId = await this.ensureStripeCustomer(tenant, email);
    const base = config.billing.frontendUrl;
    const { monthly } = config.billing.telemetryPrices;
    const { priceId: setup, adesao } = telemetrySetupFor(tenant);
    const metadata = {
      kind: "telemetria",
      modalidade: TELEMETRY_COMODATO.modalidade,
      tenantId: String(tenant.id),
      caminhoes: String(qtd),
      adesao: String(adesao),
    };

    const session = await stripe.checkout.sessions.create({
      mode: "subscription",
      customer: customerId,
      line_items: [
        { price: monthly, quantity: qtd },
        // Preço avulso (one-time): o Stripe cobra só na primeira fatura.
        { price: setup, quantity: qtd },
      ],
      success_url: `${base}/assinatura?telemetria=success`,
      cancel_url: `${base}/assinatura?telemetria=cancel`,
      client_reference_id: String(tenant.id),
      metadata,
      subscription_data: { metadata },
    });

    return { url: session.url, sessionId: session.id, caminhoes: qtd };
  }

  /**
   * Grava o contrato de telemetria a partir da assinatura Stripe e liga/desliga o módulo.
   * @param {import('stripe').Stripe.Subscription} subscription
   */
  static async applyTelemetrySubscription(subscription) {
    let tenant = null;
    const tenantIdRaw = subscription.metadata?.tenantId;
    if (tenantIdRaw) {
      tenant = await prisma.tenants.findUnique({ where: { id: Number(tenantIdRaw) } });
    }
    if (!tenant && typeof subscription.customer === "string") {
      tenant = await prisma.tenants.findFirst({
        where: { stripe_customer_id: subscription.customer },
      });
    }
    if (!tenant) {
      logger.warn("Webhook Stripe: tenant não encontrado para telemetria", {
        subscriptionId: subscription.id,
      });
      return null;
    }

    const { monthly } = config.billing.telemetryPrices;
    const items = subscription.items?.data ?? [];
    const item = items.find((it) => it?.price?.id === monthly) || items[0] || null;
    const caminhoes = Number(item?.quantity) || Number(subscription.metadata?.caminhoes) || 0;
    const unit = item?.price?.unit_amount;
    const mensal = Number.isFinite(unit) ? unit / 100 : TELEMETRY_COMODATO.mensalPorCaminhaoBrl;
    const status = mapTelemetryStatus(subscription.status);
    const start = subscription.start_date
      ? new Date(subscription.start_date * 1000)
      : new Date();

    const existing = await prisma.telemetry_subscriptions.findUnique({
      where: { stripe_subscription_id: subscription.id },
    });
    const data = {
      plan: TELEMETRY_COMODATO.modalidade,
      modalidade: TELEMETRY_COMODATO.modalidade,
      seat_limit: caminhoes,
      monthly_price: mensal,
      setup_fee:
        Number(subscription.metadata?.adesao) ||
        existing?.setup_fee ||
        TELEMETRY_COMODATO.adesaoPorCaminhaoBrl,
      status,
      started_at: start,
      contract_ends_at: existing?.contract_ends_at ?? contractEndsAt(start),
      cancelled_at:
        status === "canceled"
          ? subscription.canceled_at
            ? new Date(subscription.canceled_at * 1000)
            : new Date()
          : null,
      stripe_price_id: item?.price?.id ?? null,
    };

    const row = existing
      ? await prisma.telemetry_subscriptions.update({ where: { id: existing.id }, data })
      : await prisma.telemetry_subscriptions.create({
          data: { ...data, tenant_id: tenant.id, stripe_subscription_id: subscription.id },
        });

    // Liga ao ativar; desliga ao cancelar. "pending" (pagamento em andamento) não mexe.
    if (status !== "pending") {
      const on = TELEMETRY_ACTIVE_STATUSES.includes(status);
      const features =
        tenant.features && typeof tenant.features === "object" && !Array.isArray(tenant.features)
          ? { ...tenant.features }
          : {};
      if (features.telemetria !== on) {
        await prisma.tenants.update({
          where: { id: tenant.id },
          data: { features: { ...features, telemetria: on } },
        });
      }
    }

    const wasActive = existing && TELEMETRY_ACTIVE_STATUSES.includes(existing.status);
    if (status === "active" && !wasActive) {
      await notifyOwner(
        `ATrack: nova telemetria contratada — ${tenant.nome}`,
        [
          `A empresa ${tenant.nome} (${tenant.slug}) contratou a telemetria com rastreador emprestado.`,
          `Caminhões: ${caminhoes}`,
          `Fidelidade até: ${fmtData(row.contract_ends_at)}`,
          "",
          "Próximo passo: combinar a entrega e a instalação dos rastreadores.",
        ].join("\n"),
      );
    } else if (status === "canceled" && existing?.status !== "canceled") {
      const antes = row.contract_ends_at && new Date() < row.contract_ends_at;
      await notifyOwner(
        `ATrack: telemetria cancelada — ${tenant.nome}`,
        [
          `A empresa ${tenant.nome} (${tenant.slug}) cancelou a telemetria.`,
          `Caminhões: ${caminhoes}`,
          `Fidelidade até: ${fmtData(row.contract_ends_at)}`,
          antes
            ? "Cancelou ANTES do fim da fidelidade: aplicar a multa prevista no contrato."
            : "Cancelou depois do fim da fidelidade.",
          "",
          "Próximo passo: recolher os rastreadores emprestados.",
        ].join("\n"),
      );
    }

    logger.info("Assinatura de telemetria aplicada", {
      tenantId: tenant.id,
      status,
      caminhoes,
      subscriptionId: subscription.id,
    });
    return row;
  }

  static async ensureStripeCustomer(tenant, email) {
    const stripe = getStripe();
    if (tenant.stripe_customer_id) {
      return tenant.stripe_customer_id;
    }

    const customer = await stripe.customers.create({
      email: email || undefined,
      name: tenant.nome,
      metadata: {
        tenantId: String(tenant.id),
        tenantSlug: tenant.slug,
      },
    });

    await prisma.tenants.update({
      where: { id: tenant.id },
      data: { stripe_customer_id: customer.id },
    });

    return customer.id;
  }

  /**
   * Catálogo comercial público (sem autenticação).
   * Não inclui Price IDs do Stripe.
   */
  static getPublicCatalog() {
    const plans = buildPlansPublic({
      priceConfiguredFor: (key) => Boolean(priceIdForPlan(key)),
    });
    return {
      plans,
      trialDays: config.billing.trialDays,
    };
  }

  /**
   * @param {unknown} lid
   */
  static getPublicPlanByLid(lid) {
    const resolved = resolvePublicPlanByLid(lid);
    if (!resolved.ok) {
      throw planUnavailableError({
        code: resolved.code,
        message: resolved.message,
        statusCode: resolved.code === "LID_MISSING" ? 400 : 404,
      });
    }
    const catalog = this.getPublicCatalog();
    const plan = catalog.plans.find((item) => item.lid === resolved.lid);
    if (!plan || plan.available === false) {
      throw planUnavailableError({ statusCode: 404 });
    }
    return { plan, trialDays: catalog.trialDays };
  }

  /**
   * @param {{ tenantId: number, plan?: string, lid?: string, email?: string }} opts
   */
  static async createCheckoutSession({ tenantId, plan, lid, email }) {
    const resolved = resolvePublicPlanByLid(lid || plan);
    if (!resolved.ok) {
      throw planUnavailableError({
        code: resolved.code,
        message: resolved.message,
      });
    }
    plan = resolved.plan.id;

    const priceId = priceIdForPlan(plan);
    if (!priceId) {
      const err = new Error(
        `Preço Stripe não configurado para o plano "${plan}". Defina STRIPE_PRICE_${plan.toUpperCase()}.`,
      );
      err.statusCode = 503;
      throw err;
    }

    const tenant = await prisma.tenants.findUnique({
      where: { id: Number(tenantId) },
    });
    if (!tenant) {
      const err = new Error("Empresa não encontrada");
      err.statusCode = 404;
      throw err;
    }

    if (tenant.billing_exempt) {
      const err = new Error(
        "Esta empresa está isenta de cobrança e não precisa assinar.",
      );
      err.statusCode = 400;
      throw err;
    }

    const stripe = getStripe();
    const customerId = await this.ensureStripeCustomer(tenant, email);
    const base = config.billing.frontendUrl;

    const session = await stripe.checkout.sessions.create({
      mode: "subscription",
      customer: customerId,
      line_items: [{ price: priceId, quantity: 1 }],
      success_url: `${base}/assinatura?checkout=success`,
      cancel_url: `${base}/assinatura?checkout=cancel`,
      client_reference_id: String(tenant.id),
      metadata: {
        tenantId: String(tenant.id),
        plan,
        lid: resolved.lid,
      },
      subscription_data: {
        metadata: {
          tenantId: String(tenant.id),
          plan,
          lid: resolved.lid,
        },
      },
      allow_promotion_codes: true,
    });

    return { url: session.url, sessionId: session.id, lid: resolved.lid, plan };
  }

  static async createPortalSession(tenantId) {
    const tenant = await prisma.tenants.findUnique({
      where: { id: Number(tenantId) },
    });
    if (!tenant) {
      const err = new Error("Empresa não encontrada");
      err.statusCode = 404;
      throw err;
    }

    // Isenta do plano, mas pode pagar a telemetria pelo Stripe.
    if (tenant.billing_exempt && !tenant.stripe_customer_id) {
      const err = new Error("Esta empresa está isenta de cobrança.");
      err.statusCode = 400;
      throw err;
    }

    if (!tenant.stripe_customer_id) {
      const err = new Error(
        "Nenhuma assinatura Stripe encontrada. Escolha um plano primeiro.",
      );
      err.statusCode = 400;
      throw err;
    }

    const stripe = getStripe();
    const session = await stripe.billingPortal.sessions.create({
      customer: tenant.stripe_customer_id,
      return_url: `${config.billing.frontendUrl}/assinatura`,
    });

    return { url: session.url };
  }

  /** Best-effort: cancela assinatura Stripe se existir. Não lança. */
  static async cancelSubscriptionIfAny(tenant) {
    if (!tenant?.stripe_subscription_id) {
      return { canceled: false, skipped: true };
    }
    if (!config.billing.enabled) {
      return { canceled: false, skipped: true, reason: "stripe-off" };
    }
    try {
      const stripe = getStripe();
      await stripe.subscriptions.cancel(tenant.stripe_subscription_id);
      return { canceled: true };
    } catch (err) {
      logger.warn("Falha ao cancelar assinatura Stripe ao encerrar empresa", {
        tenantId: tenant.id,
        subscriptionId: tenant.stripe_subscription_id,
        error: err?.message,
      });
      return { canceled: false, error: err?.message };
    }
  }

  /**
   * Atualiza tenant a partir de um Subscription Stripe.
   * @param {import('stripe').Stripe.Subscription} subscription
   */
  static async applySubscription(subscription) {
    const tenantIdRaw =
      subscription.metadata?.tenantId ||
      (typeof subscription.customer === "string"
        ? null
        : null);

    let tenant = null;

    if (tenantIdRaw) {
      tenant = await prisma.tenants.findUnique({
        where: { id: Number(tenantIdRaw) },
      });
    }

    if (!tenant && typeof subscription.customer === "string") {
      tenant = await prisma.tenants.findFirst({
        where: { stripe_customer_id: subscription.customer },
      });
    }

    if (!tenant) {
      logger.warn("Webhook Stripe: tenant não encontrado para subscription", {
        subscriptionId: subscription.id,
        customer: subscription.customer,
        metadata: subscription.metadata,
      });
      return null;
    }

    const priceId = subscription.items?.data?.[0]?.price?.id ?? null;
    const planFromPrice = planForPriceId(priceId);
    const planFromMeta = isValidPlan(subscription.metadata?.plan)
      ? subscription.metadata.plan
      : null;
    const plan = planFromPrice || planFromMeta || tenant.plan || PLANS.starter;
    const status = mapStripeSubscriptionStatus(subscription.status);

    // O plano define os módulos, mas a telemetria é contratada à parte: preserva.
    const currentFeatures =
      tenant.features && typeof tenant.features === "object" && !Array.isArray(tenant.features)
        ? tenant.features
        : {};
    const planFeatures = featuresForPlan(plan);
    for (const key of ADDON_FEATURE_KEYS) {
      if (typeof currentFeatures[key] === "boolean") planFeatures[key] = currentFeatures[key];
    }

    // Subiu para um plano que já inclui o fiscal: o adicional deixa de ser cobrado.
    if (
      plan !== PLANS.starter &&
      tenant.fiscal_addon_subscription_id &&
      TELEMETRY_ACTIVE_STATUSES.includes(tenant.fiscal_addon_status)
    ) {
      await cancelStripeSubscriptionQuietly(
        tenant.fiscal_addon_subscription_id,
        "plano já inclui o fiscal",
      );
    }

    const trialEnd = subscription.trial_end
      ? new Date(subscription.trial_end * 1000)
      : tenant.trial_ends_at;

    const updated = await prisma.tenants.update({
      where: { id: tenant.id },
      data: {
        stripe_customer_id:
          typeof subscription.customer === "string"
            ? subscription.customer
            : tenant.stripe_customer_id,
        stripe_subscription_id: subscription.id,
        stripe_price_id: priceId,
        plan,
        subscription_status: status,
        trial_ends_at: status === "trialing" ? trialEnd : tenant.trial_ends_at,
        features: planFeatures,
        billing_exempt: false,
      },
    });

    logger.info("Assinatura Stripe aplicada ao tenant", {
      tenantId: updated.id,
      plan: updated.plan,
      status: updated.subscription_status,
      subscriptionId: subscription.id,
    });

    return updated;
  }

  static async handleCheckoutCompleted(session) {
    const tenantId = Number(
      session.client_reference_id || session.metadata?.tenantId,
    );
    if (!Number.isInteger(tenantId) || tenantId <= 0) {
      logger.warn("Checkout completed sem tenantId", { sessionId: session.id });
      return null;
    }

    const stripe = getStripe();
    const subscriptionId =
      typeof session.subscription === "string"
        ? session.subscription
        : session.subscription?.id;

    if (session.metadata?.kind === "adicional_fiscal") {
      if (!subscriptionId) return null;
      const sub = await stripe.subscriptions.retrieve(subscriptionId);
      sub.metadata = { ...session.metadata, ...sub.metadata, tenantId: String(tenantId) };
      return this.applyFiscalAddonSubscription(sub);
    }

    if (session.metadata?.kind === "telemetria") {
      if (!subscriptionId) {
        logger.warn("Checkout de telemetria sem subscription_id", { sessionId: session.id });
        return null;
      }
      const sub = await stripe.subscriptions.retrieve(subscriptionId);
      sub.metadata = { ...session.metadata, ...sub.metadata, tenantId: String(tenantId) };
      return this.applyTelemetrySubscription(sub);
    }

    // Checkout ATrack é sempre mode=subscription. Sem subscription no evento,
    // não ativamos o plano (evita “pago” só com session.completed incompleto).
    if (!subscriptionId) {
      logger.warn(
        "Checkout completed sem subscription_id — assinatura não ativada",
        {
          sessionId: session.id,
          tenantId,
          mode: session.mode || null,
        },
      );
      return null;
    }

    const subscription = await stripe.subscriptions.retrieve(subscriptionId);
    if (!subscription.metadata?.tenantId) {
      await stripe.subscriptions.update(subscriptionId, {
        metadata: {
          ...subscription.metadata,
          tenantId: String(tenantId),
          plan: session.metadata?.plan || subscription.metadata?.plan || "",
        },
      });
      subscription.metadata = {
        ...subscription.metadata,
        tenantId: String(tenantId),
        plan: session.metadata?.plan || subscription.metadata?.plan || "",
      };
    }

    return this.applySubscription(subscription);
  }

  static async handleSubscriptionDeleted(subscription) {
    const updated = await this.applySubscription({
      ...subscription,
      status: "canceled",
    });
    if (
      updated?.fiscal_addon_subscription_id &&
      TELEMETRY_ACTIVE_STATUSES.includes(updated.fiscal_addon_status)
    ) {
      // Sem plano, o adicional fiscal não faz sentido: cancela a cobrança.
      await cancelStripeSubscriptionQuietly(updated.fiscal_addon_subscription_id, "plano cancelado");
    }
    if (updated) {
      await prisma.tenants.update({
        where: { id: updated.id },
        data: {
          subscription_status: "canceled",
          stripe_subscription_id: null,
        },
      });
    }
    return updated;
  }

  /**
   * @param {Buffer} rawBody
   * @param {string} signature
   */
  static async handleWebhook(rawBody, signature) {
    const stripe = getStripe();
    const secret = config.billing.stripeWebhookSecret;
    if (!secret) {
      const err = new Error("STRIPE_WEBHOOK_SECRET não configurado");
      err.statusCode = 503;
      throw err;
    }

    let event;
    try {
      event = stripe.webhooks.constructEvent(rawBody, signature, secret);
    } catch (err) {
      const e = new Error(`Webhook Stripe inválido: ${err.message}`);
      e.statusCode = 400;
      throw e;
    }

    const monthlyTelemetryPrice = config.billing.telemetryPrices.monthly;
    const isTelemetry = (obj) => isTelemetryStripeObject(obj, monthlyTelemetryPrice);
    const isFiscalAddon = (obj) =>
      isFiscalAddonStripeObject(obj, config.billing.fiscalAddonPrice);

    switch (event.type) {
      case "checkout.session.completed":
        await this.handleCheckoutCompleted(event.data.object);
        break;
      case "customer.subscription.created":
      case "customer.subscription.updated":
        if (isFiscalAddon(event.data.object)) {
          await this.applyFiscalAddonSubscription(event.data.object);
        } else if (isTelemetry(event.data.object)) {
          await this.applyTelemetrySubscription(event.data.object);
        } else {
          await this.applySubscription(event.data.object);
        }
        break;
      case "customer.subscription.deleted":
        if (isFiscalAddon(event.data.object)) {
          await this.applyFiscalAddonSubscription({ ...event.data.object, status: "canceled" });
        } else if (isTelemetry(event.data.object)) {
          await this.applyTelemetrySubscription({ ...event.data.object, status: "canceled" });
        } else {
          await this.handleSubscriptionDeleted(event.data.object);
        }
        break;
      case "invoice.payment_failed": {
        const invoice = event.data.object;
        const subId =
          typeof invoice.subscription === "string"
            ? invoice.subscription
            : invoice.subscription?.id;
        if (subId) {
          const sub = await stripe.subscriptions.retrieve(subId);
          if (isFiscalAddon(sub)) {
            await this.applyFiscalAddonSubscription(sub);
          } else if (isTelemetry(sub)) {
            await this.applyTelemetrySubscription(sub);
          } else {
            await this.applySubscription(sub);
          }
        }
        break;
      }
      default:
        logger.info("Webhook Stripe ignorado", { type: event.type });
    }

    return { received: true, type: event.type };
  }

  /**
   * Admin: togglear billing_exempt / plan.
   * @param {{ tenantId?: number, slug?: string, billingExempt?: boolean, plan?: string | null }} opts
   */
  static async adminUpdateTenantBilling(opts) {
    const where = opts.tenantId
      ? { id: Number(opts.tenantId) }
      : opts.slug
        ? { slug: String(opts.slug).trim().toLowerCase() }
        : null;

    if (!where) {
      const err = new Error("Informe tenantId ou slug");
      err.statusCode = 400;
      throw err;
    }

    const existing = await prisma.tenants.findUnique({ where });
    if (!existing) {
      const err = new Error("Empresa não encontrada");
      err.statusCode = 404;
      throw err;
    }

    const data = {};
    if (typeof opts.billingExempt === "boolean") {
      data.billing_exempt = opts.billingExempt;
      if (opts.billingExempt) {
        data.subscription_status = "active";
      } else if (
        !existing.subscription_status ||
        existing.subscription_status === "active"
      ) {
        // Ao ativar cobrança em legado sem Stripe: força trial curto se ainda não tem sub
        if (!existing.stripe_subscription_id) {
          const trialEnds = new Date();
          trialEnds.setDate(trialEnds.getDate() + config.billing.trialDays);
          data.subscription_status = "trialing";
          data.trial_ends_at = trialEnds;
          data.plan = existing.plan || PLANS.starter;
          data.features = featuresForPlan(existing.plan || PLANS.starter);
        }
      }
    }

    if (opts.plan !== undefined) {
      if (opts.plan === null || opts.plan === "") {
        data.plan = null;
      } else if (isValidPlan(opts.plan)) {
        data.plan = opts.plan;
        data.features = featuresForPlan(opts.plan);
      } else {
        const err = new Error("Plano inválido");
        err.statusCode = 400;
        throw err;
      }
    }

    const updated = await prisma.tenants.update({
      where: { id: existing.id },
      data,
    });

    return buildBillingPublic(updated);
  }
}
