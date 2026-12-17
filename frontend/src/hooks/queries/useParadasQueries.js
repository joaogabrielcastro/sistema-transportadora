import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiFetch } from "../../lib/apiClient.js";
import { queryKeys } from "../../lib/queryKeys.js";
import { extractApiArray, extractApiData } from "../../utils/extractApiArray.js";

/** Paradas de um caminhão (ou só as abertas da frota). */
export function useParadasQuery(params = {}, options = {}) {
  const p = Object.fromEntries(Object.entries(params).filter(([, v]) => v !== "" && v != null));
  return useQuery({
    queryKey: queryKeys.paradas.list(p),
    enabled: options.enabled !== false,
    queryFn: async () => extractApiArray(await apiFetch({ method: "GET", url: "/paradas", params: p })),
  });
}

/** Disponibilidade da frota hoje: parados, em viagem e disponíveis. */
export function useDisponibilidadeQuery(options = {}) {
  return useQuery({
    queryKey: queryKeys.paradas.disponibilidade,
    enabled: options.enabled !== false,
    queryFn: async () => extractApiData(await apiFetch({ method: "GET", url: "/paradas/disponibilidade" })),
  });
}

export function useParadaMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ method, url, data }) => extractApiData(await apiFetch({ method, url, data })),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: queryKeys.paradas.all });
    },
  });
}
