import React, { useState } from "react";
import PropTypes from "prop-types";
import { useQuery } from "@tanstack/react-query";
import { Alert, Button } from "../ui";
import { apiFetch } from "../../lib/apiClient.js";
import { queryKeys } from "../../lib/queryKeys.js";
import { extractApiArray } from "../../utils/extractApiArray.js";
import { useAuth } from "../../context/AuthContext.jsx";
import { PERMISSIONS, userHasPermission } from "../../utils/permissions.js";
import { DespesaModal } from "./ViagemModals.jsx";

/**
 * Ao lançar um gasto em Manutenção e gastos: se o caminhão está em viagem,
 * oferece lançar a despesa na viagem (entra no lucro dela e no histórico).
 * Um lugar só para lançar, sem duplicar a despesa.
 */
export default function ViagemAbertaAviso({ caminhaoId, onLancado }) {
  const { user } = useAuth();
  const pode =
    userHasPermission(user, PERMISSIONS.VIAGENS_READ) &&
    userHasPermission(user, PERMISSIONS.VIAGENS_DESPESAS_CREATE);
  const [aberto, setAberto] = useState(false);
  const params = { status: "em_andamento", caminhao_id: caminhaoId, limit: 1 };
  const { data: viagens = [] } = useQuery({
    queryKey: [...queryKeys.viagens.list(params), "aberta"],
    enabled: Boolean(pode && caminhaoId),
    queryFn: async () => {
      const res = await apiFetch({ method: "GET", url: "/viagens", params });
      return res?.data?.items ?? extractApiArray(res);
    },
  });
  const v = caminhaoId ? viagens[0] : null;
  if (!pode || !v) return null;
  const fin = userHasPermission(user, PERMISSIONS.VIAGENS_FINANCEIRO);

  // Ocupa a linha inteira da grade do formulário.
  return (
    <div className="sm:col-span-2 lg:col-span-3">
      <Alert type="info" title={`Este caminhão está em viagem: nº ${v.numero} · ${v.origem} → ${v.destino}`}>
        <p>Despesa da estrada (diesel, pedágio, Arla, chapa)? Lance na viagem para entrar no lucro dela.</p>
        <Button type="button" size="sm" variant="secondary" className="mt-2" onClick={() => setAberto(true)}>
          Lançar na viagem nº {v.numero}
        </Button>
      </Alert>
      <DespesaModal
        viagem={v}
        isOpen={aberto}
        onClose={() => {
          setAberto(false);
          onLancado?.();
        }}
        financeiroVisivel={fin}
      />
    </div>
  );
}

ViagemAbertaAviso.propTypes = {
  caminhaoId: PropTypes.oneOfType([PropTypes.string, PropTypes.number]),
  onLancado: PropTypes.func,
};
