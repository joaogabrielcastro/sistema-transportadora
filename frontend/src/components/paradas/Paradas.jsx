import React, { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Link } from "react-router-dom";
import PropTypes from "prop-types";
import { Alert, Button, Card, FormField, Modal } from "../ui";
import Icon from "../ui/Icon.jsx";
import { parseApiError } from "../../lib/apiClient.js";
import { useToast } from "../ui/useToast.js";
import { useDisponibilidadeQuery, useParadaMutation, useParadasQuery } from "../../hooks/queries/useParadasQueries.js";
import { fromLocalInput, toLocalInput } from "../../utils/viagens.js";
import { useAuth } from "../../context/AuthContext.jsx";
import { PERMISSIONS, userHasPermission } from "../../utils/permissions.js";

const MOTIVOS_PARADA = [
  { value: "oficina", label: "Oficina / manutenção" },
  { value: "sinistro", label: "Sinistro / acidente" },
  { value: "documentacao", label: "Documentação" },
  { value: "sem_motorista", label: "Sem motorista" },
  { value: "outro", label: "Outro" },
];

const TZ = "America/Sao_Paulo";
const fmtDia = (iso) =>
  iso ? new Date(iso).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", year: "2-digit", timeZone: TZ }) : "—";
/** Data (AAAA-MM-DD) no horário de Brasília, para o campo de data. */
const diaBrasilia = (iso) => (iso ? new Date(iso).toLocaleDateString("en-CA", { timeZone: TZ }) : "");
const diasTexto = (n) => (n === 0 ? "desde hoje" : n === 1 ? "há 1 dia" : `há ${n} dias`);

/** "Volta prevista 20/12" ou "Previsão vencida (18/12)". */
function Previsao({ parada }) {
  if (!parada.previsao_saida) return <span className="text-text-secondary">Sem previsão de volta</span>;
  return parada.atrasada ? (
    <span className="font-medium text-red-700">Previsão vencida ({fmtDia(parada.previsao_saida)})</span>
  ) : (
    <span>Volta prevista {fmtDia(parada.previsao_saida)}</span>
  );
}
Previsao.propTypes = { parada: PropTypes.object.isRequired };

/** Marcar como parado (novo) ou editar a parada aberta. */
export function ParadaModal({ isOpen, onClose, caminhao, parada }) {
  const toast = useToast();
  const mutation = useParadaMutation();
  const vazio = () => ({
    motivo: parada?.motivo || "oficina",
    descricao: parada?.descricao || "",
    local: parada?.local || "",
    inicio: toLocalInput(parada?.inicio ? new Date(parada.inicio) : undefined),
    previsao_saida: diaBrasilia(parada?.previsao_saida),
  });
  const [form, setForm] = useState(vazio);
  const [error, setError] = useState("");
  useEffect(() => {
    if (isOpen) {
      setForm(vazio());
      setError("");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, parada?.id]);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  const submit = async (e) => {
    e.preventDefault();
    setError("");
    const data = {
      motivo: form.motivo,
      descricao: form.descricao.trim() || null,
      local: form.local.trim() || null,
      inicio: fromLocalInput(form.inicio),
      // Fim do dia da previsão, no horário de Brasília.
      previsao_saida: form.previsao_saida ? `${form.previsao_saida}T23:59:00-03:00` : null,
    };
    try {
      if (parada) {
        await mutation.mutateAsync({ method: "PATCH", url: `/paradas/${parada.id}`, data });
        toast.success("Parada atualizada");
      } else {
        await mutation.mutateAsync({ method: "POST", url: "/paradas", data: { ...data, caminhao_id: caminhao.id } });
        toast.success(`${caminhao.placa} marcado como parado`);
      }
      onClose();
    } catch (err) {
      setError((await parseApiError(err)).message);
    }
  };

  if (!caminhao) return null;
  return createPortal(
    <Modal isOpen={isOpen} onClose={mutation.isPending ? undefined : onClose} title={parada ? `Parada do ${caminhao.placa}` : `Marcar ${caminhao.placa} como parado`}>
      <form onSubmit={submit} className="space-y-4">
        {error ? <Alert type="error" message={error} /> : null}
        <FormField label="Motivo" name="motivo" type="select" value={form.motivo} onChange={set("motivo")} options={MOTIVOS_PARADA} required />
        <FormField
          label="O que aconteceu (opcional)"
          name="descricao"
          type="textarea"
          rows={2}
          value={form.descricao}
          onChange={set("descricao")}
          placeholder="Troca de embreagem, aguardando peça…"
          maxLength={500}
        />
        <FormField label="Onde está (opcional)" name="local" value={form.local} onChange={set("local")} placeholder="Oficina, pátio, cidade…" maxLength={160} />
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField label="Parado desde" name="inicio" type="datetime-local" value={form.inicio} onChange={set("inicio")} required />
          <FormField
            label="Previsão de volta (opcional)"
            name="previsao_saida"
            type="date"
            value={form.previsao_saida}
            onChange={set("previsao_saida")}
            helperText="O painel avisa quando a previsão passar."
          />
        </div>
        <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button type="button" variant="outline" onClick={onClose} disabled={mutation.isPending}>
            Cancelar
          </Button>
          <Button type="submit" loading={mutation.isPending}>
            {parada ? "Salvar" : "Marcar como parado"}
          </Button>
        </div>
      </form>
    </Modal>,
    document.body,
  );
}
ParadaModal.propTypes = { isOpen: PropTypes.bool, onClose: PropTypes.func.isRequired, caminhao: PropTypes.object, parada: PropTypes.object };

/** Cartão "Situação" na página do veículo: disponível ou parado, com histórico. */
export function SituacaoCaminhaoCard({ caminhao, canWrite }) {
  const toast = useToast();
  const query = useParadasQuery({ caminhao_id: caminhao?.id }, { enabled: Boolean(caminhao?.id) });
  const mutation = useParadaMutation();
  const [modal, setModal] = useState(false);
  const paradas = query.data || [];
  const aberta = paradas.find((p) => p.aberta) || null;
  const anteriores = paradas.filter((p) => !p.aberta).slice(0, 3);

  const liberar = async () => {
    try {
      await mutation.mutateAsync({ method: "POST", url: `/paradas/${aberta.id}/liberar`, data: {} });
      toast.success(`${caminhao.placa} liberado`);
    } catch (err) {
      toast.error((await parseApiError(err)).message);
    }
  };

  if (!caminhao?.id) return null;
  return (
    <Card
      title="Situação"
      subtitle={aberta ? undefined : "Marque quando o caminhão ficar parado (oficina, sinistro, documentação)."}
      action={
        canWrite ? (
          aberta ? (
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="outline" onClick={() => setModal(true)}>
                Editar
              </Button>
              <Button size="sm" onClick={liberar} loading={mutation.isPending}>
                Liberar caminhão
              </Button>
            </div>
          ) : (
            <Button size="sm" variant="outline" onClick={() => setModal(true)}>
              Marcar como parado
            </Button>
          )
        ) : null
      }
    >
      {query.isLoading ? (
        <div className="h-10 animate-pulse rounded bg-slate-100" />
      ) : aberta ? (
        <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm">
          <p className="font-semibold text-amber-900">
            Parado · {aberta.motivo_label} · {diasTexto(aberta.dias_parado)}
          </p>
          {aberta.descricao ? <p className="mt-1 text-amber-900">{aberta.descricao}</p> : null}
          <p className="mt-1 text-amber-800">
            {aberta.local ? `${aberta.local} · ` : ""}desde {fmtDia(aberta.inicio)} · <Previsao parada={aberta} />
          </p>
        </div>
      ) : (
        <p className="flex items-center gap-2 text-sm font-medium text-emerald-700">
          <span className="h-2 w-2 rounded-full bg-emerald-500" aria-hidden /> Disponível
        </p>
      )}
      {anteriores.length ? (
        <div className="mt-3">
          <p className="text-xs font-medium text-text-secondary">Últimas paradas</p>
          <ul className="mt-1 space-y-1 text-sm">
            {anteriores.map((p) => (
              <li key={p.id} className="flex flex-wrap justify-between gap-x-3">
                <span>
                  {p.motivo_label}
                  {p.descricao ? ` · ${p.descricao}` : ""}
                </span>
                <span className="tabular-nums text-text-secondary">
                  {fmtDia(p.inicio)} a {fmtDia(p.fim)} · {p.dias_parado} {p.dias_parado === 1 ? "dia" : "dias"}
                </span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      <ParadaModal isOpen={modal} onClose={() => setModal(false)} caminhao={caminhao} parada={aberta} />
    </Card>
  );
}
SituacaoCaminhaoCard.propTypes = { caminhao: PropTypes.object, canWrite: PropTypes.bool };

/** Painel: quantos caminhões estão disponíveis, em viagem e parados hoje. */
export function DisponibilidadeFrotaCard() {
  const { data, isLoading, error } = useDisponibilidadeQuery();
  if (error) return null;
  const itens = [
    { key: "disponiveis", label: "Disponíveis", dot: "bg-emerald-500" },
    { key: "em_viagem", label: "Em viagem", dot: "bg-sky-500" },
    { key: "parados", label: "Parados", dot: "bg-amber-500" },
  ];
  const paradas = data?.paradas || [];
  return (
    <section className="card p-4 sm:p-5" aria-labelledby="disponibilidade-frota">
      <div className="flex items-center justify-between gap-3">
        <h2 id="disponibilidade-frota" className="text-[13px] font-medium text-text-secondary">
          Disponibilidade da frota hoje
        </h2>
        {data ? <span className="text-xs text-text-secondary">{data.total} veículos</span> : null}
      </div>
      {isLoading ? (
        <div className="mt-3 h-12 animate-pulse rounded bg-slate-100" />
      ) : (
        <>
          <dl className="mt-3 grid grid-cols-3 gap-2">
            {itens.map((it) => (
              <div key={it.key}>
                <dt className="flex items-center gap-1.5 text-[11px] text-text-secondary">
                  <span className={`h-1.5 w-1.5 rounded-full ${it.dot}`} aria-hidden />
                  {it.label}
                </dt>
                <dd className="text-xl font-semibold tabular-nums text-text-primary">{data?.[it.key] ?? 0}</dd>
              </div>
            ))}
          </dl>
          {paradas.length ? (
            <ul className="mt-3 divide-y divide-border border-t border-border text-sm">
              {paradas.map((p) => (
                <li key={p.id} className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 py-2">
                  <Link to={`/caminhao/${encodeURIComponent(p.placa)}`} className="font-mono font-semibold text-secondary-dark hover:underline">
                    {p.placa}
                  </Link>
                  <span className="order-last w-full text-text-secondary sm:order-none sm:w-auto sm:min-w-0 sm:flex-1 sm:truncate">
                    {p.motivo_label}
                    {p.descricao ? ` · ${p.descricao}` : ""} · {diasTexto(p.dias_parado)}
                  </span>
                  <span className="text-xs">
                    <Previsao parada={p} />
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-2 flex items-center gap-1.5 text-xs text-text-secondary">
              <Icon name="check" className="h-3.5 w-3.5 text-emerald-600" /> Nenhum caminhão parado.
            </p>
          )}
        </>
      )}
    </section>
  );
}

/**
 * Aviso ao abrir viagem com o caminhão parado (oficina, sinistro…). Não
 * bloqueia: quem pode editar a frota libera o caminhão ali mesmo.
 */
export function AvisoCaminhaoParado({ caminhaoId, ativo }) {
  const { user } = useAuth();
  const podeVer = userHasPermission(user, PERMISSIONS.FROTA_READ);
  const podeLiberar = podeVer && userHasPermission(user, PERMISSIONS.FROTA_WRITE);
  const { data: abertas = [] } = useParadasQuery({ abertas: true }, { enabled: Boolean(ativo && podeVer) });
  const mutation = useParadaMutation();
  const toast = useToast();
  const parada = caminhaoId ? abertas.find((p) => String(p.caminhao_id) === String(caminhaoId)) : null;
  if (!parada) return null;

  const liberar = async () => {
    try {
      await mutation.mutateAsync({ method: "POST", url: `/paradas/${parada.id}/liberar`, data: {} });
      toast.success(`${parada.placa || "Caminhão"} liberado`);
    } catch (err) {
      toast.error((await parseApiError(err)).message);
    }
  };

  return (
    <Alert type="warning" title={`${parada.placa || "Este caminhão"} está parado: ${parada.motivo_label}`}>
      <p>
        Desde {fmtDia(parada.inicio)} · <Previsao parada={parada} />. Se ele já voltou, libere antes de sair.
      </p>
      {podeLiberar ? (
        <Button type="button" size="sm" variant="secondary" className="mt-2" onClick={liberar} loading={mutation.isPending}>
          Liberar caminhão
        </Button>
      ) : null}
    </Alert>
  );
}

AvisoCaminhaoParado.propTypes = {
  caminhaoId: PropTypes.oneOfType([PropTypes.string, PropTypes.number]),
  ativo: PropTypes.bool,
};

/**
 * No lançamento de manutenção: marcar o caminhão como parado na oficina,
 * ou liberar a parada aberta quando o serviço terminou. A ação roda
 * depois que a manutenção é salva (ver ManutencaoGastos).
 */
export function ParadaNaManutencao({ caminhaoId, acao, onChange }) {
  const { user } = useAuth();
  const pode = userHasPermission(user, PERMISSIONS.FROTA_READ) && userHasPermission(user, PERMISSIONS.FROTA_WRITE);
  const { data: abertas = [] } = useParadasQuery({ abertas: true }, { enabled: Boolean(pode && caminhaoId) });
  if (!pode || !caminhaoId) return null;
  const parada = abertas.find((p) => String(p.caminhao_id) === String(caminhaoId)) || null;
  const marcado = parada ? acao === "liberar" : acao === "parar";
  const toggle = (e) =>
    onChange({
      parada_acao: e.target.checked ? (parada ? "liberar" : "parar") : "",
      parada_id: e.target.checked && parada ? parada.id : null,
    });

  return (
    <label className="flex items-start gap-3 rounded-lg border border-border bg-slate-50 px-4 py-3 text-sm sm:col-span-2 lg:col-span-3">
      <input type="checkbox" className="mt-0.5 h-4 w-4" checked={marcado} onChange={toggle} />
      <span>
        {parada ? (
          <>
            <span className="font-medium text-text-primary">Serviço concluído: liberar o caminhão</span>
            <span className="block text-text-secondary">
              Está parado desde {fmtDia(parada.inicio)} ({parada.motivo_label}). Ao salvar, volta a ficar disponível.
            </span>
          </>
        ) : (
          <>
            <span className="font-medium text-text-primary">O caminhão ficou parado na oficina</span>
            <span className="block text-text-secondary">
              Ao salvar, ele aparece como parado no painel até você liberar.
            </span>
          </>
        )}
      </span>
    </label>
  );
}

ParadaNaManutencao.propTypes = {
  caminhaoId: PropTypes.oneOfType([PropTypes.string, PropTypes.number]),
  acao: PropTypes.string,
  onChange: PropTypes.func.isRequired,
};
