import React, { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import PageLayout from "../components/layout/PageLayout.jsx";
import Breadcrumbs from "../components/layout/Breadcrumbs.jsx";
import { Alert, Card, PageHeader, Tabs } from "../components/ui";
import { apiFetch, parseApiError } from "../lib/apiClient.js";
import { extractApiArray, extractApiData } from "../utils/extractApiArray.js";
import {
  useApiMutation,
  useCiotListQuery,
  useCteListQuery,
  useFiscalEmpresasQuery,
  useMdfeListQuery,
} from "../hooks";
import CiotForm from "../components/fiscal/CiotForm.jsx";
import CiotList from "../components/fiscal/CiotList.jsx";
import FiscalDocDetailModal from "../components/fiscal/FiscalDocDetailModal.jsx";
import CancelarDocModal from "../components/fiscal/CancelarDocModal.jsx";
import FiscalSimulacaoModal from "../components/fiscal/FiscalSimulacaoModal.jsx";
import { numeroCiotDoContrato } from "../utils/contratoFrete.js";

function textoErroProvedor(parsed, raw) {
  const partes = [];
  if (parsed?.message) partes.push(parsed.message);
  const detalhes = raw?.details;
  if (Array.isArray(detalhes)) partes.push(...detalhes.map(String));
  else if (detalhes && typeof detalhes === "object")
    partes.push(JSON.stringify(detalhes, null, 2));
  if (parsed?.fieldErrors)
    partes.push(
      ...Object.entries(parsed.fieldErrors).map(([k, v]) => `${k}: ${v}`),
    );
  return partes.join("\n");
}

export default function FiscalCiot() {
  const { post } = useApiMutation();
  const [searchParams, setSearchParams] = useSearchParams();
  const [tab, setTab] = useState(
    searchParams.get("aba") === "lista" ? "lista" : "contrato",
  );
  const [msg, setMsg] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [simulando, setSimulando] = useState(false);
  const [registrando, setRegistrando] = useState(false);
  const [simulacao, setSimulacao] = useState({
    open: false,
    loading: false,
    resultado: null,
    erro: null,
  });
  const [caminhoes, setCaminhoes] = useState([]);
  const [motoristas, setMotoristas] = useState([]);

  const contratosQuery = useCiotListQuery();
  const contratos = useMemo(
    () => contratosQuery.data || [],
    [contratosQuery.data],
  );
  const empresasQuery = useFiscalEmpresasQuery();
  const empresas = useMemo(
    () => empresasQuery.data || [],
    [empresasQuery.data],
  );
  const mdfesQuery = useMdfeListQuery();
  const mdfes = useMemo(() => mdfesQuery.data || [], [mdfesQuery.data]);
  // CT-e autorizados: o contrato de frete pode ser preenchido a partir deles.
  const ctesQuery = useCteListQuery({ status: "processado" });
  const ctes = useMemo(() => ctesQuery.data || [], [ctesQuery.data]);

  const [detalhe, setDetalhe] = useState({
    open: false,
    loading: false,
    doc: null,
    erro: null,
  });
  const [cancelar, setCancelar] = useState({ open: false, row: null });
  const [cancelando, setCancelando] = useState(false);
  const [encerrando, setEncerrando] = useState(false);

  useEffect(() => {
    const next = new URLSearchParams(searchParams);
    if (tab === "lista") next.set("aba", tab);
    else next.delete("aba");
    if (next.toString() !== searchParams.toString()) {
      setSearchParams(next, { replace: true });
    }
  }, [searchParams, setSearchParams, tab]);

  useEffect(() => {
    let ativo = true;
    Promise.all([
      apiFetch({ url: "/caminhoes", params: { page: 1, limit: 500 } }),
      apiFetch({ url: "/motoristas" }),
    ])
      .then(([cRes, mRes]) => {
        if (!ativo) return;
        setCaminhoes(extractApiArray(cRes));
        setMotoristas(extractApiArray(mRes));
      })
      .catch(() => {});
    return () => {
      ativo = false;
    };
  }, []);

  const handleSalvarContrato = async (payload) => {
    setEnviando(true);
    setMsg("");
    try {
      const res = await apiFetch({
        method: "POST",
        url: "/fiscal/contratos-frete",
        data: payload,
      });
      const doc = extractApiData(res);
      setMsg(
        `Contrato de frete #${String(doc?.id || "").padStart(6, "0")} salvo. ` +
          "Registre o CIOT quando a operação exigir.",
      );
      contratosQuery.refetch();
      setTab("lista");
    } catch (err) {
      const parsed = await parseApiError(err);
      setDetalhe({
        open: true,
        loading: false,
        doc: null,
        erro:
          textoErroProvedor(parsed, err?.response?.data) ||
          "Falha ao salvar o contrato de frete",
      });
    } finally {
      setEnviando(false);
    }
  };

  const handleSimular = async (payload) => {
    setSimulando(true);
    setSimulacao({ open: true, loading: true, resultado: null, erro: null });
    setMsg("");
    try {
      const res = await apiFetch({
        method: "POST",
        url: "/fiscal/contratos-frete/simular",
        data: payload,
      });
      const data = extractApiData(res);
      setSimulacao({
        open: true,
        loading: false,
        resultado: data,
        erro: null,
      });
      setMsg("Simulação concluída — nada foi enviado à ANTT.");
    } catch (err) {
      const parsed = await parseApiError(err);
      setSimulacao({
        open: true,
        loading: false,
        resultado: null,
        erro:
          textoErroProvedor(parsed, err?.response?.data) ||
          "Falha ao simular o registro de CIOT",
      });
    } finally {
      setSimulando(false);
    }
  };

  const handleVerDetalhe = async (row) => {
    setDetalhe({ open: true, loading: true, doc: null, erro: null });
    try {
      const res = await apiFetch({ url: `/fiscal/contratos-frete/${row.id}` });
      setDetalhe({
        open: true,
        loading: false,
        doc: extractApiData(res),
        erro: null,
      });
    } catch (err) {
      const parsed = await parseApiError(err);
      setDetalhe({
        open: true,
        loading: false,
        doc: row,
        erro: parsed.message || "Falha ao carregar o contrato de frete",
      });
    }
  };

  const handleRegistrarCiot = async (row) => {
    if (
      !window.confirm(
        `Registrar o CIOT do contrato #${String(row.id).padStart(6, "0")} na ANTT?`,
      )
    )
      return;
    setRegistrando(true);
    try {
      const res = await post(`/fiscal/contratos-frete/${row.id}/ciot`, {});
      const doc = extractApiData(res) || res;
      setMsg(
        `CIOT registrado: ${numeroCiotDoContrato(doc) || "número pendente na consulta"}.`,
      );
      contratosQuery.refetch();
      if (detalhe.open) handleVerDetalhe(row);
    } catch {
      /* toast automático */
    } finally {
      setRegistrando(false);
    }
  };

  const handleConfirmarCancelamento = async (justificativa) => {
    if (!cancelar.row) return;
    setCancelando(true);
    try {
      await post(
        `/fiscal/contratos-frete/${cancelar.row.id}/ciot/cancelar`,
        { justificativa },
      );
      setCancelar({ open: false, row: null });
      contratosQuery.refetch();
    } catch {
      /* toast automático */
    } finally {
      setCancelando(false);
    }
  };

  const handleEncerrar = async (row) => {
    const numeroCiot = numeroCiotDoContrato(row);
    if (!numeroCiot) return;
    if (
      !window.confirm(
        `Encerrar o CIOT ${numeroCiot}? A ação é enviada ao provedor e não cancela o contrato de frete.`,
      )
    )
      return;
    setEncerrando(true);
    try {
      await post(`/fiscal/contratos-frete/${row.id}/ciot/encerrar`);
      contratosQuery.refetch();
    } catch {
      /* toast automático */
    } finally {
      setEncerrando(false);
    }
  };

  return (
    <PageLayout className="space-y-6">
      <Breadcrumbs
        items={[
          { label: "Início", to: "/" },
          { label: "Contrato de Frete" },
        ]}
      />
      <PageHeader
        title="Contrato de Frete"
        subtitle="Crie a operação de transporte e, quando necessário, registre o CIOT dessa operação na ANTT."
      />

      {msg && (
        <Alert
          type="success"
          message={msg}
          dismissible
          onClose={() => setMsg("")}
        />
      )}
      {contratosQuery.isError && (
        <Alert type="error" message="Falha ao carregar os contratos de frete." />
      )}
      {empresasQuery.isError && (
        <Alert
          type="error"
          message="Falha ao carregar a empresa fiscal. Sem isso o contrato e o CIOT ficam incompletos."
        />
      )}

      <Tabs
        tabs={[
          { id: "contrato", label: "Novo contrato" },
          { id: "lista", label: `Contratos (${contratos.length})` },
        ]}
        activeTab={tab}
        onChange={setTab}
      />

      {tab === "contrato" && (
        <CiotForm
          empresas={empresas}
          caminhoes={caminhoes}
          motoristas={motoristas}
          mdfes={mdfes}
          ctes={ctes}
          submitting={enviando}
          simulating={simulando}
          onSubmit={handleSalvarContrato}
          onSimular={handleSimular}
        />
      )}

      {tab === "lista" && (
        <Card>
          <CiotList
            items={contratos}
            caminhoes={caminhoes}
            loading={contratosQuery.isLoading || encerrando || registrando}
            onView={handleVerDetalhe}
            onCancel={(row) => setCancelar({ open: true, row })}
            onEncerrar={handleEncerrar}
            onRegistrarCiot={handleRegistrarCiot}
          />
        </Card>
      )}

      <FiscalDocDetailModal
        isOpen={detalhe.open}
        onClose={() =>
          setDetalhe({ open: false, loading: false, doc: null, erro: null })
        }
        loading={detalhe.loading}
        doc={detalhe.doc}
        erro={detalhe.erro}
        tipo="contrato"
        onRegistrarCiot={
          detalhe.doc ? () => handleRegistrarCiot(detalhe.doc) : undefined
        }
        registrandoCiot={registrando}
      />

      <CancelarDocModal
        isOpen={cancelar.open}
        onClose={() => setCancelar({ open: false, row: null })}
        onConfirm={handleConfirmarCancelamento}
        loading={cancelando}
        titulo="Cancelar CIOT"
        descricao="O cancelamento do CIOT é enviado ao provedor (prazo de 24h após o início da viagem) e não cancela o contrato de frete."
      />

      <FiscalSimulacaoModal
        isOpen={simulacao.open}
        onClose={() =>
          setSimulacao({
            open: false,
            loading: false,
            resultado: null,
            erro: null,
          })
        }
        loading={simulacao.loading}
        resultado={simulacao.resultado}
        erro={simulacao.erro}
      />
    </PageLayout>
  );
}
