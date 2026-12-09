import React, { useMemo } from "react";
import PropTypes from "prop-types";
import { Link } from "react-router-dom";
import Icon from "../ui/Icon.jsx";
import { useViagensResumoQuery } from "../../hooks/queries/useViagensQueries.js";
import { fmtMoney, fmtPct, periodoDias } from "../../utils/viagens.js";

function ModuloCard({ icon, titulo, descricao, numero, numeroLabel, to, acao, destaque, tom = "blue" }) {
  const tons = {
    blue: "bg-blue-50 text-blue-700 ring-blue-100",
    cyan: "bg-cyan-50 text-cyan-700 ring-cyan-100",
    slate: "bg-slate-100 text-slate-600 ring-slate-200",
  };
  return (
    <Link
      to={to}
      className={`card group flex items-start gap-4 p-4 transition-colors hover:bg-slate-50 sm:p-5 ${
        destaque ? "" : "border-dashed"
      }`}
    >
      <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ring-1 ring-inset ${tons[tom]}`}>
        <Icon name={icon} className="h-5 w-5" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-baseline justify-between gap-3">
          <span className="text-[15px] font-semibold text-text-primary">{titulo}</span>
          {numero != null ? (
            <span className="shrink-0 text-right">
              <span className="text-xl font-semibold tabular-nums text-text-primary">{numero}</span>
              <span className="block text-[11px] text-text-secondary">{numeroLabel}</span>
            </span>
          ) : null}
        </span>
        <span className="mt-0.5 block text-sm leading-5 text-text-secondary">{descricao}</span>
        <span className="mt-2 inline-flex items-center gap-1 text-sm font-semibold text-secondary-dark group-hover:underline">
          {acao} <span aria-hidden>→</span>
        </span>
      </span>
    </Link>
  );
}

ModuloCard.propTypes = {
  icon: PropTypes.string.isRequired,
  titulo: PropTypes.string.isRequired,
  descricao: PropTypes.string.isRequired,
  numero: PropTypes.node,
  numeroLabel: PropTypes.string,
  to: PropTypes.string.isRequired,
  acao: PropTypes.string.isRequired,
  destaque: PropTypes.bool,
  tom: PropTypes.string,
};

/**
 * Faixa "Sua operação" do painel: os módulos de dia a dia que o cliente pode
 * não ter descoberto ainda (Viagens e Telemetria).
 */
/**
 * Telemetria ativa já aparece no card "Frota agora"; aqui ela só entra como
 * convite para quem ainda não contratou o módulo.
 */
export default function ModulosOperacao({ verViagens, criarViagem, telemetriaAtiva }) {
  const params = useMemo(() => periodoDias(30), []);
  const resumo = useViagensResumoQuery(params, { enabled: verViagens, refetchInterval: false });
  if (!verViagens && telemetriaAtiva) return null;
  const r = resumo.data;

  return (
    <section aria-labelledby="sua-operacao" className="space-y-3">
      <h2 id="sua-operacao" className="text-sm font-semibold uppercase tracking-[0.08em] text-text-secondary">
        Sua operação
      </h2>
      <div className="grid gap-3 md:grid-cols-2">
        {verViagens ? (
          <ModuloCard
            icon="route"
            titulo="Viagens"
            descricao={
              r && (r.em_andamento || r.finalizadas)
                ? r.lucro != null
                  ? `${r.finalizadas ?? 0} finalizada(s) nos últimos 30 dias, com lucro de ${fmtMoney(r.lucro)} (${fmtPct(r.margem_pct)}).`
                  : `${r.finalizadas ?? 0} finalizada(s) nos últimos 30 dias. Despesas de cada viagem no mesmo lugar.`
                : "Registre a saída do caminhão, as despesas da estrada e a chegada. O custo por viagem sai sozinho."
            }
            numero={r ? r.em_andamento ?? 0 : null}
            numeroLabel="na estrada agora"
            to={criarViagem && !(r?.em_andamento || r?.finalizadas) ? "/viagens?nova=1" : "/viagens"}
            acao={criarViagem && !(r?.em_andamento || r?.finalizadas) ? "Registrar a primeira viagem" : "Abrir viagens"}
            destaque
            tom="blue"
          />
        ) : null}
        {!telemetriaAtiva ? (
          <ModuloCard
            icon="signal"
            titulo="Telemetria (módulo adicional)"
            descricao="Rastreamento ao vivo, consumo medido no motor, furto de diesel e bloqueio remoto, direto no ATrack."
            to="/planos"
            acao="Conhecer o módulo"
            tom="slate"
          />
        ) : null}
      </div>
    </section>
  );
}

ModulosOperacao.propTypes = {
  verViagens: PropTypes.bool,
  criarViagem: PropTypes.bool,
  telemetriaAtiva: PropTypes.bool,
};
