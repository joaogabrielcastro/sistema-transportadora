import React, { useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { saveAs } from "file-saver";
import { useAuth } from "../../context/AuthContext.jsx";
import { featureEnabled } from "../../utils/billing.js";
import { apiFetch } from "../../lib/apiClient.js";
import { extractApiData } from "../../utils/extractApiArray.js";
import { formatCurrency } from "../../utils/formatters";
import { useToast } from "../ui/useToast.js";
import { Alert, Button, Card, FormField } from "../ui";
import { mesAnterior, MES_VALIDO } from "../../utils/contador.js";


function Linha({ titulo, children }) {
  return (
    <div className="flex items-baseline justify-between gap-3 border-b border-border py-2 text-sm last:border-0">
      <span className="text-text-secondary">{titulo}</span>
      <span className="text-right font-medium text-text-primary">{children}</span>
    </div>
  );
}

/**
 * Pacote mensal para o contador: zip com XML/PDF de CT-e e MDF-e, resumos em
 * planilha e a planilha de gastos do mês. Gestão Pro, Gestão Total e isentos.
 */
export default function PacoteContador() {
  const { user } = useAuth();
  const toast = useToast();
  const liberado = featureEnabled(user, "pacote_contador");
  const [mes, setMes] = useState(mesAnterior);
  const [baixando, setBaixando] = useState(false);
  const mesValido = MES_VALIDO.test(mes);

  const resumo = useQuery({
    queryKey: ["reports", "pacote-contador", mes],
    enabled: liberado && mesValido,
    queryFn: async () =>
      extractApiData(await apiFetch({ method: "GET", url: "/reports/pacote-contador/resumo", params: { mes } })),
  });

  const baixar = async () => {
    setBaixando(true);
    try {
      const res = await apiFetch({
        method: "GET",
        url: "/reports/pacote-contador",
        params: { mes },
        responseType: "blob",
        skipErrorToast: true,
        timeout: 180_000,
      });
      const blob = res?.data instanceof Blob ? res.data : new Blob([res?.data], { type: "application/zip" });
      saveAs(blob, `contador-${mes}.zip`);
      toast.success("Pacote baixado. É só enviar o arquivo .zip ao contador.");
    } catch (err) {
      toast.error(err?.message || "Não foi possível gerar o pacote.");
    } finally {
      setBaixando(false);
    }
  };

  if (!liberado) {
    return (
      <Card>
        <h2 className="text-base font-semibold text-text-primary">Pacote para o contador</h2>
        <p className="mt-1 text-sm text-text-secondary">
          Um arquivo por mês com os XML e PDF de CT-e e MDF-e e a planilha de gastos, pronto para enviar à contabilidade.
          Disponível nos planos Gestão Pro e Gestão Total.
        </p>
        <Link to="/assinatura" className="mt-3 inline-block">
          <Button variant="secondary" size="sm">Ver planos</Button>
        </Link>
      </Card>
    );
  }

  const d = resumo.data;
  const vazio = d && !d.cte?.qtd && !d.mdfe?.qtd && !d.gastos?.qtd;

  return (
    <Card>
      <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
        <div className="md:max-w-sm">
          <h2 className="text-base font-semibold text-text-primary">Pacote para o contador</h2>
          <p className="mt-1 text-sm text-text-secondary">
            Um arquivo .zip com os XML e PDF de CT-e e MDF-e emitidos no mês, os resumos em planilha e os gastos lançados.
          </p>
          <div className="mt-3 max-w-[220px]">
            <FormField label="Mês" type="month" name="mes_contador" value={mes} onChange={(e) => setMes(e.target.value)} />
          </div>
        </div>

        <div className="w-full md:max-w-sm">
          {resumo.isLoading && <p className="text-sm text-text-secondary">Calculando o mês…</p>}
          {resumo.isError && <Alert type="error" message={resumo.error?.message || "Não foi possível carregar o resumo."} />}
          {d && (
            <div>
              {d.cte && (
                <Linha titulo="CT-e">
                  {d.cte.qtd} {d.cte.cancelados ? `(${d.cte.cancelados} cancelado${d.cte.cancelados > 1 ? "s" : ""})` : ""}
                  {d.cte.qtd > 0 && <span className="block text-xs font-normal text-text-secondary">Frete {formatCurrency(d.cte.valor_frete)} · ICMS {formatCurrency(d.cte.icms)}</span>}
                </Linha>
              )}
              {d.mdfe && <Linha titulo="MDF-e">{d.mdfe.qtd}</Linha>}
              {d.gastos && (
                <Linha titulo="Gastos">
                  {d.gastos.qtd} {d.gastos.qtd > 0 && <span className="block text-xs font-normal text-text-secondary">{formatCurrency(d.gastos.total)}</span>}
                </Linha>
              )}
              {!d.cte && !d.mdfe && (
                <p className="mt-2 text-xs text-text-secondary">Sem emissão fiscal ou sem permissão para ver CT-e/MDF-e: o pacote leva só os gastos.</p>
              )}
            </div>
          )}
          <Button className="mt-4 w-full" onClick={baixar} loading={baixando} disabled={!mesValido || !d || vazio}>
            Baixar pacote do mês
          </Button>
          {vazio && <p className="mt-2 text-xs text-text-secondary">Nada emitido ou lançado neste mês.</p>}
        </div>
      </div>
    </Card>
  );
}
