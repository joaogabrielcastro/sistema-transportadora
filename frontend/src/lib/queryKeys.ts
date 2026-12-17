type ListParams = Record<string, unknown>;

export const queryKeys = {
  ops: {
    alerts: ["ops", "alerts"] as const,
  },
  caminhoes: {
    all: ["caminhoes"] as const,
    list: (params: ListParams) => ["caminhoes", "list", params] as const,
    byPlaca: (placa: string) => ["caminhoes", "by-placa", placa] as const,
    detail: (placa: string) => ["caminhoes", "detail", placa] as const,
    documentos: (placa: string) => ["caminhoes", "documentos", placa] as const,
    search: (term: string, tipo?: string) =>
      ["caminhoes", "search", term, tipo || ""] as const,
  },
  reports: {
    overview: ["reports", "overview"] as const,
    costPerKm: (params: ListParams) =>
      ["reports", "cost-per-km", params] as const,
    costPerKmTrend: (params: ListParams) =>
      ["reports", "cost-per-km-trend", params] as const,
  },
  gastos: {
    all: ["gastos"] as const,
  },
  checklist: {
    all: ["checklist"] as const,
  },
  pneus: {
    all: ["pneus"] as const,
    emUso: (params: ListParams) => ["pneus", "em-uso", params] as const,
    estoque: (params: ListParams) => ["pneus", "estoque", params] as const,
    detail: (id: number | string) => ["pneus", "detail", id] as const,
    byCaminhao: (id: number | string, params: ListParams) =>
      ["pneus", "by-caminhao", id, params] as const,
    status: ["pneus", "status"] as const,
    posicoes: ["pneus", "posicoes"] as const,
  },
  manutencaoMeta: {
    all: ["manutencao-meta"] as const,
    itens: ["manutencao-meta", "itens-checklist"] as const,
    tipos: ["manutencao-meta", "tipos-gastos"] as const,
  },
  ordemColeta: {
    all: ["ordem-coleta"] as const,
    historico: (page: number) => ["ordem-coleta", "historico", page] as const,
  },
  registros: {
    all: ["registros"] as const,
    list: (params: ListParams) => ["registros", "list", params] as const,
  },
  viagens: {
    all: ["viagens"] as const,
    list: (params: ListParams) => ["viagens", "list", params] as const,
    resumo: (params: ListParams) => ["viagens", "resumo", params] as const,
    relatorio: (params: ListParams) => ["viagens", "relatorio", params] as const,
    detail: (id: number | string) => ["viagens", "detail", String(id)] as const,
    historico: (id: number | string) => ["viagens", "historico", String(id)] as const,
    sugestoes: ["viagens", "sugestoes"] as const,
    aReceber: (params: ListParams) => ["viagens", "a-receber", params] as const,
  },
  contasPagar: {
    all: ["contas-pagar"] as const,
    list: (params: ListParams) => ["contas-pagar", "list", params] as const,
    fornecedores: ["contas-pagar", "fornecedores"] as const,
  },
  paradas: {
    all: ["paradas"] as const,
    list: (params: ListParams) => ["paradas", "list", params] as const,
    disponibilidade: ["paradas", "disponibilidade"] as const,
  },
  clientes: {
    all: ["clientes"] as const,
    list: (params: ListParams) => ["clientes", "list", params] as const,
    detail: (id: number | string) => ["clientes", "detail", String(id)] as const,
  },
  motoristas: {
    list: (params: ListParams) => ["motoristas", "list", params] as const,
  },
  fiscal: {
    all: ["fiscal"] as const,
    cteList: (params: ListParams) => ["fiscal", "cte", "list", params] as const,
    mdfeList: (params: ListParams) =>
      ["fiscal", "mdfe", "list", params] as const,
    ciotList: (params: ListParams) =>
      ["fiscal", "ciot", "list", params] as const,
    contratosFrete: (params: ListParams) =>
      ["fiscal", "contratos-frete", "list", params] as const,
    clientes: (term: string) => ["fiscal", "clientes", term || ""] as const,
    empresas: () => ["fiscal", "empresas"] as const,
    seguroConfig: () => ["fiscal", "seguro", "config"] as const,
    veiculoDados: (caminhaoId: number | string) =>
      ["fiscal", "veiculo-dados", String(caminhaoId ?? "")] as const,
    mdfeHeranca: (cteIds: string) =>
      ["fiscal", "mdfe", "heranca", cteIds] as const,
    reboquesPreview: (params: ListParams) =>
      ["fiscal", "mdfe", "reboques-preview", params] as const,
  },
  billing: {
    plans: ["billing", "plans"] as const,
    plan: (lid: string) => ["billing", "plan", lid] as const,
    status: ["billing", "status"] as const,
  },
  telemetry: {
    all: ["telemetry"] as const,
    devices: (params: ListParams = {}) =>
      ["telemetry", "devices", params] as const,
    device: (id: number | string) => ["telemetry", "device", String(id)] as const,
    current: (params: ListParams = {}) =>
      ["telemetry", "current", params] as const,
    history: (params: ListParams) => ["telemetry", "history", params] as const,
    geofences: () => ["telemetry", "geofences"] as const,
    alerts: (params: ListParams = {}) =>
      ["telemetry", "alerts", params] as const,
    efficiency: (params: ListParams = {}) =>
      ["telemetry", "efficiency", params] as const,
    driving: (params: ListParams = {}) =>
      ["telemetry", "driving", params] as const,
    ranking: (params: ListParams = {}) =>
      ["telemetry", "ranking", params] as const,
    commands: (params: ListParams = {}) =>
      ["telemetry", "commands", params] as const,
  },
};
