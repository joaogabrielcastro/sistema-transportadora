import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiFetch } from "../../lib/apiClient.js";
import { queryKeys } from "../../lib/queryKeys.js";
import { extractApiArray, extractApiData } from "../../utils/extractApiArray.js";

const clean = (params = {}) =>
  Object.fromEntries(Object.entries(params).filter(([, v]) => v !== "" && v != null));

/** Contas a pagar (gastos em aberto), com totais e agrupamento por fornecedor. */
export function useContasPagarQuery(params = {}) {
  const p = clean(params);
  return useQuery({
    queryKey: queryKeys.contasPagar.list(p),
    placeholderData: (prev) => prev,
    queryFn: async () => extractApiData(await apiFetch({ method: "GET", url: "/contas-pagar", params: p })),
  });
}

export function useFornecedoresQuery(options = {}) {
  return useQuery({
    queryKey: queryKeys.contasPagar.fornecedores,
    enabled: options.enabled !== false,
    queryFn: async () => extractApiArray(await apiFetch({ method: "GET", url: "/contas-pagar/fornecedores" })),
  });
}

export function useTiposGastosQuery(options = {}) {
  return useQuery({
    queryKey: queryKeys.manutencaoMeta.tipos,
    enabled: options.enabled !== false,
    queryFn: async () => extractApiArray(await apiFetch({ method: "GET", url: "/tipos-gastos" })),
  });
}

/** Lançar, pagar ou desfazer: atualiza contas, gastos, relatórios e alertas. */
export function useContaPagarMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ method = "POST", url, data }) => extractApiData(await apiFetch({ method, url, data })),
    onSuccess: async () => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: queryKeys.contasPagar.all }),
        qc.invalidateQueries({ queryKey: queryKeys.registros.all }),
        qc.invalidateQueries({ queryKey: ["reports"] }),
        qc.invalidateQueries({ queryKey: ["ops"] }),
      ]);
    },
  });
}
