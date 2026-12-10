/** Feature flags e planos por tenant (menu/módulos). */

export const PLANS = Object.freeze({
  starter: "starter",
  ops: "ops",
  fiscal: "fiscal",
  complete: "complete",
});

// `transporte_fiscal` (CT-e / MDF-e / Contrato de Frete / CIOT):
// Gestão (starter) só emite com o adicional fiscal pago (features.adicional_fiscal).
// Gestão Pro e Gestão Total abrem o módulo; a operação ainda precisa
// cadastrar empresa fiscal e certificado. Ordem de coleta não entra em plano.
// `fretes_receber` (contas a receber dos fretes): Gestão Total e isentos.
// `pacote_contador` (zip mensal para a contabilidade): Gestão Pro, Gestão Total e isentos.
// `contas_pagar` (contas a pagar e parcelas): escondido. Nenhum plano libera;
// liga por empresa via tenants.features.contas_pagar = true (como a telemetria).
// `ranking_motoristas`: Gestão Total e isentos (precisa também da telemetria).
// `telemetria` é adicional: nenhum plano libera automaticamente.
// Liga via tenants.features.telemetria = true (isento ou add-on comercial).
export const PLAN_FEATURES = Object.freeze({
  starter: Object.freeze({
    ordem_coleta: false,
    notas_estoque: false,
    transporte_fiscal: false,
    telemetria: false,
    fretes_receber: false,
    pacote_contador: false,
    contas_pagar: false,
    ranking_motoristas: false,
  }),
  /** Legado — não vendido; ordem de coleta não é liberada via plano. */
  ops: Object.freeze({
    ordem_coleta: false,
    notas_estoque: false,
    transporte_fiscal: false,
    telemetria: false,
    fretes_receber: false,
    pacote_contador: false,
    contas_pagar: false,
    ranking_motoristas: false,
  }),
  fiscal: Object.freeze({
    ordem_coleta: false,
    notas_estoque: true,
    transporte_fiscal: true,
    telemetria: false,
    fretes_receber: false,
    pacote_contador: true,
    contas_pagar: false,
    ranking_motoristas: false,
  }),
  /** Pacote top — mesmos módulos públicos (sem ordem de coleta). */
  complete: Object.freeze({
    ordem_coleta: false,
    notas_estoque: true,
    transporte_fiscal: true,
    telemetria: false,
    fretes_receber: true,
    pacote_contador: true,
    contas_pagar: false,
    ranking_motoristas: true,
  }),
});

/** Planos disponíveis para novos clientes (checkout). */
export const PUBLIC_BILLING_PLANS = Object.freeze([
  PLANS.starter,
  PLANS.fiscal,
  PLANS.complete,
]);

export const ABROTTO_SLUG = "abbroto";

/** Ordem de coleta: exclusiva do tenant ABroto. */
export const ABROTTO_FEATURES = Object.freeze({
  ordem_coleta: true,
  notas_estoque: false,
  transporte_fiscal: false,
  telemetria: false,
  fretes_receber: true,
  pacote_contador: true,
  contas_pagar: false,
  ranking_motoristas: true,
});

/** Isentos genéricos (sem módulos premium). */
export const DEFAULT_TENANT_FEATURES = Object.freeze({
  ordem_coleta: false,
  notas_estoque: false,
  transporte_fiscal: false,
  telemetria: false,
  fretes_receber: true,
  pacote_contador: true,
  contas_pagar: false,
  ranking_motoristas: true,
});

export const TRANS_MOTIN_FEATURES = Object.freeze({
  ordem_coleta: false,
  notas_estoque: true,
  transporte_fiscal: false,
  telemetria: false,
  fretes_receber: true,
  pacote_contador: true,
  contas_pagar: false,
  ranking_motoristas: true,
});

export const TRANS_MOTIN_SLUG = "trans-motin";

/** Trial de novos cadastros: frota básica (sem ordem de coleta / NF-e). */
export const DEFAULT_TRIAL_PLAN = PLANS.starter;

/**
 * @param {unknown} plan
 * @returns {plan is keyof typeof PLAN_FEATURES}
 */
export function isValidPlan(plan) {
  return typeof plan === "string" && Object.prototype.hasOwnProperty.call(PLAN_FEATURES, plan);
}

/**
 * Plano pode ser contratado por novos clientes?
 * @param {string | null | undefined} plan
 */
export function isPublicBillingPlan(plan) {
  return typeof plan === "string" && PUBLIC_BILLING_PLANS.includes(plan);
}

/**
 * Ordem de coleta só existe no tenant ABroto (slug).
 * @param {string | null | undefined} slug
 * @param {Record<string, boolean>} features
 */
function applyOrdemColetaPolicy(slug, features) {
  if (slug === ABROTTO_SLUG) {
    return features;
  }
  return { ...features, ordem_coleta: false };
}

/**
 * Features base de um plano pago.
 * @param {string | null | undefined} plan
 */
export function featuresForPlan(plan) {
  if (isValidPlan(plan)) {
    return { ...PLAN_FEATURES[plan] };
  }
  return { ...PLAN_FEATURES.starter };
}

/**
 * Defaults legados por slug (só para billing_exempt).
 * @param {string | null | undefined} slug
 */
export function defaultFeaturesForSlug(slug) {
  if (slug === TRANS_MOTIN_SLUG) return { ...TRANS_MOTIN_FEATURES };
  if (slug === ABROTTO_SLUG) return { ...ABROTTO_FEATURES };
  return { ...DEFAULT_TENANT_FEATURES };
}

/**
 * Mescla overrides booleanos do JSON sobre uma base.
 * @param {Record<string, boolean>} base
 * @param {unknown} raw
 */
function mergeFeatureOverrides(base, raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ...base };
  }

  return {
    ordem_coleta:
      typeof raw.ordem_coleta === "boolean" ? raw.ordem_coleta : base.ordem_coleta,
    notas_estoque:
      typeof raw.notas_estoque === "boolean"
        ? raw.notas_estoque
        : base.notas_estoque,
    transporte_fiscal:
      typeof raw.transporte_fiscal === "boolean"
        ? raw.transporte_fiscal
        : base.transporte_fiscal ?? false,
    // Add-on: JSON pode ligar mesmo com base do plano em false.
    telemetria:
      typeof raw.telemetria === "boolean" ? raw.telemetria : base.telemetria ?? false,
    fretes_receber:
      typeof raw.fretes_receber === "boolean"
        ? raw.fretes_receber
        : base.fretes_receber ?? false,
    pacote_contador:
      typeof raw.pacote_contador === "boolean"
        ? raw.pacote_contador
        : base.pacote_contador ?? false,
    contas_pagar:
      typeof raw.contas_pagar === "boolean"
        ? raw.contas_pagar
        : base.contas_pagar ?? false,
    ranking_motoristas:
      typeof raw.ranking_motoristas === "boolean"
        ? raw.ranking_motoristas
        : base.ranking_motoristas ?? false,
  };
}

/**
 * Em tenants cobrados, o plano é a fonte da verdade para NF-e/estoque e
 * emissão fiscal: o JSON `tenants.features` pode desligar, mas não pode
 * ligar um módulo que o plano não inclui (ex.: Starter com transporte_fiscal).
 * @param {Record<string, boolean>} planFeatures
 * @param {Record<string, boolean>} merged
 */
function clampCommercialFeaturesToPlan(planFeatures, merged, raw, plan) {
  // Adicional fiscal (pago à parte no Gestão): libera CT-e / MDF-e / CIOT.
  const addon =
    plan === PLANS.starter &&
    raw &&
    typeof raw === "object" &&
    !Array.isArray(raw) &&
    raw.adicional_fiscal === true;
  return {
    ...merged,
    notas_estoque: Boolean(
      planFeatures.notas_estoque && merged.notas_estoque,
    ),
    // O JSON do Gestão grava transporte_fiscal=false (padrão do plano);
    // com o adicional pago, a emissão fica liberada.
    transporte_fiscal: addon
      ? true
      : Boolean(planFeatures.transporte_fiscal && merged.transporte_fiscal),
    // Fretes a receber: só no Gestão Total (JSON pode desligar, não ligar).
    fretes_receber: Boolean(planFeatures.fretes_receber && merged.fretes_receber),
    pacote_contador: Boolean(planFeatures.pacote_contador && merged.pacote_contador),
    ranking_motoristas: Boolean(planFeatures.ranking_motoristas && merged.ranking_motoristas),
  };
}

/**
 * Resolve features efetivas do tenant.
 *
 * - billing_exempt: JSON + defaults por slug (comportamento legado)
 * - billing ativo: features do `plan`; JSON só pode restringir módulos comerciais
 *
 * @param {object} opts
 * @param {unknown} [opts.raw] features JSON do banco
 * @param {string | null | undefined} [opts.slug]
 * @param {boolean} [opts.billingExempt]
 * @param {string | null | undefined} [opts.plan]
 */
export function resolveTenantFeatures(opts = {}) {
  // Compat: resolveTenantFeatures(raw, slug) — testes e código legado
  if (
    arguments.length >= 1 &&
    (typeof opts !== "object" ||
      opts === null ||
      Array.isArray(opts) ||
      arguments.length === 2)
  ) {
    const raw = arguments[0];
    const slug = arguments[1];
    return applyOrdemColetaPolicy(
      slug,
      mergeFeatureOverrides(defaultFeaturesForSlug(slug), raw),
    );
  }

  const {
    raw,
    slug,
    billingExempt = true,
    plan = null,
  } = opts;

  if (billingExempt) {
    return applyOrdemColetaPolicy(
      slug,
      mergeFeatureOverrides(defaultFeaturesForSlug(slug), raw),
    );
  }

  const planFeatures = featuresForPlan(plan);
  const merged = mergeFeatureOverrides(planFeatures, raw);
  return applyOrdemColetaPolicy(
    slug,
    clampCommercialFeaturesToPlan(planFeatures, merged, raw, plan),
  );
}

/**
 * Assinatura permite uso do app?
 * @param {object} tenant
 * @param {Date} [now]
 */
export function hasActiveSubscriptionAccess(tenant, now = new Date()) {
  if (!tenant) return false;
  if (tenant.billing_exempt === true || tenant.billingExempt === true) {
    return true;
  }

  const status =
    tenant.subscription_status ?? tenant.subscriptionStatus ?? "none";

  if (status === "active") return true;

  if (status === "trialing") {
    const ends = tenant.trial_ends_at ?? tenant.trialEndsAt;
    if (!ends) return true;
    const endDate = ends instanceof Date ? ends : new Date(ends);
    return endDate.getTime() > now.getTime();
  }

  // past_due: ainda permite acesso (grace até webhook cancelar)
  if (status === "past_due") return true;

  return false;
}

/**
 * Payload de billing para auth/me e login.
 * @param {object | null | undefined} tenant
 */
export function buildBillingPublic(tenant) {
  if (!tenant) {
    return {
      billingExempt: true,
      plan: null,
      subscriptionStatus: null,
      trialEndsAt: null,
      features: resolveTenantFeatures({ billingExempt: true }),
    };
  }

  const billingExempt = Boolean(tenant.billing_exempt);
  const plan = tenant.plan ?? null;
  const features = resolveTenantFeatures({
    raw: tenant.features,
    slug: tenant.slug,
    billingExempt,
    plan,
  });

  return {
    billingExempt,
    plan,
    subscriptionStatus: tenant.subscription_status ?? null,
    trialEndsAt: tenant.trial_ends_at
      ? new Date(tenant.trial_ends_at).toISOString()
      : null,
    features,
    hasAccess: hasActiveSubscriptionAccess(tenant),
  };
}

/**
 * Dados iniciais de billing para novo tenant cobrado.
 * @param {number} trialDays
 * @param {Date} [now]
 */
export function newTenantBillingDefaults(trialDays = 5, now = new Date()) {
  const trialEnds = new Date(now);
  trialEnds.setDate(trialEnds.getDate() + trialDays);
  return {
    billing_exempt: false,
    plan: DEFAULT_TRIAL_PLAN,
    subscription_status: "trialing",
    trial_ends_at: trialEnds,
    features: featuresForPlan(DEFAULT_TRIAL_PLAN),
  };
}

/**
 * Dados para tenant isento (legado / CLI --exempt).
 * @param {string} slug
 */
export function exemptTenantBillingDefaults(slug) {
  return {
    billing_exempt: true,
    plan: null,
    subscription_status: "active",
    trial_ends_at: null,
    features: defaultFeaturesForSlug(slug),
  };
}
