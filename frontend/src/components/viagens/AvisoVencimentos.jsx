import React from "react";
import PropTypes from "prop-types";
import { useQuery } from "@tanstack/react-query";
import { Alert } from "../ui";
import { apiFetch } from "../../lib/apiClient.js";
import { queryKeys } from "../../lib/queryKeys.js";
import { extractApiArray } from "../../utils/extractApiArray.js";
import { formatDate } from "../../utils/formatters.js";
import { diasAte } from "../../utils/vencimentos.js";
import { useAuth } from "../../context/AuthContext.jsx";
import { PERMISSIONS, userHasPermission } from "../../utils/permissions.js";

const DIAS_AVISO = 15;

const situacao = (dias) => (dias < 0 ? `venceu em` : dias === 0 ? "vence hoje," : `vence em ${dias} dia${dias === 1 ? "" : "s"},`);

/**
 * Ao abrir uma viagem: avisa CNH do motorista e documentos do caminhão
 * vencidos ou vencendo. Não bloqueia; só mostra antes de sair.
 */
export default function AvisoVencimentos({ caminhao, motorista, ativo }) {
  const { user } = useAuth();
  const podeDocs = userHasPermission(user, PERMISSIONS.DOCS_READ);
  const placa = caminhao?.placa;
  const { data: docs = [] } = useQuery({
    queryKey: queryKeys.caminhoes.documentos(placa),
    enabled: Boolean(ativo && podeDocs && placa),
    queryFn: async () =>
      extractApiArray(await apiFetch({ method: "GET", url: `/caminhoes/${encodeURIComponent(placa)}/documentos` })),
  });

  const itens = [];
  const cnhDias = diasAte(motorista?.cnh_validade);
  if (cnhDias != null && cnhDias <= DIAS_AVISO) {
    itens.push({ chave: "cnh", vencido: cnhDias < 0, texto: `CNH de ${motorista.nome} ${situacao(cnhDias)} ${formatDate(motorista.cnh_validade)}` });
  }
  for (const d of docs) {
    const dias = diasAte(d.validade_em);
    if (dias == null || dias > DIAS_AVISO) continue;
    const nome = d.tipo_documento || d.nome_original || "Documento";
    itens.push({ chave: `d${d.id}`, vencido: dias < 0, texto: `${nome} de ${placa} ${situacao(dias)} ${formatDate(d.validade_em)}` });
  }
  if (!itens.length) return null;
  const algumVencido = itens.some((i) => i.vencido);

  return (
    <Alert
      type={algumVencido ? "error" : "warning"}
      title={algumVencido ? "Documento vencido nesta viagem" : "Documento vencendo"}
    >
      <ul className="list-disc space-y-0.5 pl-4">
        {itens.map((i) => (
          <li key={i.chave}>{i.texto}</li>
        ))}
      </ul>
      <p className="mt-1">A viagem pode ser aberta; confira antes de sair para evitar multa.</p>
    </Alert>
  );
}

AvisoVencimentos.propTypes = {
  caminhao: PropTypes.object,
  motorista: PropTypes.object,
  ativo: PropTypes.bool,
};
