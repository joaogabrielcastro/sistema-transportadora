import React, { useCallback, useEffect, useId, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import PageLayout from "../components/layout/PageLayout.jsx";
import Breadcrumbs from "../components/layout/Breadcrumbs.jsx";
import {
  Card,
  Button,
  FormField,
  PageHeader,
  LoadingSpinner,
  Tabs,
  Alert,
  SearchableSelect,
} from "../components/ui";
import { useApiMutation, useDebouncedValue } from "../hooks";
import Pagination from "../components/Pagination.jsx";
import { apiFetch, parseApiError } from "../lib/apiClient.js";
import {
  extractApiArray,
  extractApiData,
} from "../utils/extractApiArray.js";
import { formatCaminhaoOptions } from "../utils/caminhaoOptions.js";
import { EMPRESA_FROTA_OPTIONS_OBRIGATORIA } from "../utils/empresasFrota.js";
import NotaManualForm from "../components/NotaManualForm.jsx";
import NotaDetailModal from "../components/NotaDetailModal.jsx";
import { formatUnitPrice } from "../utils/formatters.js";

function formatMoney(value) {
  if (value == null || value === "") return "—";
  return Number(value).toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL",
  });
}

function FileDropField({
  label,
  hint,
  accept,
  file,
  onFile,
  required = false,
}) {
  const inputId = useId();
  const [dragging, setDragging] = useState(false);

  const pick = (list) => {
    const next = list?.[0] || null;
    onFile(next);
  };

  return (
    <div>
      <label
        htmlFor={inputId}
        className="mb-1.5 block text-sm font-medium text-text-secondary"
      >
        {label}
        {required && <span className="ml-1 text-danger">*</span>}
      </label>
      <label
        htmlFor={inputId}
        onDragEnter={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={(e) => {
          e.preventDefault();
          setDragging(false);
        }}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          pick(e.dataTransfer.files);
        }}
        className={`flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed px-4 py-8 text-center transition-colors ${
          dragging
            ? "border-secondary bg-secondary/5"
            : file
              ? "border-secondary/40 bg-secondary/5"
              : "border-border bg-gray-50 hover:border-secondary/40 hover:bg-white"
        }`}
      >
        <svg
          className={`mb-2 h-8 w-8 ${
            file ? "text-secondary" : "text-text-light"
          }`}
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
          aria-hidden="true"
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth={1.5}
            d="M7 16a4 4 0 01-.88-7.903A5 5 0 1115.9 6L16 6a5 5 0 011 9.9M15 13l-3-3m0 0l-3 3m3-3v12"
          />
        </svg>
        {file ? (
          <>
            <p className="text-sm font-medium text-text-primary break-all">
              {file.name}
            </p>
            <p className="mt-1 text-xs text-text-secondary">
              {(file.size / 1024).toFixed(1)} KB · clique para trocar
            </p>
          </>
        ) : (
          <>
            <p className="text-sm font-medium text-text-primary">
              Arraste o arquivo ou clique para escolher
            </p>
            <p className="mt-1 text-xs text-text-secondary">{hint}</p>
          </>
        )}
        <input
          id={inputId}
          type="file"
          accept={accept}
          className="sr-only"
          onChange={(e) => pick(e.target.files)}
        />
      </label>
      {file && (
        <button
          type="button"
          className="mt-2 text-xs font-medium text-danger hover:underline"
          onClick={() => onFile(null)}
        >
          Remover arquivo
        </button>
      )}
    </div>
  );
}

const NOTAS_PAGE_SIZE = 50;
const PRODUTOS_PAGE_SIZE = 50;

const NotasEstoque = () => {
  const { post, put } = useApiMutation();
  const [searchParams, setSearchParams] = useSearchParams();
  const validTabs = ["importar", "manual", "estoque", "notas"];
  const initialTab = validTabs.includes(searchParams.get("aba"))
    ? searchParams.get("aba")
    : "importar";
  const [tab, setTab] = useState(initialTab);
  const [xmlFile, setXmlFile] = useState(null);
  const [pdfFile, setPdfFile] = useState(null);
  const [preview, setPreview] = useState(null);
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [importing, setImporting] = useState(false);
  const [notas, setNotas] = useState([]);
  const [notasPage, setNotasPage] = useState(
    Math.max(1, Number(searchParams.get("pagina_notas")) || 1),
  );
  const [notasTotal, setNotasTotal] = useState(0);
  const [notasCadastradas, setNotasCadastradas] = useState(0);
  const [loadingNotas, setLoadingNotas] = useState(false);
  const [notasTick, setNotasTick] = useState(0);
  const [produtos, setProdutos] = useState([]);
  const [produtosPage, setProdutosPage] = useState(
    Math.max(1, Number(searchParams.get("pagina_estoque")) || 1),
  );
  const [produtosTotal, setProdutosTotal] = useState(0);
  const [produtosTick, setProdutosTick] = useState(0);
  const [buscaEstoque, setBuscaEstoque] = useState(searchParams.get("produto") || "");
  const [produtosOpcoes, setProdutosOpcoes] = useState([]);
  const [buscaProdutoOpcoes, setBuscaProdutoOpcoes] = useState("");
  const [loadingLists, setLoadingLists] = useState(false);
  const [baixa, setBaixa] = useState({
    produto_id: "",
    quantidade: "",
    motivo: "",
    caminhao_id: "",
  });
  const [msg, setMsg] = useState("");
  const [erro, setErro] = useState("");
  const [caminhoes, setCaminhoes] = useState([]);
  const [previewCaminhaoId, setPreviewCaminhaoId] = useState("");
  const [previewEmpresa, setPreviewEmpresa] = useState("");
  const [previewEmpresaErro, setPreviewEmpresaErro] = useState("");
  const [filtroEstoqueCaminhao, setFiltroEstoqueCaminhao] = useState(searchParams.get("caminhao") || "");
  const [buscaNotas, setBuscaNotas] = useState(searchParams.get("nota") || "");
  const debouncedBuscaNotas = useDebouncedValue(buscaNotas, 300);
  const debouncedBuscaEstoque = useDebouncedValue(buscaEstoque, 300);
  const debouncedBuscaProdutoOpcoes = useDebouncedValue(buscaProdutoOpcoes, 300);
  const [savingManual, setSavingManual] = useState(false);
  const [notaDetalhe, setNotaDetalhe] = useState(null);
  const [loadingNota, setLoadingNota] = useState(false);
  const [editingNota, setEditingNota] = useState(false);
  const [savingEdit, setSavingEdit] = useState(false);

  useEffect(() => {
    const next = new URLSearchParams(searchParams);
    if (tab !== "importar") next.set("aba", tab);
    else next.delete("aba");
    const values = {
      nota: debouncedBuscaNotas.trim(),
      produto: debouncedBuscaEstoque.trim(),
      caminhao: filtroEstoqueCaminhao,
      pagina_notas: notasPage > 1 ? String(notasPage) : "",
      pagina_estoque: produtosPage > 1 ? String(produtosPage) : "",
    };
    Object.entries(values).forEach(([key, value]) => {
      if (value) next.set(key, value);
      else next.delete(key);
    });
    if (next.toString() !== searchParams.toString()) {
      setSearchParams(next, { replace: true });
    }
  }, [debouncedBuscaEstoque, debouncedBuscaNotas, filtroEstoqueCaminhao, notasPage, produtosPage, searchParams, setSearchParams, tab]);

  const loadLists = useCallback(async () => {
    try {
      const cRes = await apiFetch({ url: "/caminhoes?limit=500" });
      setCaminhoes(extractApiArray(cRes));
    } catch (e) {
      const parsed = await parseApiError(e);
      setErro(parsed.message || "Falha ao carregar listas");
    }
  }, []);

  useEffect(() => {
    loadLists();
  }, [loadLists]);

  const buscaNotasRef = useRef(debouncedBuscaNotas);
  const estoqueFiltroRef = useRef({
    termo: debouncedBuscaEstoque,
    caminhao: filtroEstoqueCaminhao,
  });

  useEffect(() => {
    const buscaMudou = buscaNotasRef.current !== debouncedBuscaNotas;
    if (buscaMudou) {
      buscaNotasRef.current = debouncedBuscaNotas;
      if (notasPage !== 1) {
        setNotasPage(1);
        return undefined;
      }
    }

    let cancelled = false;
    const termo = debouncedBuscaNotas.trim();

    (async () => {
      setLoadingNotas(true);
      try {
        const params = new URLSearchParams({
          page: String(notasPage),
          limit: String(NOTAS_PAGE_SIZE),
        });
        if (termo) params.set("termo", termo);
        const res = await apiFetch({ url: `/notas-fiscais?${params}` });
        if (cancelled) return;
        const lista = extractApiArray(res);
        const total = Number(res?.pagination?.totalItems);
        const totalNotas = Number.isFinite(total) ? total : lista.length;
        setNotas(lista);
        setNotasTotal(totalNotas);
        if (!termo) setNotasCadastradas(totalNotas);
      } catch (e) {
        if (cancelled) return;
        const parsed = await parseApiError(e);
        setErro(parsed.message || "Falha ao carregar notas");
      } finally {
        if (!cancelled) setLoadingNotas(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [notasPage, debouncedBuscaNotas, notasTick]);

  useEffect(() => {
    const anterior = estoqueFiltroRef.current;
    const filtroMudou =
      anterior.termo !== debouncedBuscaEstoque ||
      anterior.caminhao !== filtroEstoqueCaminhao;
    if (filtroMudou) {
      estoqueFiltroRef.current = {
        termo: debouncedBuscaEstoque,
        caminhao: filtroEstoqueCaminhao,
      };
      if (produtosPage !== 1) {
        setProdutosPage(1);
        return undefined;
      }
    }

    let cancelled = false;
    (async () => {
      setLoadingLists(true);
      try {
        const params = new URLSearchParams({
          page: String(produtosPage),
          limit: String(PRODUTOS_PAGE_SIZE),
        });
        const termo = debouncedBuscaEstoque.trim();
        if (termo) params.set("termo", termo);
        if (filtroEstoqueCaminhao) {
          params.set("caminhao_id", filtroEstoqueCaminhao);
          params.set("somente_caminhao", "1");
        }
        const res = await apiFetch({ url: `/notas-fiscais/produtos?${params}` });
        if (cancelled) return;
        const lista = extractApiArray(res);
        const total = Number(res?.pagination?.totalItems);
        setProdutos(lista);
        setProdutosTotal(Number.isFinite(total) ? total : lista.length);
      } catch (e) {
        if (cancelled) return;
        const parsed = await parseApiError(e);
        setErro(parsed.message || "Falha ao carregar estoque");
      } finally {
        if (!cancelled) setLoadingLists(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [produtosPage, debouncedBuscaEstoque, filtroEstoqueCaminhao, produtosTick]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const params = new URLSearchParams({ limit: "40", page: "1" });
        const termo = debouncedBuscaProdutoOpcoes.trim();
        if (termo) params.set("termo", termo);
        const res = await apiFetch({ url: `/notas-fiscais/produtos?${params}` });
        if (cancelled) return;
        const lista = extractApiArray(res);
        setProdutosOpcoes((prev) => {
          const selected = prev.find(
            (p) => String(p.id) === String(baixa.produto_id),
          );
          if (selected && !lista.some((p) => p.id === selected.id)) {
            return [selected, ...lista];
          }
          return lista;
        });
      } catch {
        if (!cancelled) setProdutosOpcoes([]);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [debouncedBuscaProdutoOpcoes, baixa.produto_id, produtosTick]);

  const handlePreview = async () => {
    setErro("");
    setMsg("");
    if (!xmlFile) {
      setErro("Selecione o XML da NF-e (não o PDF).");
      return;
    }
    if (/\.pdf$/i.test(xmlFile.name) || xmlFile.type === "application/pdf") {
      setErro(
        "Você selecionou um PDF no campo XML. Baixe o XML da NF-e e use o PDF só no campo DANFE.",
      );
      return;
    }
    setLoadingPreview(true);
    try {
      const fd = new FormData();
      fd.append("xml", xmlFile);
      const res = await apiFetch({
        method: "POST",
        url: "/notas-fiscais/preview",
        data: fd,
      });
      const data = extractApiData(res);
      setPreview(data);
      // tenta pré-selecionar caminhão pela placa sugerida no XML
      const placa = String(data?.placa_sugerida || "")
        .toUpperCase()
        .replace(/[^A-Z0-9]/g, "");
      if (placa && caminhoes.length) {
        const hit = caminhoes.find(
          (c) =>
            String(c.placa || "")
              .toUpperCase()
              .replace(/[^A-Z0-9]/g, "") === placa,
        );
        setPreviewCaminhaoId(hit ? String(hit.id) : "");
      } else {
        setPreviewCaminhaoId("");
      }
      setMsg(
        `XML lido: NF-e ${data?.numero || ""}${
          data?.serie ? `/${data.serie}` : ""
        } com ${data?.itens?.length || 0} item(ns)${
          data?.placa_sugerida
            ? ` · placa detectada: ${data.placa_sugerida}`
            : ""
        }. Revise e confirme.`,
      );
    } catch (e) {
      const parsed = await parseApiError(e);
      setErro(parsed.message || "Falha ao ler XML");
      setPreview(null);
    } finally {
      setLoadingPreview(false);
    }
  };

  const updateItem = (index, field, value) => {
    setPreview((prev) => {
      if (!prev) return prev;
      const itens = [...prev.itens];
      const next = { ...itens[index], [field]: value };
      if (field === "quantidade" || field === "valor_unitario") {
        const q = Number(next.quantidade);
        const u = Number(next.valor_unitario);
        if (Number.isFinite(q) && Number.isFinite(u)) {
          next.valor_total = Math.round(q * u * 100) / 100;
        }
      }
      itens[index] = next;
      return { ...prev, itens };
    });
  };

  const handleImport = async () => {
    if (!preview) return;
    if (!previewEmpresa) {
      setPreviewEmpresaErro("Informe a filial / empresa antes de importar.");
      document.getElementById("preview_empresa")?.focus();
      return;
    }
    setImporting(true);
    setErro("");
    setMsg("");
    try {
      const fd = new FormData();
      const payload = {
        ...preview,
        empresa: previewEmpresa || null,
        caminhao_id: previewCaminhaoId
          ? Number(previewCaminhaoId)
          : null,
      };
      fd.append("payload", JSON.stringify(payload));
      if (xmlFile) fd.append("xml", xmlFile);
      if (pdfFile) fd.append("pdf", pdfFile);
      await apiFetch({
        method: "POST",
        url: "/notas-fiscais/importar",
        data: fd,
      });
      setMsg("Nota importada e estoque atualizado.");
      setPreview(null);
      setPreviewCaminhaoId("");
      setPreviewEmpresa("");
      setXmlFile(null);
      setPdfFile(null);
      setBuscaNotas("");
      setNotasPage(1);
      setNotasTick((n) => n + 1);
      setProdutosTick((n) => n + 1);
      await loadLists();
      setTab("estoque");
    } catch (e) {
      const parsed = await parseApiError(e);
      setErro(parsed.message || "Falha na importação");
      if (parsed.notaId) {
        await abrirNotaJaCadastrada(parsed);
      }
    } finally {
      setImporting(false);
    }
  };

  const handleManual = async (payload) => {
    setSavingManual(true);
    setErro("");
    setMsg("");
    try {
      await post("/notas-fiscais/manual", payload, {
        skipErrorToast: true,
        skipSuccessToast: true,
      });
      setMsg("Nota cadastrada e estoque atualizado.");
      setBuscaNotas("");
      setNotasPage(1);
      setNotasTick((n) => n + 1);
      setProdutosTick((n) => n + 1);
      await loadLists();
      setTab("notas");
    } catch (err) {
      const parsed = await parseApiError(err);
      setErro(parsed.message || "Falha no cadastro manual");
      if (parsed.notaId) {
        await abrirNotaJaCadastrada(parsed);
      }
    } finally {
      setSavingManual(false);
    }
  };

  const abrirNotaJaCadastrada = async (parsed) => {
    setTab("notas");
    const numero = String(parsed?.notaNumero || "").split("/")[0].trim();
    if (numero) {
      setBuscaNotas(numero);
      setNotasPage(1);
    }
    if (parsed?.notaId) {
      await handleAbrirNota(parsed.notaId, { keepError: true });
    }
  };

  const handleAbrirNota = async (notaId, { edit = false, keepError = false } = {}) => {
    if (!keepError) setErro("");
    setLoadingNota(true);
    setNotaDetalhe(null);
    setEditingNota(false);
    try {
      const res = await apiFetch({ url: `/notas-fiscais/${notaId}` });
      setNotaDetalhe(extractApiData(res));
      setEditingNota(Boolean(edit));
    } catch (err) {
      const parsed = await parseApiError(err);
      setErro(parsed.message || "Não foi possível abrir a nota");
      setNotaDetalhe(null);
    } finally {
      setLoadingNota(false);
    }
  };

  const handleSalvarEdicao = async (payload) => {
    if (!notaDetalhe?.id) return;
    setSavingEdit(true);
    setErro("");
    setMsg("");
    try {
      const res = await put(`/notas-fiscais/${notaDetalhe.id}`, payload, {
        skipErrorToast: true,
        skipSuccessToast: true,
      });
      setNotaDetalhe(extractApiData(res) || notaDetalhe);
      setEditingNota(false);
      setMsg("Nota atualizada e estoque reconciliado.");
      setNotasTick((n) => n + 1);
      setProdutosTick((n) => n + 1);
      await loadLists();
    } catch (err) {
      const parsed = await parseApiError(err);
      setErro(parsed.message || "Falha ao atualizar a nota");
    } finally {
      setSavingEdit(false);
    }
  };

  const handleBaixa = async (e) => {
    e.preventDefault();
    setErro("");
    setMsg("");
    try {
      await post(
        "/notas-fiscais/estoque/baixa",
        {
          produto_id: Number(baixa.produto_id),
          quantidade: Number(baixa.quantidade),
          motivo: baixa.motivo || "Baixa de estoque",
          caminhao_id: baixa.caminhao_id
            ? Number(baixa.caminhao_id)
            : null,
        },
        { skipErrorToast: true },
      );
      setMsg("Baixa registrada.");
      setBaixa({ produto_id: "", quantidade: "", motivo: "", caminhao_id: "" });
      setProdutosTick((n) => n + 1);
      await loadLists();
    } catch (err) {
      const parsed = await parseApiError(err);
      setErro(parsed.message || "Falha na baixa");
    }
  };

  const produtoOptions = produtosOpcoes.map((p) => ({
    value: String(p.id),
    label: `${p.descricao} — saldo ${Number(p.saldo)} ${p.unidade || ""}${
      p.preco_custo != null ? ` · ${formatMoney(p.preco_custo)}` : ""
    }`,
    searchText: [p.codigo, p.descricao, p.unidade].filter(Boolean).join(" "),
  }));

  const caminhaoOptions = formatCaminhaoOptions(caminhoes);

  const formatDestinos = (destinos) => {
    if (!Array.isArray(destinos) || !destinos.length) return "—";
    return destinos
      .map((d) =>
        d.geral
          ? `Geral (${Number(d.saldo)})`
          : `${d.placa || "Placa?"} (${Number(d.saldo)})`,
      )
      .join(", ");
  };

  return (
    <PageLayout className="space-y-6">
      <Breadcrumbs
        items={[
          { label: "Início", to: "/" },
          { label: "Notas e estoque" },
        ]}
      />
      <PageHeader
        title="Notas fiscais e estoque"
        subtitle="Importe o XML ou cadastre a nota na mão — os itens entram no estoque"
      />

      {msg && (
        <Alert
          type="success"
          message={msg}
          dismissible
          onClose={() => setMsg("")}
        />
      )}
      {erro && (
        <Alert
          type="error"
          title="Não foi possível concluir"
          message={erro}
          dismissible
          onClose={() => setErro("")}
        />
      )}

      <Tabs
        tabs={[
          { id: "importar", label: "Importar XML" },
          { id: "manual", label: "Cadastro manual" },
          { id: "estoque", label: `Estoque (${produtosTotal})` },
          { id: "notas", label: `Notas (${notasCadastradas})` },
        ]}
        activeTab={tab}
        onChange={setTab}
      />

      {tab === "importar" && (
        <div className="space-y-6">
          <Card bodyClassName="space-y-5">
            <div>
              <h3 className="text-base font-semibold text-text-primary">
                Arquivos da nota
              </h3>
              <p className="mt-1 text-sm text-text-secondary">
                O XML é obrigatório para ler os produtos. O PDF é só arquivo
                anexo (DANFE) e não substitui o XML.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              <FileDropField
                label="XML da NF-e"
                required
                accept=".xml,application/xml,text/xml"
                hint="Arquivo .xml da SEFAZ / emissor"
                file={xmlFile}
                onFile={(f) => {
                  setXmlFile(f);
                  setPreview(null);
                  setPreviewEmpresa("");
                  setErro("");
                }}
              />
              <FileDropField
                label="PDF DANFE"
                accept=".pdf,application/pdf"
                hint="Opcional — visualização da nota"
                file={pdfFile}
                onFile={setPdfFile}
              />
            </div>

            <div className="flex flex-wrap gap-3">
              <Button
                type="button"
                onClick={handlePreview}
                loading={loadingPreview}
                disabled={!xmlFile}
              >
                Ler XML
              </Button>
              {preview && (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    setPreview(null);
                    setPreviewEmpresa("");
                    setMsg("");
                  }}
                >
                  Limpar leitura
                </Button>
              )}
            </div>
          </Card>

          {preview && (
            <Card bodyClassName="space-y-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h3 className="text-base font-semibold text-text-primary">
                    Pré-visualização
                  </h3>
                  <p className="text-sm text-text-secondary">
                    Ajuste código ou descrição se precisar antes de importar.
                  </p>
                </div>
                <Button
                  type="button"
                  variant="primary"
                  onClick={handleImport}
                  loading={importing}
                >
                  Confirmar importação
                </Button>
              </div>

              <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                {[
                  { label: "Número", value: preview.numero },
                  { label: "Série", value: preview.serie || "—" },
                  { label: "Emitente", value: preview.emitente || "—" },
                  { label: "Total NF", value: formatMoney(preview.valor_total) },
                  {
                    label: "Desconto",
                    value: formatMoney(preview.valor_desconto),
                  },
                  { label: "Frete", value: formatMoney(preview.valor_frete) },
                  { label: "IPI", value: formatMoney(preview.valor_ipi) },
                ].map((item) => (
                  <div
                    key={item.label}
                    className="rounded-lg border border-border bg-gray-50 px-3 py-3"
                  >
                    <p className="text-xs text-text-secondary">{item.label}</p>
                    <p className="mt-0.5 text-sm font-semibold text-text-primary truncate">
                      {item.value}
                    </p>
                  </div>
                ))}
              </div>

              <div className="grid grid-cols-1 gap-4 md:grid-cols-2 max-w-3xl">
                <FormField
                  label="Filial / empresa"
                  type="select"
                  name="preview_empresa"
                  value={previewEmpresa}
                  onChange={(e) => {
                    setPreviewEmpresa(e.target.value);
                    setPreviewEmpresaErro("");
                  }}
                  options={EMPRESA_FROTA_OPTIONS_OBRIGATORIA}
                  placeholder="Selecione a filial"
                  required
                  error={previewEmpresaErro || undefined}
                  helperText={previewEmpresaErro ? undefined : "Solofino, Colombocal ou Transmotin."}
                  className="mb-0"
                />
                <SearchableSelect
                  label="Caminhão de destino (opcional)"
                  value={previewCaminhaoId}
                  onChange={setPreviewCaminhaoId}
                  options={caminhaoOptions}
                  placeholder="Placa detectada no XML ou escolha manualmente…"
                  helperText={
                    preview.placa_sugerida
                      ? `Placa lida do XML: ${preview.placa_sugerida}. As peças entram no estoque ligadas a este caminhão.`
                      : "Se escolher um caminhão, as peças ficam ligadas a ele no estoque."
                  }
                  className="mb-0"
                />
              </div>

              <div className="overflow-x-auto rounded-lg border border-border">
                <table className="min-w-full text-sm">
                  <thead className="bg-gray-50">
                    <tr className="text-left text-text-secondary">
                      <th className="px-3 py-2.5 font-medium">Código</th>
                      <th className="px-3 py-2.5 font-medium">Descrição</th>
                      <th className="px-3 py-2.5 font-medium">Qtd</th>
                      <th className="px-3 py-2.5 font-medium">Un</th>
                      <th className="px-3 py-2.5 font-medium">
                        Valor un. (líquido)
                      </th>
                      <th className="px-3 py-2.5 font-medium">Desconto</th>
                      <th className="px-3 py-2.5 font-medium">IPI</th>
                      <th className="px-3 py-2.5 font-medium">Total</th>
                    </tr>
                  </thead>
                  <tbody>
                    {preview.itens?.map((item, idx) => (
                      <tr key={idx} className="border-t border-border">
                        <td className="px-3 py-2">
                          <input
                            className="w-28 rounded-md border border-border px-2 py-1.5"
                            value={item.codigo || ""}
                            onChange={(e) =>
                              updateItem(idx, "codigo", e.target.value)
                            }
                          />
                        </td>
                        <td className="px-3 py-2">
                          <input
                            className="w-full min-w-[14rem] rounded-md border border-border px-2 py-1.5"
                            value={item.descricao || ""}
                            onChange={(e) =>
                              updateItem(idx, "descricao", e.target.value)
                            }
                          />
                        </td>
                        <td className="px-3 py-2">
                          <input
                            type="number"
                            step="0.0001"
                            className="w-24 rounded-md border border-border px-2 py-1.5"
                            value={item.quantidade}
                            onChange={(e) =>
                              updateItem(
                                idx,
                                "quantidade",
                                e.target.value === ""
                                  ? ""
                                  : e.target.value,
                              )
                            }
                            title="Até 4 casas decimais"
                          />
                        </td>
                        <td className="px-3 py-2">
                          <input
                            className="w-16 rounded-md border border-border px-2 py-1.5"
                            value={item.unidade || "UN"}
                            onChange={(e) =>
                              updateItem(idx, "unidade", e.target.value)
                            }
                          />
                        </td>
                        <td className="px-3 py-2">
                          <input
                            type="number"
                            step="0.0001"
                            className="w-28 rounded-md border border-border px-2 py-1.5 font-semibold"
                            title={
                              item.valor_unitario_bruto != null
                                ? `Bruto na DANFE: ${formatUnitPrice(item.valor_unitario_bruto)}`
                                : "Até 4 casas decimais (preço/litro)"
                            }
                            value={
                              item.valor_unitario != null
                                ? item.valor_unitario
                                : ""
                            }
                            onChange={(e) =>
                              updateItem(
                                idx,
                                "valor_unitario",
                                e.target.value === ""
                                  ? null
                                  : e.target.value,
                              )
                            }
                          />
                        </td>
                        <td className="px-3 py-2 whitespace-nowrap text-text-secondary">
                          {item.valor_desconto
                            ? formatMoney(item.valor_desconto)
                            : "—"}
                        </td>
                        <td className="px-3 py-2 whitespace-nowrap text-text-secondary">
                          {item.valor_ipi ? formatMoney(item.valor_ipi) : "—"}
                        </td>
                        <td className="px-3 py-2 whitespace-nowrap font-medium text-text-primary">
                          {formatMoney(item.valor_total)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          )}
        </div>
      )}

      {tab === "manual" && (
        <NotaManualForm
          caminhoes={caminhoes}
          produtos={produtosOpcoes}
          onSearchProdutos={setBuscaProdutoOpcoes}
          submitting={savingManual}
          onSubmit={handleManual}
        />
      )}

      {tab === "estoque" && (
        <div className="space-y-6">
          <Card bodyClassName="space-y-4">
            <div>
              <h3 className="text-base font-semibold text-text-primary">
                Baixa de estoque
              </h3>
              <p className="text-sm text-text-secondary">
                Retire quantidade de um produto já importado.
              </p>
            </div>
            <form
              onSubmit={handleBaixa}
              className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-5 gap-4 items-end"
            >
              <SearchableSelect
                label="Produto"
                value={baixa.produto_id}
                onChange={(value) =>
                  setBaixa((p) => ({ ...p, produto_id: value }))
                }
                onQueryChange={setBuscaProdutoOpcoes}
                options={produtoOptions}
                placeholder="Digite o produto..."
                required
                className="mb-0"
              />
              <SearchableSelect
                label="Caminhão (opcional)"
                value={baixa.caminhao_id}
                onChange={(value) =>
                  setBaixa((p) => ({ ...p, caminhao_id: value }))
                }
                options={caminhaoOptions}
                placeholder="Placa do veículo..."
                className="mb-0"
              />
              <FormField
                label="Quantidade"
                type="number"
                step="0.0001"
                value={baixa.quantidade}
                onChange={(e) =>
                  setBaixa((p) => ({ ...p, quantidade: e.target.value }))
                }
                required
                className="mb-0"
              />
              <FormField
                label="Motivo"
                value={baixa.motivo}
                onChange={(e) =>
                  setBaixa((p) => ({ ...p, motivo: e.target.value }))
                }
                placeholder="Uso / aplicação"
                className="mb-0"
              />
              <Button type="submit" disabled={!baixa.produto_id}>
                Registrar baixa
              </Button>
            </form>
          </Card>

          <Card>
            <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
              <div>
                <h3 className="text-base font-semibold text-text-primary">
                  Produtos em estoque
                </h3>
                <p className="text-sm text-text-secondary">
                  Saldo total da oficina e quanto está ligado a cada caminhão
                  (pela NF-e ou pela baixa).
                </p>
              </div>
              <div className="flex w-full max-w-xl flex-col gap-3 sm:flex-row sm:items-end">
                <FormField
                  label="Buscar produto"
                  value={buscaEstoque}
                  onChange={(e) => setBuscaEstoque(e.target.value)}
                  placeholder="Código ou descrição…"
                  className="mb-0 w-full"
                />
                <SearchableSelect
                  label="Filtrar por caminhão"
                  value={filtroEstoqueCaminhao}
                  onChange={setFiltroEstoqueCaminhao}
                  options={caminhaoOptions}
                  placeholder="Todos os caminhões…"
                  allowEmpty
                  emptyLabel="Todos os caminhões"
                  className="mb-0 w-full"
                />
              </div>
            </div>
            {loadingLists ? (
              <LoadingSpinner />
            ) : (
              <div className="overflow-x-auto rounded-lg border border-border">
                <table className="min-w-full text-sm">
                  <thead className="bg-gray-50">
                    <tr className="text-left text-text-secondary">
                      <th className="px-3 py-2.5 font-medium">Código</th>
                      <th className="px-3 py-2.5 font-medium">Descrição</th>
                      <th className="px-3 py-2.5 font-medium">Un</th>
                      <th className="px-3 py-2.5 font-medium">Saldo</th>
                      <th className="px-3 py-2.5 font-medium">Preço</th>
                      <th className="px-3 py-2.5 font-medium">Por caminhão</th>
                    </tr>
                  </thead>
                  <tbody>
                    {produtos.map((p) => (
                      <tr key={p.id} className="border-t border-border">
                        <td className="px-3 py-2.5">{p.codigo || "—"}</td>
                        <td className="px-3 py-2.5">{p.descricao}</td>
                        <td className="px-3 py-2.5">{p.unidade}</td>
                        <td className="px-3 py-2.5 font-semibold">
                          {Number(p.saldo)}
                        </td>
                        <td className="px-3 py-2.5">
                          {formatMoney(p.preco_custo)}
                        </td>
                        <td className="px-3 py-2.5 text-text-secondary">
                          {formatDestinos(p.destinos)}
                        </td>
                      </tr>
                    ))}
                    {!produtos.length && (
                      <tr>
                        <td
                          colSpan={6}
                          className="px-3 py-8 text-center text-text-secondary"
                        >
                          {debouncedBuscaEstoque.trim() || filtroEstoqueCaminhao
                            ? "Nenhum produto encontrado com esse filtro."
                            : "Nenhum produto ainda. Importe uma NF-e na aba Importar."}
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            )}
            {!loadingLists && (
              <div className="mt-3 flex flex-col items-center gap-1">
                <p className="text-sm text-text-secondary">
                  {produtosTotal.toLocaleString("pt-BR")} produto(s)
                </p>
                <Pagination
                  currentPage={produtosPage}
                  totalPages={Math.max(
                    1,
                    Math.ceil(produtosTotal / PRODUTOS_PAGE_SIZE),
                  )}
                  onPageChange={setProdutosPage}
                />
              </div>
            )}
          </Card>
        </div>
      )}

      {tab === "notas" && (
        <Card>
          <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
            <div>
              <h3 className="text-base font-semibold text-text-primary">
                Notas importadas
              </h3>
              <p className="text-sm text-text-secondary">
                A busca olha todas as notas cadastradas, não só as desta página.
              </p>
            </div>
            <FormField
              label="Buscar nota"
              value={buscaNotas}
              onChange={(e) => setBuscaNotas(e.target.value)}
              placeholder="Número, emitente, CNPJ ou origem…"
              className="mb-0 w-full max-w-xs"
            />
          </div>
          {loadingNotas ? (
            <LoadingSpinner />
          ) : (
            <div className="overflow-x-auto rounded-lg border border-border">
              <table className="min-w-full text-sm">
                <thead className="bg-gray-50">
                  <tr className="text-left text-text-secondary">
                    <th className="px-3 py-2.5 font-medium">Número</th>
                    <th className="px-3 py-2.5 font-medium">Origem</th>
                    <th className="px-3 py-2.5 font-medium">Filial</th>
                    <th className="px-3 py-2.5 font-medium">Emitente</th>
                    <th className="px-3 py-2.5 font-medium">Itens</th>
                    <th className="px-3 py-2.5 font-medium">Total</th>
                    <th className="px-3 py-2.5 font-medium">Data</th>
                    <th className="px-3 py-2.5 font-medium text-right">Ações</th>
                  </tr>
                </thead>
                <tbody>
                  {notas.map((n) => (
                    <tr
                      key={n.id}
                      className="border-t border-border hover:bg-gray-50/80 cursor-pointer"
                      onClick={() => handleAbrirNota(n.id)}
                    >
                      <td className="px-3 py-2.5 font-medium">
                        {n.numero}
                        {n.serie ? `/${n.serie}` : ""}
                      </td>
                      <td className="px-3 py-2.5">
                        {n.origem === "manual"
                          ? "Manual"
                          : n.origem === "sat"
                            ? "SAT"
                            : "XML"}
                      </td>
                      <td className="px-3 py-2.5">{n.empresa || "—"}</td>
                      <td className="px-3 py-2.5">{n.emitente || "—"}</td>
                      <td className="px-3 py-2.5">{n.itens?.length || 0}</td>
                      <td className="px-3 py-2.5">
                        {formatMoney(n.valor_total)}
                      </td>
                      <td className="px-3 py-2.5">
                        {n.criado_em
                          ? new Date(n.criado_em).toLocaleDateString("pt-BR")
                          : "—"}
                      </td>
                      <td className="px-3 py-2.5 text-right">
                        <div className="flex justify-end gap-2">
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleAbrirNota(n.id);
                            }}
                          >
                            Ver
                          </Button>
                          <Button
                            type="button"
                            variant="secondary"
                            size="sm"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleAbrirNota(n.id, { edit: true });
                            }}
                          >
                            Editar
                          </Button>
                        </div>
                      </td>
                    </tr>
                  ))}
                  {!notas.length && (
                    <tr>
                      <td
                        colSpan={7}
                        className="px-3 py-8 text-center text-text-secondary"
                      >
                        {debouncedBuscaNotas.trim()
                          ? "Nenhuma nota encontrada com esse filtro."
                          : "Nenhuma nota importada ainda."}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          )}
          {!loadingNotas && (
            <div className="mt-3 flex flex-col items-center gap-1">
              <p className="text-sm text-text-secondary">
                {debouncedBuscaNotas.trim()
                  ? `${notasTotal.toLocaleString("pt-BR")} encontrada(s) para “${debouncedBuscaNotas.trim()}” · ${notasCadastradas.toLocaleString("pt-BR")} cadastrada(s)`
                  : `${notasCadastradas.toLocaleString("pt-BR")} nota(s) cadastrada(s)`}
              </p>
              <Pagination
                currentPage={notasPage}
                totalPages={Math.max(1, Math.ceil(notasTotal / NOTAS_PAGE_SIZE))}
                onPageChange={setNotasPage}
              />
            </div>
          )}
        </Card>
      )}

      <NotaDetailModal
        isOpen={loadingNota || Boolean(notaDetalhe)}
        onClose={() => {
          setNotaDetalhe(null);
          setLoadingNota(false);
          setEditingNota(false);
        }}
        nota={notaDetalhe}
        loading={loadingNota}
        editing={editingNota}
        onStartEdit={() => setEditingNota(true)}
        onCancelEdit={() => setEditingNota(false)}
        onSaveEdit={handleSalvarEdicao}
        savingEdit={savingEdit}
        caminhoes={caminhoes}
        produtos={produtosOpcoes}
        onSearchProdutos={setBuscaProdutoOpcoes}
      />
    </PageLayout>
  );
};

export default NotasEstoque;
