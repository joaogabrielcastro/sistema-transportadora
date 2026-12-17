import React, { useState } from "react";
import PropTypes from "prop-types";
import { useQuery } from "@tanstack/react-query";
import { Modal } from "../ui";
import { apiFetch } from "../../lib/apiClient.js";
import { queryKeys } from "../../lib/queryKeys.js";
import { extractApiArray } from "../../utils/extractApiArray.js";
import { DespesaModal } from "./ViagemModals.jsx";

/**
 * Atalho "Despesa de viagem": escolhe a viagem em andamento e abre o
 * lançamento da despesa. Com uma viagem só, vai direto ao lançamento.
 */
export default function DespesaRapida({ isOpen, onClose, financeiroVisivel }) {
  const [escolhida, setEscolhida] = useState(null);
  const params = { status: "em_andamento", limit: 100 };
  const { data: viagens = [], isLoading } = useQuery({
    queryKey: [...queryKeys.viagens.list(params), "despesa-rapida"],
    enabled: isOpen,
    queryFn: async () => {
      const res = await apiFetch({ method: "GET", url: "/viagens", params });
      return res?.data?.items ?? extractApiArray(res);
    },
  });
  const viagem = escolhida || (viagens.length === 1 ? viagens[0] : null);
  const fechar = () => {
    setEscolhida(null);
    onClose();
  };

  if (isOpen && viagem) {
    return <DespesaModal viagem={viagem} isOpen onClose={fechar} financeiroVisivel={financeiroVisivel} />;
  }
  return (
    <Modal isOpen={isOpen} onClose={fechar} title="Despesa de viagem" size="md">
      {isLoading ? (
        <p className="text-sm text-text-secondary">Carregando viagens…</p>
      ) : viagens.length === 0 ? (
        <p className="text-sm text-text-secondary">
          Nenhuma viagem em andamento. A despesa da estrada é lançada numa viagem iniciada; outros gastos vão em
          Manutenção e gastos.
        </p>
      ) : (
        <>
          <p className="mb-3 text-sm text-text-secondary">Em qual viagem foi a despesa?</p>
          <ul className="divide-y divide-border rounded-lg border border-border">
            {viagens.map((v) => (
              <li key={v.id}>
                <button
                  type="button"
                  className="flex w-full items-center gap-3 px-4 py-3 text-left text-sm hover:bg-slate-50"
                  onClick={() => setEscolhida(v)}
                >
                  <span className="plate">{v.caminhao?.placa || "—"}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium text-text-primary">
                      nº {v.numero} · {v.origem} → {v.destino}
                    </span>
                    <span className="block text-xs text-text-secondary">{v.motorista?.nome || ""}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </Modal>
  );
}

DespesaRapida.propTypes = {
  isOpen: PropTypes.bool,
  onClose: PropTypes.func.isRequired,
  financeiroVisivel: PropTypes.bool,
};
