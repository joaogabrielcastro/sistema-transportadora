import React, { useEffect, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { Button } from "../components/ui";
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

const HERO_IMG = "/images/landing-hero-truck.jpg";
const ESTRADA_IMG = "/images/landing-estrada.jpg";
const SHOT = (nome) => `/images/sistema/${nome}.jpg`;

const HERO_HIGHLIGHTS = [
  ["01", "Tudo em um só lugar", "Frota, viagens, gastos, manutenção, pneus e documentos sem planilha solta."],
  ["02", "Custo de verdade", "Custo por km da frota, de cada placa e de cada viagem."],
  ["03", "Teste sem cartão", `${BILLING_TRIAL_DAYS} dias no plano Gestão para validar na sua operação.`],
];

/** Telas reais do sistema (empresa de demonstração). */
const SCREENS = [
  {
    id: "painel",
    title: "Painel",
    text: "Custo do mês, custo por km, frota agora e as pendências que precisam de atenção hoje.",
    image: SHOT("painel"),
  },
  {
    id: "viagens",
    title: "Viagens",
    text: "Saída, chegada, km rodado, despesas na estrada e custo por km de cada viagem.",
    image: SHOT("viagens"),
  },
  {
    id: "viagem",
    title: "Detalhe da viagem",
    text: "Despesas por categoria, histórico e encerramento com km final em uma tela.",
    image: SHOT("viagem-detalhe"),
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
    id: "conducao",
    title: "Condução",
    text: "Frenagens, acelerações, curvas bruscas e excessos de velocidade por veículo e motorista.",
    image: SHOT("conducao"),
    addon: true,
  },
  {
    id: "historico",
    title: "Consumo e trajetos",
    text: "Km rodado, litros, km/l e custo por km por veículo, com alerta de consumo fora do esperado.",
    image: SHOT("historico"),
    addon: true,
  },
  {
    id: "relatorios",
    title: "Relatórios",
    text: "Custo total, km e custo médio por km no período, com exportação em PDF e Excel.",
    image: SHOT("relatorios"),
  },
];

const MODULE_GROUPS = [
  {
    title: "Frota",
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
    plan: "Todos os planos",
    items: [
      "Viagens com cliente, carga, valor do frete e lucro",
      "Despesas lançadas na estrada e custo por km",
      "Fretes a receber por cliente, com vencidos (Gestão Total)",
      "Manutenção, checklist e gastos por veículo",
      "Relatórios de custo com exportação em PDF e Excel",
      "Pacote mensal para o contador (Gestão Pro e Gestão Total)",
    ],
  },
  {
    title: "Fiscal",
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
      className="h-4 w-4"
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
      className="h-5 w-5 shrink-0 text-secondary"
    >
      <path
        fill="currentColor"
        d="m8.2 14.7-4-4 1.4-1.4 2.6 2.6 6.2-6.2 1.4 1.4-7.6 7.6Z"
      />
    </svg>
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

  return (
    <SiteLayout signupHref={signupHref}>
      <Seo
        title={`${PRODUCT_NAME} — Controle sua transportadora em um só lugar`}
        description={`${PRODUCT_NAME} concentra frota, viagens, gastos, manutenção, pneus, documentos, fiscal e telemetria. ${trialDays} dias para testar o plano Gestão.`}
        path="/"
      />

      <section className="relative isolate min-h-[720px] overflow-hidden bg-primary-dark lg:min-h-[760px]">
        <img
          src={HERO_IMG}
          alt="Caminhão em operação na rodovia"
          className="absolute inset-0 h-full w-full object-cover object-[68%_center]"
          width={1920}
          height={1080}
          fetchPriority="high"
        />
        <div
          className="absolute inset-0 bg-[radial-gradient(circle_at_75%_38%,rgba(255,255,255,.12),transparent_27%),linear-gradient(90deg,#081a2c_0%,rgba(8,26,44,.96)_35%,rgba(8,26,44,.45)_72%,rgba(8,26,44,.2)_100%)]"
          aria-hidden
        />
        <div
          className="absolute inset-x-0 bottom-0 h-32 bg-gradient-to-t from-primary-dark/40 to-transparent"
          aria-hidden
        />
        <div className="relative mx-auto flex min-h-[720px] max-w-6xl items-center px-4 py-20 sm:px-6 lg:min-h-[760px]">
          <div className="max-w-2xl pt-10">
            <div className="mb-6 inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/10 px-3 py-1.5 text-xs font-semibold uppercase tracking-[0.16em] text-secondary-light backdrop-blur-sm">
              <span className="h-1.5 w-1.5 rounded-full bg-secondary-light" />{" "}
              Gestão feita para transportadoras
            </div>
            <h1 className="max-w-3xl text-4xl font-bold leading-[1.06] tracking-[-0.035em] text-white sm:text-6xl lg:text-[4.5rem]">
              Mais controle.
              <br />
              <span className="text-secondary-light">Menos improviso.</span>
            </h1>
            <p className="mt-6 max-w-xl text-base leading-7 text-slate-200 sm:text-lg">
              O {PRODUCT_NAME} conecta frota, viagens, gastos, manutenção,
              pneus, documentos, fiscal e telemetria para sua transportadora
              saber quanto custa cada quilômetro, todos os dias.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link
                to={signupHref}
                onClick={() =>
                  trackFunnel("cta_start", { lid: "starter", location: "hero" })
                }
              >
                <Button
                  variant="secondary"
                  size="lg"
                  className="group gap-2 shadow-lg shadow-secondary/20"
                >
                  Começar agora <ArrowIcon />
                </Button>
              </Link>
              <SalesContactButton
                location="hero"
                className="border-white/25 bg-white/10 text-white backdrop-blur-sm hover:bg-white/20"
              />
              <a href="#produto">
                <Button
                  variant="outline"
                  size="lg"
                  className="border-white/25 bg-white/10 text-white backdrop-blur-sm hover:bg-white/20"
                >
                  Ver como funciona
                </Button>
              </a>
            </div>
            <div className="mt-7 flex flex-wrap gap-x-6 gap-y-2 text-sm text-slate-200">
              <span className="flex items-center gap-2">
                <CheckIcon /> {trialDays} dias para testar
              </span>
              <span className="flex items-center gap-2">
                <CheckIcon /> Sem cartão no cadastro
              </span>
              <span className="flex items-center gap-2">
                <CheckIcon /> Gestão até 5 caminhões
              </span>
            </div>
          </div>
        </div>
        <div className="absolute bottom-7 right-6 hidden rounded-2xl border border-white/15 bg-white/10 p-4 text-white backdrop-blur-md lg:block">
          <p className="text-xs uppercase tracking-[0.16em] text-slate-300">
            Custo por km
          </p>
          <p className="mt-1 text-sm font-semibold">
            Da frota, de cada placa e de cada viagem.
          </p>
        </div>
      </section>

      <section
        className="relative z-10 -mt-8 mx-auto max-w-6xl px-4 sm:px-6"
        aria-label="Benefícios principais"
      >
        <div className="grid overflow-hidden rounded-2xl border border-border bg-white shadow-[0_18px_60px_rgba(8,26,44,.12)] sm:grid-cols-3">
          {HERO_HIGHLIGHTS.map(([number, title, text]) => (
            <div
              key={number}
              className="border-b border-border p-5 last:border-0 sm:border-b-0 sm:border-r sm:last:border-r-0 sm:p-6"
            >
              <p className="text-xs font-bold tracking-[0.18em] text-secondary">
                {number}
              </p>
              <p className="mt-2 font-semibold text-primary-dark">{title}</p>
              <p className="mt-1 text-sm leading-relaxed text-text-secondary">
                {text}
              </p>
            </div>
          ))}
        </div>
      </section>

      <section className="bg-white py-20 sm:py-28" id="produto">
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <div className="grid items-end gap-6 lg:grid-cols-[1fr_auto]">
            <div className="max-w-2xl">
              <p className="text-xs font-bold uppercase tracking-[0.2em] text-secondary">
                O produto
              </p>
              <h2 className="mt-3 text-3xl font-bold tracking-[-0.025em] text-primary-dark sm:text-4xl">
                A operação inteira no seu campo de visão.
              </h2>
              <p className="mt-4 text-base leading-7 text-text-secondary">
                Simples de usar no dia a dia e completo o bastante para a
                rotina de uma transportadora — da frota aos indicadores.
              </p>
            </div>
            <a
              href="#beneficios"
              className="hidden items-center gap-2 text-sm font-semibold text-secondary transition hover:gap-3 sm:flex"
            >
              Explorar recursos <ArrowIcon />
            </a>
          </div>
          <div className="mt-10 grid gap-6 lg:grid-cols-[17rem_1fr]">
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
                    className={`shrink-0 rounded-xl border px-4 py-3 text-left transition lg:w-full ${
                      ativo
                        ? "border-secondary bg-secondary/10 shadow-sm"
                        : "border-border bg-white hover:border-secondary/40"
                    }`}
                  >
                    <span className="flex items-center gap-2 text-sm font-semibold text-primary-dark">
                      {item.title}
                      {item.addon ? (
                        <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-text-secondary">
                          Telemetria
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
              <div className="overflow-hidden rounded-2xl border border-border bg-white shadow-[0_24px_70px_rgba(8,26,44,.16)]">
                <div className="flex items-center gap-2 border-b border-border bg-slate-50 px-4 py-2.5">
                  <span className="h-2.5 w-2.5 rounded-full bg-slate-300" />
                  <span className="h-2.5 w-2.5 rounded-full bg-slate-300" />
                  <span className="h-2.5 w-2.5 rounded-full bg-slate-300" />
                  <span className="ml-2 truncate text-xs font-medium text-text-secondary">
                    {PRODUCT_NAME} · {screen.title}
                  </span>
                </div>
                <img
                  key={screen.id}
                  src={screen.image}
                  alt={`Tela ${screen.title} do ${PRODUCT_NAME}`}
                  className="block w-full"
                  width={1360}
                  height={screen.id === "painel" ? 850 : 760}
                />
              </div>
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

      <section className="bg-slate-50 py-20 sm:py-28" id="beneficios">
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <div className="max-w-2xl">
            <p className="text-xs font-bold uppercase tracking-[0.2em] text-secondary">
              Funcionalidades
            </p>
            <h2 className="mt-3 text-3xl font-bold tracking-[-0.025em] text-primary-dark sm:text-4xl">
              Tudo o que o {PRODUCT_NAME} faz
            </h2>
            <p className="mt-4 text-base leading-7 text-text-secondary">
              Do cadastro do caminhão ao manifesto fiscal. Comece pelo
              essencial e ative o resto quando a operação pedir.
            </p>
          </div>
          <ul className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {MODULE_GROUPS.map((group) => (
              <li
                key={group.title}
                className="flex flex-col rounded-2xl border border-border bg-white p-6"
              >
                <div className="flex items-start justify-between gap-3">
                  <h3 className="text-lg font-semibold text-primary-dark">
                    {group.title}
                  </h3>
                  <span className="shrink-0 rounded-full bg-secondary/10 px-2.5 py-1 text-[11px] font-semibold text-secondary">
                    {group.plan}
                  </span>
                </div>
                <ul className="mt-4 space-y-2.5">
                  {group.items.map((item) => (
                    <li
                      key={item}
                      className="flex gap-2 text-sm leading-6 text-text-secondary"
                    >
                      <CheckIcon />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>

          <div className="mt-12 grid items-center gap-10 overflow-hidden rounded-3xl bg-primary-dark px-6 pt-10 text-white sm:px-10 lg:grid-cols-[1fr_auto] lg:pt-0">
            <div className="lg:py-12">
              <p className="text-xs font-bold uppercase tracking-[0.2em] text-secondary-light">
                Do escritório à estrada
              </p>
              <h3 className="mt-3 text-2xl font-bold tracking-[-0.02em] text-white sm:text-3xl">
                A viagem acontece no celular. O custo aparece no escritório.
              </h3>
              <p className="mt-4 max-w-xl text-base leading-7 text-slate-300">
                Abra a viagem, lance pedágio e combustível na hora e encerre
                com o km final. O painel do gestor já mostra o custo por km da
                viagem, sem planilha no fim do mês.
              </p>
            </div>
            <img
              src={SHOT("celular")}
              alt={`Tela de viagens do ${PRODUCT_NAME} no celular`}
              className="mx-auto h-[380px] w-56 rounded-t-[2rem] border-[6px] border-b-0 border-slate-700 object-cover object-top shadow-2xl sm:h-[420px] sm:w-64 lg:mt-10"
              loading="lazy"
              width={390}
              height={844}
            />
          </div>
        </div>
      </section>

      <section
        id="precos"
        className="scroll-mt-20 border-y border-border bg-white py-20 sm:py-28"
      >
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <div className="flex flex-col justify-between gap-5 sm:flex-row sm:items-end">
            <div className="max-w-2xl">
              <p className="text-xs font-bold uppercase tracking-[0.2em] text-secondary">
                Planos transparentes
              </p>
              <h2 className="mt-3 text-3xl font-bold tracking-[-0.025em] text-primary-dark sm:text-4xl">
                Escolha o ritmo da sua operação.
              </h2>
              <p className="mt-4 text-base leading-7 text-text-secondary">
                Gestão para frotas de até 5 caminhões, com emissão fiscal como
                adicional. Gestão Pro e Gestão Total já incluem CT-e, MDF-e, CIOT,
                NF-e e estoque, com atendimento mais próximo. Comece pelo
                essencial e evolua quando precisar.
              </p>
            </div>
            <Link
              to="/planos"
              className="flex items-center gap-2 text-sm font-semibold text-secondary hover:gap-3"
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

      <section className="bg-slate-50 py-20 sm:py-28" id="faq">
        <div className="mx-auto max-w-4xl px-4 sm:px-6">
          <div className="text-center">
            <p className="text-xs font-bold uppercase tracking-[0.2em] text-secondary">
              Dúvidas?
            </p>
            <h2 className="mt-3 text-3xl font-bold tracking-[-0.025em] text-primary-dark sm:text-4xl">
              Perguntas frequentes
            </h2>
          </div>
          <dl className="mt-10 space-y-3">
            {faqItems.map((item, index) => {
              const isOpen = openFaq === index;
              return (
                <div
                  key={item.q}
                  className={`overflow-hidden rounded-2xl border bg-white transition ${
                    isOpen
                      ? "border-secondary/50 shadow-sm"
                      : "border-border"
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
                        className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-slate-100 text-xl font-normal text-secondary transition-transform ${
                          isOpen ? "rotate-45" : ""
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

      <section className="relative overflow-hidden py-24 text-white sm:py-32">
        <img
          src={ESTRADA_IMG}
          alt=""
          className="absolute inset-0 h-full w-full object-cover"
          loading="lazy"
          width={1600}
          height={900}
        />
        <div className="absolute inset-0 bg-primary-dark/85" aria-hidden />
        <div className="relative mx-auto max-w-3xl px-4 text-center sm:px-6">
          <p className="text-xs font-bold uppercase tracking-[0.2em] text-secondary-light">
            Pronto para organizar a operação?
          </p>
          <h2 className="mt-4 text-3xl font-bold tracking-[-0.025em] text-white sm:text-5xl">
            Comece com a frota da sua empresa.
          </h2>
          <p className="mx-auto mt-5 max-w-xl text-base leading-7 text-slate-200">
            {trialDays} dias no plano Gestão. Sem cartão no cadastro e sem
            compromisso para começar.
          </p>
          <div className="mt-8 flex flex-wrap justify-center gap-3">
            <Link
              to={signupHref}
              onClick={() =>
                trackFunnel("cta_start", {
                  lid: "starter",
                  location: "footer_cta",
                })
              }
            >
              <Button
                variant="secondary"
                size="lg"
                className="gap-2 shadow-lg shadow-secondary/20"
              >
                Começar agora <ArrowIcon />
              </Button>
            </Link>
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
      </section>
    </SiteLayout>
  );
}
