import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiFetch } from "../../lib/apiClient.js";
import { queryKeys } from "../../lib/queryKeys.js";
import { extractApiArray, extractApiData } from "../../utils/extractApiArray.js";

const clean = (params = {}) =>
  Object.fromEntries(Object.entries(params).filter(([, v]) => v !== "" && v != null));

export function useClientesQuery(params = {}, options = {}) {
  const p = clean(params);
  return useQuery({
    queryKey: queryKeys.clientes.list(p),
    enabled: options.enabled !== false,
    placeholderData: (prev) => prev,
    queryFn: async () => extractApiArray(await apiFetch({ method: "GET", url: "/clientes", params: p })),
  });
}

export function useClienteQuery(id, options = {}) {
  return useQuery({
    queryKey: queryKeys.clientes.detail(id),
    enabled: Boolean(id) && options.enabled !== false,
    queryFn: async () => extractApiData(await apiFetch({ method: "GET", url: `/clientes/${id}` })),
  });
}

/** Cria, edita, desativa ou exclui: atualiza clientes, viagens e o fiscal (tomador). */
export function useClienteMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ method, url, data }) => extractApiData(await apiFetch({ method, url, data })),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: queryKeys.clientes.all });
      await qc.invalidateQueries({ queryKey: queryKeys.viagens.all });
      await qc.invalidateQueries({ queryKey: ["fiscal"] });
    },
  });
}
