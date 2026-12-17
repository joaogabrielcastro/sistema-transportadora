import React, { useState } from "react";
import PropTypes from "prop-types";
import { Alert, Button, Modal } from "../ui";
import { apiFetch, parseApiError } from "../../lib/apiClient.js";
import { formatCurrency } from "../../utils/formatters.js";
import {
  CAMPOS_ABASTECIMENTO,
  acharCabecalho,
  lerCsv,
  lerXlsx,
  montarLinhas,
} from "../../utils/planilhaAbastecimentos.js";

const STATUS = {
  ok: { label: "Pronto", cls: "bg-emerald-50 text-emerald-700" },
  duplicado: { label: "Já lançado", cls: "bg-amber-50 text-amber-700" },
  erro: { label: "Com erro", cls: "bg-red-50 text-red-700" },
};

const dataBr = (iso) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : "—");

export default function ImportarAbastecimentos({ isOpen, onClose, onImported }) {
  const [arquivo, setArquivo] = useState(null);
  const [matriz, setMatriz] = useState([]);
  const [cabecalho, setCabecalho] = useState(0);
  const [mapa, setMapa] = useState({});
  const [analise, setAnalise] = useState(null);
  const [carregando, setCarregando] = useState(false);
  const [erro, setErro] = useState("");
  const [resultado, setResultado] = useState(null);

  const reiniciar = () => {
    setArquivo(null);
    setMatriz([]);
    setMapa({});
    setAnalise(null);
    setErro("");
    setResultado(null);
  };

  const fechar = () => {
    reiniciar();
    onClose();
  };

  const lerArquivo = async (file) => {
    reiniciar();
    if (!file) return;
    setCarregando(true);
    try {
      const nome = file.name.toLowerCase();
      let m;
      if (nome.endsWith(".xlsx")) m = await lerXlsx(await file.arrayBuffer());
      else if (nome.endsWith(".csv") || nome.endsWith(".txt")) m = lerCsv(await file.text());
      else throw new Error("Envie a planilha em Excel (.xlsx) ou CSV. Arquivos .xls antigos: salve como .xlsx antes.");
      if (m.length < 2) throw new Error("A planilha está vazia ou só tem o cabeçalho.");
      const cab = acharCabecalho(m);
      setArquivo(file.name);
      setMatriz(m);
      setCabecalho(cab.indice);
      setMapa(cab.mapa);
    } catch (e) {
      setErro(e?.message || "Não foi possível ler a planilha.");
    } finally {
      setCarregando(false);
    }
  };

  const faltando = CAMPOS_ABASTECIMENTO.filter((c) => c.obrigatorio && (mapa[c.key] == null || mapa[c.key] === ""));
  const colunas = matriz[cabecalho] ?? [];

  const enviar = async (url) => {
    setCarregando(true);
    setErro("");
    try {
      const linhas = montarLinhas(matriz, cabecalho, mapa);
      if (!linhas.length) throw new Error("Nenhuma linha com placa, litros ou valor abaixo do cabeçalho.");
      const res = await apiFetch({ method: "POST", url, data: { linhas } });
      return res?.data ?? res;
    } catch (e) {
      setErro(e?.response ? parseApiError(e) : e?.message || "Falha ao conferir a planilha.");
      return null;
    } finally {
      setCarregando(false);
    }
  };

  const conferir = async () => {
    const data = await enviar("/gastos/importar-abastecimentos/analisar");
    if (data) setAnalise(data);
  };

  const importar = async () => {
    const data = await enviar("/gastos/importar-abastecimentos");
    if (data) {
      setResultado(data);
      setAnalise(null);
      onImported?.(data);
    }
  };

  return (
    <Modal isOpen={isOpen} onClose={fechar} title="Importar abastecimentos" size="xl">
      <div className="space-y-4 text-sm">
        {resultado ? (
          <>
            <Alert
              type="success"
              title={`${resultado.importados} abastecimento(s) importado(s)`}
              message={`${formatCurrency(resultado.valor)} · ${Number(resultado.litros).toLocaleString("pt-BR")} L. ${
                resultado.erros + resultado.duplicados > 0
                  ? `${resultado.erros} linha(s) com erro e ${resultado.duplicados} já lançada(s) ficaram de fora.`
                  : ""
              }`}
            />
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={reiniciar}>
                Importar outra planilha
              </Button>
              <Button onClick={fechar}>Concluir</Button>
            </div>
          </>
        ) : (
          <>
            <p className="text-text-secondary">
              Envie a planilha do posto ou o extrato do cartão combustível (Excel .xlsx ou CSV). Precisa ter data, placa,
              litros e valor; km, posto e nº da nota são opcionais. Nada é gravado antes de você conferir.
            </p>
            <label className="flex cursor-pointer flex-col items-center gap-1 rounded-xl border-2 border-dashed border-border px-4 py-6 text-center hover:bg-slate-50">
              <span className="font-medium text-text-primary">{arquivo || "Escolher planilha"}</span>
              <span className="text-xs text-text-secondary">.xlsx ou .csv · até 1.000 linhas</span>
              <input
                type="file"
                accept=".xlsx,.csv,.txt"
                className="sr-only"
                onChange={(e) => lerArquivo(e.target.files?.[0])}
              />
            </label>

            {erro && <Alert type="error" message={erro} />}

            {matriz.length > 0 && !analise && (
              <div className="space-y-3">
                <p className="font-medium text-text-primary">Confira as colunas</p>
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  {CAMPOS_ABASTECIMENTO.map((c) => (
                    <label key={c.key} className="block">
                      <span className="mb-1 block text-xs font-medium text-text-secondary">
                        {c.label}
                        {c.obrigatorio ? " *" : ""}
                      </span>
                      <select
                        className="w-full rounded-lg border border-border bg-white px-2 py-2 text-sm"
                        value={mapa[c.key] ?? ""}
                        onChange={(e) =>
                          setMapa((m) => ({ ...m, [c.key]: e.target.value === "" ? undefined : Number(e.target.value) }))
                        }
                      >
                        <option value="">{c.obrigatorio ? "Escolha a coluna" : "Não tem"}</option>
                        {colunas.map((nome, i) => (
                          <option key={i} value={i}>
                            {String(nome || `Coluna ${i + 1}`)}
                          </option>
                        ))}
                      </select>
                    </label>
                  ))}
                </div>
                <p className="text-xs text-text-secondary">
                  {matriz.length - cabecalho - 1} linha(s) abaixo do cabeçalho (linha {cabecalho + 1} da planilha).
                </p>
                <div className="flex justify-end">
                  <Button onClick={conferir} loading={carregando} disabled={faltando.length > 0}>
                    {faltando.length ? `Falta escolher: ${faltando.map((f) => f.label).join(", ")}` : "Conferir linhas"}
                  </Button>
                </div>
              </div>
            )}

            {analise && (
              <div className="space-y-3">
                <div className="flex flex-wrap gap-x-4 gap-y-1">
                  <span>
                    <strong className="text-emerald-700">{analise.resumo.ok}</strong> pronto(s) para importar
                  </span>
                  {analise.resumo.duplicados > 0 && (
                    <span>
                      <strong className="text-amber-700">{analise.resumo.duplicados}</strong> já lançado(s)
                    </span>
                  )}
                  {analise.resumo.erros > 0 && (
                    <span>
                      <strong className="text-red-700">{analise.resumo.erros}</strong> com erro
                    </span>
                  )}
                  <span className="text-text-secondary">
                    {formatCurrency(analise.resumo.valor)} · {Number(analise.resumo.litros).toLocaleString("pt-BR")} L
                  </span>
                </div>
                <div className="max-h-80 overflow-auto rounded-lg border border-border">
                  <table className="w-full min-w-[640px] text-left text-xs">
                    <thead className="sticky top-0 bg-slate-50 text-text-secondary">
                      <tr>
                        <th className="px-2 py-2">Linha</th>
                        <th className="px-2 py-2">Situação</th>
                        <th className="px-2 py-2">Data</th>
                        <th className="px-2 py-2">Placa</th>
                        <th className="px-2 py-2 text-right">Litros</th>
                        <th className="px-2 py-2 text-right">Valor</th>
                        <th className="px-2 py-2 text-right">Km</th>
                      </tr>
                    </thead>
                    <tbody>
                      {analise.linhas.map((l) => (
                        <tr key={l.linha} className="border-t border-border align-top">
                          <td className="px-2 py-1.5 text-text-secondary">{l.linha}</td>
                          <td className="px-2 py-1.5">
                            <span className={`rounded px-1.5 py-0.5 font-medium ${STATUS[l.status].cls}`}>
                              {STATUS[l.status].label}
                            </span>
                            {l.motivo && <div className="mt-0.5 text-text-secondary">{l.motivo}</div>}
                          </td>
                          <td className="px-2 py-1.5">{dataBr(l.data)}</td>
                          <td className="px-2 py-1.5 font-mono">{l.placa || "—"}</td>
                          <td className="px-2 py-1.5 text-right">{l.litros != null ? l.litros.toLocaleString("pt-BR") : "—"}</td>
                          <td className="px-2 py-1.5 text-right">{l.valor != null ? formatCurrency(l.valor) : "—"}</td>
                          <td className="px-2 py-1.5 text-right">{l.km != null ? l.km.toLocaleString("pt-BR") : "—"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="flex flex-wrap justify-end gap-2">
                  <Button variant="outline" onClick={() => setAnalise(null)}>
                    Voltar às colunas
                  </Button>
                  <Button onClick={importar} loading={carregando} disabled={analise.resumo.ok === 0}>
                    {analise.resumo.ok === 0
                      ? "Nada para importar"
                      : `Importar ${analise.resumo.ok} abastecimento(s)`}
                  </Button>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </Modal>
  );
}

ImportarAbastecimentos.propTypes = {
  isOpen: PropTypes.bool.isRequired,
  onClose: PropTypes.func.isRequired,
  onImported: PropTypes.func,
};
