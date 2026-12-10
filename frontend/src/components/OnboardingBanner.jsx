import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { apiFetch } from "../lib/apiClient.js";
import { Button } from "./ui";
import Icon from "./ui/Icon.jsx";

/**
 * Checklist de primeiros passos — some após concluir ou dispensar.
 * Passos em grade (numerados, os concluídos marcados no lugar), para o
 * título nunca ser espremido pelos botões em telas largas.
 */
export default function OnboardingBanner({ onDismissed, onVisibleChange }) {
  const [status, setStatus] = useState(null);
  const [loadError, setLoadError] = useState(false);
  const [busy, setBusy] = useState(false);

  const visible = Boolean(
    status && !status.dismissed && status.progress?.completed !== status.progress?.total,
  );
  useEffect(() => {
    onVisibleChange?.(visible);
  }, [visible, onVisibleChange]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await apiFetch({ url: "/ops/onboarding" });
        if (!cancelled) {
          setStatus(res.data);
          setLoadError(false);
        }
      } catch {
        if (!cancelled) setLoadError(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  if (loadError && !status) {
    return (
      <div className="mb-6 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
        Não foi possível carregar os primeiros passos. Recarregue a página ou
        continue pelo menu: cadastre um veículo, um motorista e um gasto para
        começar.
      </div>
    );
  }

  if (!status || status.dismissed) return null;
  if (status.progress?.completed === status.progress?.total) {
    return null;
  }

  const complete = async () => {
    setBusy(true);
    try {
      await apiFetch({ method: "POST", url: "/ops/onboarding/complete" });
      setStatus((s) => ({ ...s, dismissed: true }));
      onDismissed?.();
    } finally {
      setBusy(false);
    }
  };

  const steps = status.steps || [];
  const done = status.progress?.completed ?? 0;
  const total = status.progress?.total ?? steps.length;
  const pct = total > 0 ? Math.round((done / total) * 100) : 0;
  const proximo = steps.find((s) => !s.done);

  return (
    <section className="card p-4 sm:p-5" aria-labelledby="onboarding-titulo">
      <div className="flex items-start justify-between gap-4">
        <div className="flex min-w-0 items-center gap-3">
          <div
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full"
            style={{ background: `conic-gradient(#0891B2 ${pct * 3.6}deg, #E3E8EF 0deg)` }}
            aria-hidden
          >
            <span className="flex h-8 w-8 items-center justify-center rounded-full bg-white text-xs font-bold tabular-nums text-text-primary">
              {done}/{total}
            </span>
          </div>
          <div className="min-w-0">
            <h2 id="onboarding-titulo" className="text-[15px] font-semibold text-text-primary">
              Primeiros passos
            </h2>
            <p className="text-sm text-text-secondary">
              {done === 0
                ? "Configure a operação em poucos minutos."
                : `${done} de ${total} concluídos. Falta pouco.`}
            </p>
          </div>
        </div>
        <Button variant="ghost" size="sm" loading={busy} onClick={complete} className="shrink-0">
          Dispensar
        </Button>
      </div>

      <ol className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-5">
        {steps.map((step, i) => {
          const atual = proximo?.id === step.id;
          return (
            <li key={step.id}>
              <Link
                to={step.href}
                className={`group flex h-full items-start gap-3 rounded-xl border p-3 transition-colors ${
                  step.done
                    ? "border-emerald-200 bg-emerald-50/60"
                    : atual
                      ? "border-secondary bg-cyan-50/60 hover:bg-cyan-50"
                      : "border-border bg-white hover:border-border-strong hover:bg-slate-50"
                }`}
              >
                <span
                  className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold ${
                    step.done
                      ? "bg-emerald-600 text-white"
                      : atual
                        ? "bg-secondary text-white"
                        : "bg-slate-100 text-text-secondary"
                  }`}
                  aria-hidden
                >
                  {step.done ? <Icon name="check" className="h-3.5 w-3.5" /> : i + 1}
                </span>
                <span className="min-w-0">
                  <span
                    className={`block text-sm font-medium leading-5 ${
                      step.done ? "text-emerald-900" : "text-text-primary"
                    }`}
                  >
                    {step.title}
                  </span>
                  <span className="mt-0.5 block text-xs text-text-secondary">
                    {step.done ? "Concluído" : atual ? "Próximo passo →" : "Começar →"}
                  </span>
                </span>
              </Link>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
