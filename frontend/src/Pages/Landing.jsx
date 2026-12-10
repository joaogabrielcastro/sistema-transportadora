import React, { useEffect, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { Button, Icon } from "../components/ui";
import PlanComparison from "../components/PlanComparison.jsx";
import SiteLayout from "../components/site/SiteLayout.jsx";
import SalesContactButton from "../components/site/SalesContactButton.jsx";
import PlanCardGrid from "../components/site/PlanCardGrid.jsx";
import TelemetryAddonBlock from "../components/site/TelemetryAddonBlock.jsx";
import Seo from "../components/Seo.jsx";
import {
  PRODUCT_NAME,
  PRODUCT_TAGLINE,
  PUBLIC_REGISTER_ENABLED,
} from "../brand.js";
import { BILLING_TRIAL_DAYS, formatPlanPrice, resolvePlanCards } from "../utils/billing.js";
import { FISCAL_ADDON, TELEMETRY_COMODATO } from "../commercial.js";
import { registerHref } from "../utils/planLid.js";
import { trackFunnel } from "../utils/funnel.js";
import { usePublicPlansQuery } from "../hooks/queries/usePublicPlansQuery.js";
import { useAuth } from "../context/AuthContext.jsx";

const TRUCK_IMG = "/images/landing-hero-truck.jpg";
const ESTRADA_IMG = "/images/landing-estrada.jpg";
const SHOT = (nome) => `/images/sistema/${nome}.jpg`;

/** Faixa logo abaixo do topo: o que diferencia o sistema. */
const TRUST_ITEMS = [
  ["document", "CT-e, MDF-e e CIOT"],
  ["signal", "Telemetria com rastreador"],
  ["device", "Funciona no celular"],
  ["users", "Suporte por WhatsApp"],
  ["shield", "Dados isolados por empresa"],
];

/** Telas reais do sistema (empresa de demonstração). */
const SCREENS = [
  {
    id: "painel",
    title: "Painel",
    text: "Custo do mês, custo por km, frota agora e o lucro das viagens assim que você entra.",
    image: SHOT("painel"),
  },
  {
    id: "viagens",
    title: "Viagens",
    text: "Cliente, carga, frete, despesas na estrada e lucro de cada viagem, com custo por km.",
    image: SHOT("viagens"),
  },
  {
    id: "viagem",
    title: "Detalhe da viagem",
    text: "Frete menos despesas, situação do pagamento e histórico de quem fez o quê.",
    image: SHOT("viagem-detalhe"),
  },
  {
    id: "fretes",
    title: "Fretes a receber",
    text: "Quanto cada cliente deve, o que já venceu e o botão para marcar o frete como recebido.",
    image: SHOT("fretes"),
    tag: "Gestão Total",
  },
  {
    id: "veiculo",
    title: "Ficha do veículo",
    text: "Gastos, manutenções, pneus, consumo médio e composição cavalo + carreta por placa.",
    image: SHOT("veiculo"),
  },
  {
    id: "gastos",
    title: "Manutenção e gastos",
    text: "Combustível, pedágio, oficina, multas e demais despesas lançadas por veículo e motorista.",
    image: SHOT("gastos"),
  },
  {
    id: "pneus",
    title: "Pneus",
    text: "Posição no eixo, km rodado e vida útil restante de cada pneu, com estoque.",
    image: SHOT("pneus"),
  },
  {
    id: "motoristas",
    title: "Motoristas",
    text: "CNH vencida ou vencendo, contato e veículo vinculado de cada motorista.",
    image: SHOT("motoristas"),
  },
  {
    id: "ranking",
    title: "Ranking de motoristas",
    text: "Nota de condução, eventos a cada 100 km e consumo de cada motorista.",
    image: SHOT("ranking"),
    tag: "Telemetria",
  },
  {
    id: "conducao",
    title: "Condução",
    text: "Frenagens, acelerações, curvas bruscas e excessos de velocidade por veículo e motorista.",
    image: SHOT("conducao"),
    tag: "Telemetria",
  },
  {
    id: "historico",
    title: "Consumo e trajetos",
    text: "Km rodado, litros, km/l e custo por km por veículo, com alerta de consumo fora do esperado.",
    image: SHOT("historico"),
    tag: "Telemetria",
  },
  {
    id: "relatorios",
    title: "Relatórios",
    text: "Custo total, km e custo médio por km no período, com exportação em PDF e Excel.",
    image: SHOT("relatorios"),
  },
];

/** Etapas do fluxo fiscal encadeado (sem dados, só o caminho). */
const FISCAL_FLOW = [
  ["NF-e", "XML do cliente"],
  ["CT-e", "Preenchido da nota"],
  ["MDF-e", "Herda os CT-e"],
  ["CIOT", "Direto na ANTT"],
];

const STEPS = [
  {
    title: "Crie a conta",
    text: `Cadastro em poucos minutos, com ${BILLING_TRIAL_DAYS} dias no plano Gestão e sem cartão.`,
  },
  {
    title: "Cadastre a frota",
    text: "Caminhões, motoristas e documentos. No Gestão Pro e no Gestão Total, a gente importa a sua planilha.",
  },
  {
    title: "Acompanhe o resultado",
    text: "Lance viagens e gastos, inclusive pelo celular, e veja custo por km e lucro sem fechar planilha no fim do mês.",
  },
];

const MODULE_GROUPS = [
  {
    title: "Frota",
    icon: "truck",
    plan: "Todos os planos",
    items: [
      "Cavalos, trucks e carretas com composição e quilometragem",
      "Motoristas com alerta de CNH vencida ou vencendo",
      "Documentos (CRLV, ANTT, seguro) com aviso de vencimento",
      "Pneus: posição no eixo, estoque e vida útil",
    ],
  },
  {
    title: "Operação",
    icon: "route",
    plan: "Todos os planos",
    items: [
      "Viagens com cliente, carga, valor do frete e lucro",
      "Despesas lançadas na estrada e custo por km",
      "Cadastro de clientes com prazo de pagamento",
      "Contas a pagar com parcelas e vencimentos (Gestão Pro e Gestão Total)",
      "Fretes a receber por cliente, com vencidos (Gestão Total)",
      "Manutenção, checklist e gastos por veículo",
      "Relatórios de custo com exportação em PDF e Excel",
      "Pacote mensal para o contador (Gestão Pro e Gestão Total)",
    ],
  },
  {
    title: "Fiscal",
    icon: "document",
    plan: "Gestão Pro e Gestão Total (ou adicional no Gestão)",
    items: [
      "CT-e emitido a partir do XML da NF-e",
      "MDF-e preenchido com os dados dos CT-e, com encerramento",
      "Contrato de frete e registro do CIOT na ANTT",
      "Averbação do seguro da carga e entrada de NF-e com estoque de peças",
    ],
  },
  {
    title: "Telemetria",
    icon: "signal",
    plan: "Adicional, com rastreador emprestado",
    items: [
      "Mapa em tempo real, trajetos, paradas e geocercas",
      "Condução: frenagens, acelerações, curvas e excessos",
      "Ranking de motoristas com nota e consumo (Gestão Total)",
      "Consumo real, km/l e alerta de queda de combustível",
      "Bloqueio remoto, identificação do motorista e dados do caminhão (FMS)",
    ],
  },
  {
    title: "Equipe e segurança",
    icon: "shield",
    plan: "Todos os planos",
    items: [
      "Perfis de administrador, operador e leitura",
      "Permissões por usuário (ex.: quem abre e encerra viagens)",
      "Auditoria de quem alterou o quê",
      "Dados de cada empresa isolados na própria conta",
    ],
  },
  {
    title: "No celular",
    icon: "device",
    plan: "Todos os planos",
    items: [
      "Funciona no navegador do celular, sem instalar nada",
      "Abrir viagem e lançar despesa direto da estrada",
      "Busca rápida por placa, motorista ou módulo",
      "Pode ser adicionado à tela inicial como aplicativo",
    ],
  },
];

const PLAN_EXTRAS = [
  {
    tag: "Adicional do Gestão",
    title: "Emissão fiscal",
    price: `+ ${formatPlanPrice(FISCAL_ADDON.mensalBrl)}/mês`,
    text: "CT-e, MDF-e, contrato de frete com CIOT e averbação para quem tem até 5 caminhões. Já incluso no Gestão Pro e no Gestão Total.",
  },
  {
    tag: "Qualquer plano",
    title: "Telemetria com rastreador",
    price: `${formatPlanPrice(TELEMETRY_COMODATO.mensalPorCaminhaoBrl)}/mês por caminhão`,
    text: `Rastreador emprestado, adesão de ${formatPlanPrice(TELEMETRY_COMODATO.adesaoPorCaminhaoBrl)} por caminhão (${formatPlanPrice(TELEMETRY_COMODATO.adesaoGestaoTotalBrl)} no Gestão Total) e contrato de ${TELEMETRY_COMODATO.fidelidadeMeses} meses.`,
  },
  {
    tag: "Atendimento",
    title: "Suporte por WhatsApp",
    price: "Incluso em todos os planos",
    text: "No Gestão Pro, importamos sua planilha de veículos e gastos. No Gestão Total, atendimento prioritário e treinamento da equipe.",
  },
];

/** Adicionais e serviços, logo abaixo dos cartões de plano. */
function PlanExtras() {
  return (
    <div className="mt-8 grid gap-4 md:grid-cols-3" aria-label="Adicionais dos planos">
      {PLAN_EXTRAS.map((x) => (
        <div key={x.title} className="flex flex-col rounded-2xl border border-border bg-slate-50 p-5">
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-secondary">{x.tag}</p>
          <h3 className="mt-2 text-base font-bold text-primary-dark">{x.title}</h3>
          <p className="mt-1 text-sm font-semibold tabular-nums text-text-primary">{x.price}</p>
          <p className="mt-2 text-sm leading-6 text-text-secondary">{x.text}</p>
        </div>
      ))}
    </div>
  );
}

function faqs(trialDays) {
  return [
    {
      q: `O que é o ${PRODUCT_NAME}?`,
      a: `${PRODUCT_NAME} é um sistema de ${PRODUCT_TAGLINE.toLowerCase()} para transportadoras: frota, viagens, gastos, manutenção, documentos, pneus e relatórios no mesmo lugar, com fiscal (CT-e, MDF-e, contrato de frete) e telemetria quando a operação precisar.`,
    },
    {
      q: `Para quem é o ${PRODUCT_NAME}?`,
      a: "Para empresas de transporte que precisam sair da planilha e acompanhar a operação com dados isolados da própria conta.",
    },
    {
      q: "Existe período de teste?",
      a: `Sim. O cadastro abre ${trialDays} dias no plano Gestão, sem cartão. Depois, você assina em Assinatura para continuar.`,
    },
    {
      q: "Posso cancelar?",
      a: "Sim. Encerre a conta ou cancele a assinatura antes do fim do trial se não quiser continuar. Clientes com Stripe gerenciam o pagamento no portal da assinatura.",
    },
    {
      q: "Quais recursos estão em cada plano?",
      a: "Gestão (R$ 249): até 5 caminhões e 2 usuários, com painel, frota, viagens, pneus, gastos, manutenção, documentos e relatórios; CT-e e MDF-e com o adicional fiscal de R$ 149/mês. Todos os planos têm suporte por WhatsApp. Gestão Pro (R$ 749, até 40 caminhões e 8 usuários) inclui CT-e, MDF-e, contrato de frete com CIOT, averbação, NF-e e estoque, com importação da sua planilha. Gestão Total (R$ 1.490, até 100 caminhões e 20 usuários) soma fretes a receber por cliente, ranking de motoristas (com telemetria), suporte prioritário, treinamento, emissão com até 5 CNPJs e telemetria com adesão pela metade. No Gestão e no Gestão Pro, a emissão é feita com 1 CNPJ. Telemetria e rastreamento são módulo adicional, fora desses planos. O registro do CIOT direto na ANTT exige o certificado A1 da empresa e a liberação da ANTT. Ordem de coleta não entra nos planos públicos.",
    },
    {
      q: "Tenho poucos caminhões e preciso emitir CT-e. Qual plano?",
      a: "O Gestão com o adicional fiscal: R$ 249 + R$ 149 por mês, para até 5 caminhões. Inclui CT-e, MDF-e, contrato de frete com CIOT e averbação. Com 6 caminhões ou mais, o Gestão Pro já traz a emissão inclusa.",
    },
    {
      q: "O que acontece quando a frota passa do limite do plano?",
      a: "O sistema avisa ao chegar no limite e você sobe de plano na tela de Assinatura, sem perder nada. Se você tinha o adicional fiscal, ele é cancelado na troca, porque o Gestão Pro e o Gestão Total já incluem a emissão.",
    },
    {
      q: "A telemetria está inclusa no plano?",
      a: "Não. A telemetria é contratada à parte, junto com qualquer plano. O rastreador é emprestado: R$ 500 de adesão e R$ 150 por mês por caminhão, com contrato mínimo de 12 meses. No Gestão Total, a adesão cai para R$ 250. Se cancelar, o rastreador é devolvido.",
    },
    {
      q: "Como funciona a contratação?",
      a: "Você escolhe o plano, cria a empresa e, se não for o teste do plano Gestão, conclui o pagamento no checkout. O identificador do plano (LID) segue do site até a assinatura.",
    },
    {
      q: "Posso trocar de plano?",
      a: "Sim. Administradores acessam Assinatura no sistema e escolhem Gestão, Gestão Pro ou Gestão Total.",
    },
    {
      q: "Meus dados ficam seguros?",
      a: "Cada empresa é um espaço isolado (tenant). Usuários só veem a frota da própria conta. Detalhes estão na política de privacidade.",
    },
  ];
}

function ArrowIcon() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 20 20"
      className="h-4 w-4 transition-transform group-hover:translate-x-0.5"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
    >
      <path
        d="M4 10h11M10.5 5.5 15 10l-4.5 4.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function CheckIcon() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 20 20"
      className="mt-0.5 h-5 w-5 shrink-0 text-secondary"
    >
      <path
        fill="currentColor"
        d="m8.2 14.7-4-4 1.4-1.4 2.6 2.6 6.2-6.2 1.4 1.4-7.6 7.6Z"
      />
    </svg>
  );
}

/** Moldura de navegador para as telas do sistema. */
function BrowserFrame({ title, children, className = "", dark = false }) {
  return (
    <div
      className={`overflow-hidden rounded-2xl border ${
        dark
          ? "border-white/10 bg-slate-900 shadow-[0_40px_120px_-20px_rgba(8,145,178,.45)]"
          : "border-border bg-white shadow-[0_24px_70px_rgba(8,26,44,.14)]"
      } ${className}`}
    >
      <div
        className={`flex items-center gap-2 border-b px-4 py-2.5 ${
          dark ? "border-white/10 bg-slate-800/80" : "border-border bg-slate-50"
        }`}
      >
        <span className="h-2.5 w-2.5 rounded-full bg-[#FF5F57]" />
        <span className="h-2.5 w-2.5 rounded-full bg-[#FEBC2E]" />
        <span className="h-2.5 w-2.5 rounded-full bg-[#28C840]" />
        <span
          className={`ml-3 truncate rounded-md px-3 py-0.5 text-[11px] font-medium ${
            dark ? "bg-white/5 text-slate-400" : "bg-white text-text-secondary"
          }`}
        >
          {title}
        </span>
      </div>
      {children}
    </div>
  );
}

function SectionHeading({ eyebrow, title, text, center = false, light = false }) {
  return (
    <div className={`max-w-2xl ${center ? "mx-auto text-center" : ""}`}>
      <p
        className={`text-xs font-bold uppercase tracking-[0.2em] ${
          light ? "text-secondary-light" : "text-secondary"
        }`}
      >
        {eyebrow}
      </p>
      <h2
        className={`mt-3 text-3xl font-bold tracking-[-0.03em] sm:text-[2.6rem] sm:leading-[1.1] ${
          light ? "text-white" : "text-primary-dark"
        }`}
      >
        {title}
      </h2>
      {text ? (
        <p
          className={`mt-4 text-base leading-7 sm:text-lg ${
            light ? "text-slate-300" : "text-text-secondary"
          }`}
        >
          {text}
        </p>
      ) : null}
    </div>
  );
}

/** Cartão da vitrine de recursos, com recorte de uma tela real. */
function ShowcaseCard({ tag, title, text, image, alt, position = "top", className = "" }) {
  return (
    <article
      className={`group flex flex-col overflow-hidden rounded-3xl border border-border bg-white transition hover:-translate-y-0.5 hover:shadow-[0_24px_60px_rgba(8,26,44,.12)] ${className}`}
    >
      <div className="p-6 sm:p-7">
        {tag ? (
          <span className="inline-flex rounded-full bg-secondary/10 px-2.5 py-1 text-[11px] font-semibold text-secondary-dark">
            {tag}
          </span>
        ) : null}
        <h3 className="mt-3 text-xl font-bold tracking-[-0.02em] text-primary-dark">
          {title}
        </h3>
        <p className="mt-2 text-sm leading-6 text-text-secondary">{text}</p>
      </div>
      {image ? (
        <div className="relative mt-auto px-6 sm:px-7">
          <img
            src={image}
            alt={alt}
            loading="lazy"
            className="h-56 w-full rounded-t-xl border border-b-0 border-border object-cover shadow-sm sm:h-64"
            style={{ objectPosition: position }}
            width={1668}
            height={1140}
          />
        </div>
      ) : null}
    </article>
  );
}

export default function Landing() {
  const location = useLocation();
  const { isAuthenticated } = useAuth();
  const { data, isError } = usePublicPlansQuery();
  const [openFaq, setOpenFaq] = useState(0);
  const [screenId, setScreenId] = useState(SCREENS[0].id);
  const screen = SCREENS.find((item) => item.id === screenId) || SCREENS[0];
  // Copy comercial usa a constante do produto — não depende de BILLING_TRIAL_DAYS
  // antigo no .env de produção (que ainda pode devolver 15 pela API).
  const trialDays = BILLING_TRIAL_DAYS;
  const plans = resolvePlanCards(data?.plans);
  const signupHref = PUBLIC_REGISTER_ENABLED ? registerHref("starter") : "/login";
  const faqItems = faqs(trialDays);

  useEffect(() => {
    trackFunnel("view_home");
  }, []);

  useEffect(() => {
    const id = location.hash.replace("#", "");
    if (!id) return undefined;
    const node = document.getElementById(id);
    if (node) {
      window.setTimeout(
        () => node.scrollIntoView({ behavior: "smooth", block: "start" }),
        80,
      );
    }
    return undefined;
  }, [location.hash]);

  const startLink = (where, children, className = "") => (
    <Link
      to={signupHref}
      onClick={() => trackFunnel("cta_start", { lid: "starter", location: where })}
      className={className}
    >
      {children}
    </Link>
  );

  return (
    <SiteLayout signupHref={signupHref}>
      <Seo
        title={`${PRODUCT_NAME} — Custo e lucro da sua transportadora em um só lugar`}
        description={`${PRODUCT_NAME} concentra frota, viagens com lucro, gastos, manutenção, pneus, documentos, CT-e, MDF-e, CIOT e telemetria. ${trialDays} dias para testar o plano Gestão, sem cartão.`}
        path="/"
      />

      {/* ───────────── Topo ───────────── */}
      <section className="relative isolate overflow-hidden bg-[#06101f] text-white">
        <div
          className="absolute inset-0 -z-10 opacity-[0.18] [background-image:linear-gradient(rgba(148,163,184,.25)_1px,transparent_1px),linear-gradient(90deg,rgba(148,163,184,.25)_1px,transparent_1px)] [background-size:56px_56px] [mask-image:radial-gradient(ellipse_at_top,black_30%,transparent_75%)]"
          aria-hidden
        />
        <div
          className="absolute -top-40 left-1/2 -z-10 h-[38rem] w-[60rem] -translate-x-1/2 rounded-full bg-secondary/25 blur-[120px]"
          aria-hidden
        />
        <div className="mx-auto grid max-w-6xl items-center gap-14 px-4 pb-20 pt-16 sm:px-6 sm:pt-20 lg:grid-cols-[1fr_1.15fr] lg:gap-10 lg:pb-28 lg:pt-24">
          <div>
            <div className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/5 px-3 py-1.5 text-xs font-semibold text-secondary-light backdrop-blur">
              <span className="relative flex h-2 w-2">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-secondary-light opacity-60 motion-reduce:hidden" />
                <span className="relative inline-flex h-2 w-2 rounded-full bg-secondary-light" />
              </span>
              Gestão feita para transportadoras
            </div>
            <h1 className="mt-6 text-[2.6rem] text-white font-bold leading-[1.04] tracking-[-0.04em] sm:text-6xl lg:text-[4.1rem]">
              Mais controle.
              <br />
              <span className="bg-gradient-to-r from-secondary-light via-cyan-300 to-emerald-300 bg-clip-text text-transparent">
                Menos improviso.
              </span>
            </h1>
            <p className="mt-6 max-w-xl text-base leading-7 text-slate-300 sm:text-lg sm:leading-8">
              Saiba quanto custa cada quilômetro e quanto sobra de cada viagem.
              Frota, gastos, manutenção, fiscal e telemetria no mesmo sistema,
              no escritório e no celular.
            </p>
            <div className="mt-9 flex flex-wrap items-center gap-3">
              {startLink(
                "hero",
                <Button
                  variant="secondary"
                  size="lg"
                  className="group gap-2 shadow-[0_10px_40px_-8px_rgba(34,211,238,.6)]"
                >
                  Começar agora <ArrowIcon />
                </Button>,
              )}
              <SalesContactButton
                location="hero"
                className="border-white/20 bg-white/5 text-white backdrop-blur hover:bg-white/10"
              />
            </div>
            <ul className="mt-8 flex flex-wrap gap-x-6 gap-y-2 text-sm text-slate-300">
              <li className="flex items-center gap-2">
                <CheckIcon /> {trialDays} dias para testar
              </li>
              <li className="flex items-center gap-2">
                <CheckIcon /> Sem cartão no cadastro
              </li>
              <li className="flex items-center gap-2">
                <CheckIcon /> Suporte por WhatsApp
              </li>
            </ul>
          </div>

          <div className="relative mx-auto w-full max-w-2xl pb-16 sm:pb-24 lg:mx-0">
            <div className="relative overflow-hidden rounded-[2rem] border border-white/10 shadow-[0_40px_120px_-20px_rgba(8,145,178,.45)]">
              <img
                src={TRUCK_IMG}
                alt="Caminhão com carreta na rodovia ao pôr do sol"
                className="block aspect-[4/3] w-full object-cover object-[60%_center]"
                width={1920}
                height={1280}
                fetchPriority="high"
              />
              <div
                className="absolute inset-0 bg-gradient-to-t from-[#06101f]/70 via-transparent to-transparent"
                aria-hidden
              />
            </div>
            <div className="absolute -bottom-2 left-3 w-[70%] sm:-left-8 sm:w-[62%]">
              <BrowserFrame title={`${PRODUCT_NAME} · Painel`} dark>
                <img
                  src={SHOT("painel")}
                  alt={`Painel do ${PRODUCT_NAME} com custo do mês, custo por km e frota`}
                  className="block w-full"
                  width={2040}
                  height={1275}
                />
              </BrowserFrame>
            </div>
            <div className="absolute right-6 top-6 hidden rounded-2xl border border-white/15 bg-slate-950/70 px-4 py-3 shadow-xl backdrop-blur-md sm:block">
              <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-emerald-300">
                Lucro por viagem
              </p>
              <p className="mt-0.5 text-sm font-medium text-white">
                Frete menos despesas, na hora
              </p>
            </div>
          </div>
        </div>
        <div className="border-t border-white/10 bg-white/[0.03]">
          <ul
            className="mx-auto grid max-w-6xl grid-cols-2 gap-x-6 gap-y-4 px-4 py-6 text-sm text-slate-300 sm:px-6 md:grid-cols-5"
            aria-label="Diferenciais"
          >
            {TRUST_ITEMS.map(([icon, label]) => (
              <li key={label} className="flex items-center gap-2.5">
                <Icon name={icon} className="h-5 w-5 shrink-0 text-secondary-light" />
                {label}
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* ───────────── Vitrine de recursos ───────────── */}
      <section className="bg-white py-20 sm:py-28" id="recursos">
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <SectionHeading
            eyebrow="Por que o ATrack"
            title="Pare de descobrir o prejuízo no fim do mês."
            text="Cada viagem, gasto e documento vira número na hora. Você enxerga o que dá lucro, o que está vencendo e quem está devendo."
          />
          <div className="mt-12 grid gap-5 lg:grid-cols-3">
            <ShowcaseCard
              className="lg:col-span-2"
              tag="Todos os planos"
              title="Lucro de cada viagem"
              text="Informe o frete e lance as despesas da estrada. O sistema mostra o lucro, a margem e o custo por km de cada viagem."
              image={SHOT("viagem-detalhe")}
              alt="Detalhe de uma viagem com frete, despesas e lucro"
              position="100% 70%"
            />
            <ShowcaseCard
              tag="Gestão Total"
              title="Fretes a receber"
              text="Quanto cada cliente deve, o que já venceu e há quantos dias."
              image={SHOT("fretes")}
              alt="Fretes a receber por cliente"
              position="0% 0%"
            />
            <article className="flex flex-col overflow-hidden rounded-3xl bg-primary-dark p-6 text-white sm:p-7">
              <span className="inline-flex w-fit rounded-full bg-white/10 px-2.5 py-1 text-[11px] font-semibold text-secondary-light">
                Gestão Pro e Gestão Total
              </span>
              <h3 className="mt-3 text-xl font-bold tracking-[-0.02em] text-white">
                Fiscal encadeado
              </h3>
              <p className="mt-2 text-sm leading-6 text-slate-300">
                Da nota do cliente ao CIOT sem redigitar: cada documento
                aproveita os dados do anterior.
              </p>
              <ol className="mt-6 space-y-2.5">
                {FISCAL_FLOW.map(([doc, hint], i) => (
                  <li
                    key={doc}
                    className="flex items-center gap-3 rounded-xl border border-white/10 bg-white/5 px-4 py-3"
                  >
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-secondary/20 text-xs font-bold text-secondary-light">
                      {i + 1}
                    </span>
                    <span className="font-semibold text-white">{doc}</span>
                    <span className="ml-auto text-xs text-slate-400">{hint}</span>
                  </li>
                ))}
              </ol>
              <p className="mt-4 text-xs text-slate-400">
                No Gestão, como adicional de {formatPlanPrice(FISCAL_ADDON.mensalBrl)}/mês.
              </p>
            </article>
            <ShowcaseCard
              className="lg:col-span-2"
              tag="Telemetria"
              title="Ranking de motoristas"
              text="Nota de condução, excessos, frenagens e consumo de cada motorista, direto do rastreador. Ideal para premiar quem economiza."
              image={SHOT("ranking")}
              alt="Ranking de motoristas com nota e consumo"
              position="0% 30%"
            />
          </div>
        </div>
      </section>

      {/* ───────────── Faixa da estrada ───────────── */}
      <section className="bg-white pb-20 sm:pb-28">
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <div className="grid overflow-hidden rounded-[2rem] bg-[#06101f] text-white lg:grid-cols-[1fr_1.15fr]">
            <div className="px-6 py-12 sm:px-12 sm:py-16 lg:py-20">
              <p className="text-xs font-bold uppercase tracking-[0.2em] text-secondary-light">
                Feito para quem vive na estrada
              </p>
              <h2 className="mt-3 text-3xl font-bold tracking-[-0.03em] text-white sm:text-4xl">
                Do pátio ao destino, cada quilômetro vira informação.
              </h2>
              <ul className="mt-7 space-y-3 text-sm text-slate-200 sm:text-base">
                {[
                  "Custo por km de cada placa e de cada viagem",
                  "Documentos e CNH com aviso antes de vencer",
                  "Com telemetria: mapa, condução e alerta de queda de combustível",
                ].map((t) => (
                  <li key={t} className="flex gap-2.5">
                    <CheckIcon />
                    <span>{t}</span>
                  </li>
                ))}
              </ul>
            </div>
            <img
              src={ESTRADA_IMG}
              alt="Caminhão bitrem em rodovia entre morros"
              className="h-64 w-full object-cover object-[35%_center] sm:h-80 lg:h-full"
              loading="lazy"
              width={1600}
              height={1066}
            />
          </div>
        </div>
      </section>

      {/* ───────────── Tour pelas telas ───────────── */}
      <section className="bg-slate-50 py-20 sm:py-28" id="produto">
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <div className="flex flex-col justify-between gap-5 sm:flex-row sm:items-end">
            <SectionHeading
              eyebrow="Conheça o sistema"
              title="Telas reais, prontas para o dia a dia."
              text="Simples para quem lança e completo para quem decide. Clique para ver cada parte."
            />
            <a
              href="#beneficios"
              className="group hidden items-center gap-2 text-sm font-semibold text-secondary sm:flex"
            >
              Ver tudo o que faz <ArrowIcon />
            </a>
          </div>
          <div className="mt-10 grid gap-6 lg:grid-cols-[16rem_1fr]">
            <div
              role="tablist"
              aria-label="Telas do sistema"
              className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 lg:mx-0 lg:flex-col lg:overflow-visible lg:px-0"
            >
              {SCREENS.map((item) => {
                const ativo = item.id === screen.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="tab"
                    aria-selected={ativo}
                    onClick={() => setScreenId(item.id)}
                    className={`shrink-0 rounded-xl px-4 py-2.5 text-left transition lg:w-full ${
                      ativo
                        ? "bg-white shadow-[0_6px_24px_rgba(8,26,44,.08)] ring-1 ring-secondary/40"
                        : "hover:bg-white/70"
                    }`}
                  >
                    <span
                      className={`flex items-center gap-2 text-sm font-semibold ${
                        ativo ? "text-primary-dark" : "text-text-secondary"
                      }`}
                    >
                      {item.title}
                      {item.tag ? (
                        <span className="rounded-full bg-secondary/10 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-secondary-dark">
                          {item.tag}
                        </span>
                      ) : null}
                    </span>
                    {ativo ? (
                      <span className="mt-1 hidden text-xs leading-5 text-text-secondary lg:block">
                        {item.text}
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </div>
            <figure className="min-w-0">
              <BrowserFrame title={`${PRODUCT_NAME} · ${screen.title}`}>
                <img
                  key={screen.id}
                  src={screen.image}
                  alt={`Tela ${screen.title} do ${PRODUCT_NAME}`}
                  className="block w-full"
                  width={1668}
                  height={screen.id === "painel" ? 1043 : 1140}
                />
              </BrowserFrame>
              <figcaption className="mt-3 text-sm leading-6 text-text-secondary lg:hidden">
                {screen.text}
              </figcaption>
              <p className="mt-2 text-xs text-text-light">
                Telas reais do sistema com dados de uma empresa de demonstração.
              </p>
            </figure>
          </div>
        </div>
      </section>

      {/* ───────────── Como começar ───────────── */}
      <section className="bg-white py-20 sm:py-28" id="como-funciona">
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <SectionHeading
            center
            eyebrow="Como começar"
            title="Em uso no mesmo dia."
            text="Sem instalação e sem treinamento longo. Se precisar, o suporte por WhatsApp ajuda."
          />
          <ol className="relative mt-14 grid gap-6 md:grid-cols-3">
            <div
              className="absolute left-[16%] right-[16%] top-6 hidden h-px bg-gradient-to-r from-transparent via-secondary/40 to-transparent md:block"
              aria-hidden
            />
            {STEPS.map((step, i) => (
              <li key={step.title} className="relative text-center">
                <span className="relative mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-primary-dark text-lg font-bold text-white shadow-lg ring-8 ring-white">
                  {i + 1}
                </span>
                <h3 className="mt-5 text-lg font-bold text-primary-dark">{step.title}</h3>
                <p className="mx-auto mt-2 max-w-xs text-sm leading-6 text-text-secondary">
                  {step.text}
                </p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* ───────────── Tudo o que faz ───────────── */}
      <section className="bg-slate-50 py-20 sm:py-28" id="beneficios">
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <SectionHeading
            eyebrow="Funcionalidades"
            title={`Tudo o que o ${PRODUCT_NAME} faz`}
            text="Do cadastro do caminhão ao manifesto fiscal. Comece pelo essencial e ative o resto quando a operação pedir."
          />
          <ul className="mt-12 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {MODULE_GROUPS.map((group) => (
              <li
                key={group.title}
                className="flex flex-col rounded-3xl border border-border bg-white p-6 transition hover:border-secondary/40 hover:shadow-[0_18px_50px_rgba(8,26,44,.08)] sm:p-7"
              >
                <div className="flex items-center gap-3">
                  <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-secondary/15 to-emerald-400/15 text-secondary-dark">
                    <Icon name={group.icon} className="h-5 w-5" />
                  </span>
                  <h3 className="text-lg font-bold text-primary-dark">{group.title}</h3>
                </div>
                <p className="mt-3 text-xs font-semibold text-secondary-dark">{group.plan}</p>
                <ul className="mt-4 space-y-2.5">
                  {group.items.map((item) => (
                    <li key={item} className="flex gap-2 text-sm leading-6 text-text-secondary">
                      <CheckIcon />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>

          <div className="relative mt-14 grid items-center gap-10 overflow-hidden rounded-[2rem] bg-[#06101f] px-6 pt-10 text-white sm:px-12 lg:grid-cols-[1fr_auto] lg:pt-0">
            <div
              className="absolute -right-20 -top-24 h-80 w-80 rounded-full bg-secondary/30 blur-[100px]"
              aria-hidden
            />
            <div className="relative lg:py-14">
              <p className="text-xs font-bold uppercase tracking-[0.2em] text-secondary-light">
                Do escritório à estrada
              </p>
              <h3 className="mt-3 text-2xl font-bold tracking-[-0.02em] text-white sm:text-3xl">
                A viagem acontece no celular. O resultado aparece no escritório.
              </h3>
              <p className="mt-4 max-w-xl text-base leading-7 text-slate-300">
                O motorista abre a viagem, lança pedágio e combustível na hora e
                encerra com o km final. O gestor já vê o custo por km e o lucro da
                viagem, sem planilha no fim do mês.
              </p>
            </div>
            <img
              src={SHOT("celular")}
              alt={`Tela de viagens do ${PRODUCT_NAME} no celular`}
              className="relative mx-auto h-[380px] w-56 rounded-t-[2rem] border-[6px] border-b-0 border-slate-700 object-cover object-top shadow-2xl sm:h-[420px] sm:w-64 lg:mt-12"
              loading="lazy"
              width={390}
              height={844}
            />
          </div>
        </div>
      </section>

      {/* ───────────── Planos ───────────── */}
      <section id="precos" className="scroll-mt-20 bg-white py-20 sm:py-28">
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <div className="flex flex-col justify-between gap-5 sm:flex-row sm:items-end">
            <SectionHeading
              eyebrow="Planos transparentes"
              title="Escolha o ritmo da sua operação."
              text="Gestão para frotas de até 5 caminhões, com emissão fiscal como adicional. Gestão Pro e Gestão Total já incluem CT-e, MDF-e, CIOT, NF-e e estoque, com atendimento mais próximo."
            />
            <Link
              to="/planos"
              className="group flex shrink-0 items-center gap-2 text-sm font-semibold text-secondary"
            >
              Comparar todos os planos <ArrowIcon />
            </Link>
          </div>
          {isError ? (
            <p className="mt-8 rounded-xl border border-border bg-slate-50 p-4 text-sm text-text-secondary">
              Exibindo os planos de referência. Confira detalhes em{" "}
              <Link to="/planos" className="font-medium text-secondary">
                /planos
              </Link>
              .
            </p>
          ) : null}
          <div className="mt-10">
            <PlanCardGrid
              plans={plans}
              isAuthenticated={isAuthenticated}
              registerEnabled={PUBLIC_REGISTER_ENABLED}
              trialDays={trialDays}
            />
          </div>
          <PlanExtras />
          <div className="mt-12">
            <PlanComparison />
          </div>
          <div className="mt-10">
            <TelemetryAddonBlock />
          </div>
        </div>
      </section>

      {/* ───────────── Perguntas ───────────── */}
      <section className="bg-slate-50 py-20 sm:py-28" id="faq">
        <div className="mx-auto grid max-w-6xl gap-10 px-4 sm:px-6 lg:grid-cols-[20rem_1fr] lg:gap-16">
          <div className="lg:sticky lg:top-28 lg:self-start">
            <SectionHeading
              eyebrow="Dúvidas?"
              title="Perguntas frequentes"
              text="Não achou a resposta? Fale com a gente."
            />
            <SalesContactButton location="faq" className="mt-6" />
          </div>
          <dl className="space-y-3">
            {faqItems.map((item, index) => {
              const isOpen = openFaq === index;
              return (
                <div
                  key={item.q}
                  className={`overflow-hidden rounded-2xl border bg-white transition ${
                    isOpen ? "border-secondary/50 shadow-sm" : "border-border"
                  }`}
                >
                  <dt>
                    <button
                      type="button"
                      aria-expanded={isOpen}
                      onClick={() => setOpenFaq(isOpen ? -1 : index)}
                      className="flex w-full items-center justify-between gap-5 p-5 text-left font-semibold text-primary-dark sm:p-6"
                    >
                      <span>{item.q}</span>
                      <span
                        className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xl font-normal transition ${
                          isOpen ? "rotate-45 bg-secondary text-white" : "bg-slate-100 text-secondary"
                        }`}
                      >
                        +
                      </span>
                    </button>
                  </dt>
                  {isOpen ? (
                    <dd className="px-5 pb-6 text-sm leading-7 text-text-secondary sm:px-6">
                      {item.a}
                    </dd>
                  ) : null}
                </div>
              );
            })}
          </dl>
        </div>
      </section>

      {/* ───────────── Chamada final ───────────── */}
      <section className="px-4 py-20 sm:px-6 sm:py-24">
        <div className="relative mx-auto max-w-6xl overflow-hidden rounded-[2rem] px-6 py-16 text-center text-white sm:px-12 sm:py-20">
          <div
            className="absolute inset-0 bg-[linear-gradient(135deg,#06101f_0%,#0b2236_55%,#0e7490_100%)]"
            aria-hidden
          />
          <div
            className="absolute inset-0 opacity-[0.15] [background-image:linear-gradient(rgba(148,163,184,.3)_1px,transparent_1px),linear-gradient(90deg,rgba(148,163,184,.3)_1px,transparent_1px)] [background-size:48px_48px]"
            aria-hidden
          />
          <div className="relative mx-auto max-w-2xl">
            <p className="text-xs font-bold uppercase tracking-[0.2em] text-secondary-light">
              Pronto para organizar a operação?
            </p>
            <h2 className="mt-4 text-3xl font-bold tracking-[-0.03em] text-white sm:text-5xl">
              Comece hoje com a frota da sua empresa.
            </h2>
            <p className="mx-auto mt-5 max-w-xl text-base leading-7 text-slate-200">
              {trialDays} dias no plano Gestão. Sem cartão no cadastro e sem
              compromisso para começar.
            </p>
            <div className="mt-8 flex flex-wrap justify-center gap-3">
              {startLink(
                "footer_cta",
                <Button
                  variant="secondary"
                  size="lg"
                  className="group gap-2 shadow-[0_10px_40px_-8px_rgba(34,211,238,.6)]"
                >
                  Começar agora <ArrowIcon />
                </Button>,
              )}
              <SalesContactButton
                location="footer_cta"
                className="border-white/30 bg-white/10 text-white hover:bg-white/20"
              />
              <Link to="/planos">
                <Button
                  variant="outline"
                  size="lg"
                  className="border-white/30 bg-white/10 text-white hover:bg-white/20"
                >
                  Ver planos
                </Button>
              </Link>
            </div>
          </div>
        </div>
      </section>
    </SiteLayout>
  );
}
