import React, { useEffect, useState } from "react";
import { z } from "zod";
import { useApiMutation, usePneusEstoqueQuery, useStatusPneusQuery } from "../hooks";
import ConfirmModal from "../components/ConfirmModal";
import Pagination from "../components/Pagination.jsx";
import PageLayout from "../components/layout/PageLayout.jsx";
import Breadcrumbs from "../components/layout/Breadcrumbs.jsx";
import { useToast } from "../components/ui/useToast.js";
import {
  Card,
  Button,
  LoadingSpinner,
  FormField,
  PageHeader,
  StatusBadge,
  Alert,
} from "../components/ui";
import EmptyState from "../components/EmptyState.jsx";
import { Link, useSearchParams } from "react-router-dom";
import { useAuth } from "../context/AuthContext.jsx";
import { PERMISSIONS, userHasPermission } from "../utils/permissions.js";

/** Teto por linha: cada unidade vira um pneu cadastrado. */
const QTD_MAX_PNEUS = 200;

const ESTOQUE_PAGE_SIZE = 20;

const PneusEstoque = () => {
  const { post, delete: del } = useApiMutation();
  const toast = useToast();
  const { user } = useAuth();
  const canWrite = userHasPermission(user, PERMISSIONS.PNEUS_WRITE);
  const [searchParams, setSearchParams] = useSearchParams();
  const [deletingId, setDeletingId] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [currentPage, setCurrentPage] = useState(
    Math.max(1, Number(searchParams.get("pagina")) || 1),
  );

  useEffect(() => {
    const next = new URLSearchParams(searchParams);
    if (currentPage > 1) next.set("pagina", String(currentPage));
    else next.delete("pagina");
    if (next.toString() !== searchParams.toString()) {
      setSearchParams(next, { replace: true });
    }
  }, [currentPage, searchParams, setSearchParams]);

  const {
    data: estoquePage,
    isLoading: loadingEstoque,
  } = usePneusEstoqueQuery({ page: currentPage, limit: ESTOQUE_PAGE_SIZE });

  const { data: statusList = [] } = useStatusPneusQuery();

  const pneus = estoquePage?.data ?? [];
  const pagination = estoquePage?.pagination ?? null;
  const statusCounts = estoquePage?.statusCounts ?? [];

  const [pneusBulk, setPneusBulk] = useState([
    {
      id: Date.now(),
      marca: "",
      modelo: "",
      status_id: "",
      vida_util_km: "",
      observacao: "",
      quantidade: 1,
    },
  ]);
  const [bulkErrors, setBulkErrors] = useState({});

  const pneuLineSchema = z.object({
    marca: z.string().min(1, "Marca é obrigatória"),
    modelo: z.string().min(1, "Modelo é obrigatório"),
    status_id: z.preprocess((v) => Number(v), z.number().int().positive()),
    vida_util_km: z.preprocess(
      (v) => (v === "" || v == null ? null : Number(v)),
      z.number().int().nonnegative().nullable(),
    ),
    observacao: z.string().optional().nullable(),
    quantidade: z.preprocess(
      (v) => (v === "" || v == null ? 1 : Number(v)),
      z.number().int().positive("Quantidade deve ser no mínimo 1").max(QTD_MAX_PNEUS, `No máximo ${QTD_MAX_PNEUS} pneus por vez`).default(1),
    ),
  });

  const confirmDelete = async () => {
    if (!deleteTarget) return;

    setDeletingId(deleteTarget.id);
    try {
      await del(`/pneus/${deleteTarget.id}`);
      toast.success("Pneu removido do estoque.");
      setDeleteTarget(null);
    } catch (err) {
      console.error("Erro ao excluir pneu:", err);
      toast.error("Não foi possível excluir o pneu.");
    } finally {
      setDeletingId(null);
    }
  };

  const handleDeleteClick = (pneuId) => {
    const pneu = pneus.find((p) => p.id === pneuId);
    const pneuInfo = pneu
      ? `${pneu.marca} ${pneu.modelo}`.trim()
      : `ID ${pneuId}`;

    setDeleteTarget({
      id: pneuId,
      label: pneuInfo,
      status: pneu?.status_pneus?.nome_status || "N/A",
    });
  };

  const validateLine = (line) => {
    const input = {
      marca: line.marca,
      modelo: line.modelo,
      status_id: line.status_id,
      vida_util_km: line.vida_util_km === "" ? null : line.vida_util_km,
      observacao: line.observacao || null,
      quantidade: line.quantidade || 1,
    };

    const result = pneuLineSchema.safeParse(input);
    if (result.success) return {};

    const errs = {};
    (result.error.issues || []).forEach((issue) => {
      const key = issue.path && issue.path.length ? issue.path[0] : "form";
      errs[key] = issue.message;
    });
    return errs;
  };

  const handleBulkFieldChange = (id, field, value) => {
    setPneusBulk((prev) => {
      const next = prev.map((p) =>
        p.id === id ? { ...p, [field]: value } : p,
      );
      const updated = next.find((p) => p.id === id);
      // update errors for this line
      setBulkErrors((prevErr) => ({ ...prevErr, [id]: validateLine(updated) }));
      return next;
    });
  };

  return (
    <PageLayout className="space-y-6">
      <Breadcrumbs
        items={[
          { label: "Início", to: "/" },
          { label: "Pneus", to: "/pneus" },
          { label: "Estoque" },
        ]}
      />
      <PageHeader
        eyebrow="Frota · Pneus"
        title="Estoque de pneus"
        subtitle="Cadastre pneus em lote e gerencie o estoque disponível"
        actions={
          canWrite ? (
            <Link to="/pneus/atribuir">
              <Button variant="outline">Instalar pneu</Button>
            </Link>
          ) : null
        }
      />

        {canWrite ? (
        <Card title="Cadastro em Lote (estoque)">
          <div className="mb-4 p-3 bg-blue-50 border border-blue-100 rounded-lg">
            <p className="text-sm text-blue-800">
              <strong>Dica:</strong> use o campo Quantidade para cadastrar vários
              pneus idênticos de uma vez (ex.: 70 lisos, 16 borrachudos).
            </p>
          </div>
          <form
            onSubmit={async (e) => {
              e.preventDefault();

              // Validar cada linha
              const toCreate = [];
              const newBulkErrors = {};
              for (const line of pneusBulk) {
                const parsed = pneuLineSchema.safeParse({
                  marca: line.marca,
                  modelo: line.modelo,
                  status_id: line.status_id,
                  vida_util_km:
                    line.vida_util_km === "" ? null : line.vida_util_km,
                  observacao: line.observacao || null,
                  quantidade: line.quantidade || 1,
                });
                if (!parsed.success) {
                  const errs = {};
                  (parsed.error.issues || []).forEach((issue) => {
                    const key =
                      issue.path && issue.path.length ? issue.path[0] : "form";
                    errs[key] = issue.message;
                  });
                  newBulkErrors[line.id] = errs;
                } else {
                  // Criar múltiplos pneus baseado na quantidade
                  const quantidade = parsed.data.quantidade || 1;
                  const pneuData = {
                    marca: parsed.data.marca,
                    modelo: parsed.data.modelo,
                    status_id: parsed.data.status_id,
                    vida_util_km: parsed.data.vida_util_km,
                    observacao: parsed.data.observacao,
                  };
                  
                  // Adiciona o mesmo pneu N vezes baseado na quantidade
                  for (let i = 0; i < quantidade; i++) {
                    toCreate.push(pneuData);
                  }
                }
              }

              if (Object.keys(newBulkErrors).length > 0) {
                setBulkErrors(newBulkErrors);
                return;
              }

              try {
                await post("/pneus/stock/bulk", { pneus: toCreate });
                // reset form
                setPneusBulk([
                  {
                    id: Date.now(),
                    marca: "",
                    modelo: "",
                    status_id: "",
                    vida_util_km: "",
                    observacao: "",
                    quantidade: 1,
                  },
                ]);
                setBulkErrors({});
              } catch (err) {
                console.error(err);
              }
            }}
          >
            <div className="space-y-4">
              {pneusBulk.map((line, idx) => (
                <div key={line.id} className="border p-4 rounded bg-gray-50">
                  <div className="flex justify-between items-center mb-3">
                    <div className="flex items-center gap-2">
                      <strong>Tipo de Pneu {idx + 1}</strong>
                      {line.quantidade > 1 && (
                        <span className="px-2 py-0.5 bg-blue-100 text-blue-700 text-xs rounded-full font-medium">
                          {line.quantidade}x
                        </span>
                      )}
                    </div>
                    {pneusBulk.length > 1 && (
                      <button
                        type="button"
                        onClick={() =>
                          setPneusBulk((prev) =>
                            prev.filter((p) => p.id !== line.id),
                          )
                        }
                        className="text-red-600 hover:text-red-800 text-sm"
                      >
                        Remover
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                    <FormField
                      label="Marca"
                      name="marca"
                      value={line.marca}
                      onChange={(e) =>
                        handleBulkFieldChange(line.id, "marca", e.target.value)
                      }
                      required
                      error={bulkErrors[line.id]?.marca}
                    />
                    <FormField
                      label="Modelo"
                      name="modelo"
                      value={line.modelo}
                      onChange={(e) =>
                        handleBulkFieldChange(line.id, "modelo", e.target.value)
                      }
                      required
                      error={bulkErrors[line.id]?.modelo}
                    />
                    <FormField
                      label="Quantidade"
                      name="quantidade"
                      type="number"
                      min="1"
                      max={QTD_MAX_PNEUS}
                      value={line.quantidade ?? ""}
                      onChange={(e) =>
                        handleBulkFieldChange(
                          line.id,
                          "quantidade",
                          e.target.value,
                        )
                      }
                      required
                      error={bulkErrors[line.id]?.quantidade}
                      helperText="Quantos pneus iguais adicionar"
                    />
                    <FormField
                      label="Status"
                      type="select"
                      name="status_id"
                      value={line.status_id}
                      onChange={(e) =>
                        handleBulkFieldChange(
                          line.id,
                          "status_id",
                          e.target.value,
                        )
                      }
                      options={(statusList || [])
                        .filter((s) =>
                          [
                            "Novo no estoque",
                            "Recapado no estoque",
                            "Aprovado para uso",
                          ].includes(s.nome_status),
                        )
                        .map((s) => ({
                          value: s.id,
                          label: s.nome_status,
                        }))}
                      required
                      error={bulkErrors[line.id]?.status_id}
                    />
                    <FormField
                      label="Vida útil (KM)"
                      name="vida_util_km"
                      type="number"
                      value={line.vida_util_km}
                      onChange={(e) =>
                        handleBulkFieldChange(
                          line.id,
                          "vida_util_km",
                          e.target.value,
                        )
                      }
                      error={bulkErrors[line.id]?.vida_util_km}
                    />
                    <FormField
                      label="Observação"
                      name="observacao"
                      value={line.observacao}
                      onChange={(e) =>
                        handleBulkFieldChange(
                          line.id,
                          "observacao",
                          e.target.value,
                        )
                      }
                      error={bulkErrors[line.id]?.observacao}
                    />
                  </div>
                </div>
              ))}
            </div>

            <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center">
              <Button
                type="button"
                variant="outline"
                onClick={() =>
                  setPneusBulk((prev) => [
                    ...prev,
                    {
                      id: Date.now(),
                      marca: "",
                      modelo: "",
                      status_id: "",
                      vida_util_km: "",
                      observacao: "",
                      quantidade: 1,
                    },
                  ])
                }
              >
                Adicionar outro tipo de pneu
              </Button>
              <Button type="submit">
                Cadastrar {pneusBulk.reduce((total, p) => total + (parseInt(p.quantidade) || 1), 0)} Pneu(s) no Estoque
              </Button>
            </div>
          </form>
        </Card>
        ) : (
          <Alert type="info" message="Você tem acesso somente leitura ao estoque de pneus." />
        )}

        <Card title="Pneus em Estoque">
          <div className="mb-4">
            <h3 className="text-sm font-medium mb-2">Resumo do Estoque</h3>
            <div className="flex flex-wrap gap-2">
              {statusList
                .filter((s) => {
                  const fromApi = statusCounts.find((c) => c.status_id === s.id);
                  const count = fromApi?.count ?? 0;
                  const statusEstoque = [
                    "Novo no estoque",
                    "Recapado no estoque",
                    "Aprovado para uso",
                    "Aguardando inspeção",
                    "Em manutenção",
                    "Sucata",
                  ];
                  return statusEstoque.includes(s.nome_status) || count > 0;
                })
                .map((s) => {
                  const fromApi = statusCounts.find((c) => c.status_id === s.id);
                  const count = fromApi?.count ?? 0;

                  // Se a contagem for 0 e não for um status chave de estoque, não mostra
                  if (
                    count === 0 &&
                    !["Novo no estoque", "Recapado no estoque"].includes(
                      s.nome_status,
                    )
                  )
                    return null;

                  return (
                    <span
                      key={s.id}
                      className={`px-3 py-1 rounded-full text-xs font-medium border ${
                        count > 0
                          ? "bg-blue-50 text-blue-700 border-blue-100"
                          : "bg-gray-50 text-gray-500 border-gray-100"
                      }`}
                    >
                      {s.nome_status}: <strong>{count}</strong>
                    </span>
                  );
                })}
            </div>
          </div>

          {loadingEstoque ? (
            <LoadingSpinner />
          ) : (
            <div className="space-y-3">
              {pneus.length === 0 ? (
                <EmptyState
                  title="Você ainda não possui pneus em estoque."
                  description="Cadastre pneus no formulário acima para depois instalar nos veículos."
                />
              ) : (
                pneus.map((p) => (
                  <div
                    key={p.id}
                    className="flex flex-col gap-3 rounded-xl border border-border bg-white p-4 transition-colors hover:border-cyan-200 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div>
                      <div className="font-medium">
                        {p.marca} {p.modelo}
                      </div>
                      <StatusBadge
                        status={p.status_pneus?.nome_status || "N/A"}
                      />
                    </div>
                    {canWrite && <div className="flex items-center gap-2 border-t border-border pt-3 sm:border-0 sm:pt-0">
                      <Link
                        to={`/pneus/atribuir?pneu_id=${p.id}`}
                        className="inline-flex min-h-10 items-center rounded-lg px-3 text-sm font-semibold text-secondary hover:bg-cyan-50"
                      >
                        Instalar
                      </Link>
                      <button
                        onClick={() => handleDeleteClick(p.id)}
                        disabled={deletingId === p.id}
                        className="inline-flex min-h-10 items-center rounded-lg px-3 text-sm font-semibold text-danger hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        {deletingId === p.id ? "Excluindo..." : "Excluir"}
                      </button>
                    </div>}
                  </div>
                ))
              )}
            </div>
          )}

          {pagination && pagination.totalPages > 1 && (
            <Pagination
              currentPage={pagination.currentPage}
              totalPages={pagination.totalPages}
              onPageChange={setCurrentPage}
            />
          )}
        </Card>

      <ConfirmModal
        isOpen={Boolean(deleteTarget)}
        onClose={() => !deletingId && setDeleteTarget(null)}
        onConfirm={confirmDelete}
        title="Excluir pneu do estoque"
        message={
          deleteTarget
            ? `Tem certeza que deseja excluir "${deleteTarget.label}" (status: ${deleteTarget.status})? Esta ação não pode ser desfeita.`
            : ""
        }
        confirmText={deletingId ? "Excluindo..." : "Excluir"}
        cancelText="Cancelar"
        warning
        loading={Boolean(deletingId)}
      />
    </PageLayout>
  );
};

export default PneusEstoque;
