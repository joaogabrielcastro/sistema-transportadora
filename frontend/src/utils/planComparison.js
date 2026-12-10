/** Colunas da matriz de comparação (ordem exibida). */
export const COMPARE_PLAN_IDS = ["starter", "fiscal", "complete"];

export const COMPARE_PLAN_HEADERS = {
  starter: "Gestão",
  fiscal: "Gestão Pro",
  complete: "Gestão Total",
};

/**
 * Matriz de funcionalidades por plano.
 * Valor: true | false | string (texto curto)
 * Deve espelhar PLAN_FEATURES + o que o app já entrega em todos os planos.
 */
export const PLAN_COMPARE_SECTIONS = [
  {
    id: "frota",
    title: "Gestão da frota",
    rows: [
      {
        label: "Veículos na frota",
        starter: "Até 5",
        fiscal: "Até 40",
        complete: "Até 100",
      },
      {
        label: "Perfil da operação",
        starter: "Frota pequena",
        fiscal: "Porte médio",
        complete: "Porte maior",
      },
      {
        label: "Dashboard da operação",
        starter: true,
        fiscal: true,
        complete: true,
      },
      {
        label: "Cadastro de caminhões, cavalos e carretas",
        starter: true,
        fiscal: true,
        complete: true,
      },
      {
        label: "Composição cavalo + carreta",
        starter: true,
        fiscal: true,
        complete: true,
      },
      {
        label: "Motoristas, CNH e validade",
        starter: true,
        fiscal: true,
        complete: true,
      },
      {
        label: "Controle de pneus (uso e estoque)",
        starter: true,
        fiscal: true,
        complete: true,
      },
      {
        label: "Documentos do veículo",
        starter: true,
        fiscal: true,
        complete: true,
      },
    ],
  },
  {
    id: "custos",
    title: "Custos e manutenção",
    rows: [
      {
        label: "Gastos e abastecimento",
        starter: true,
        fiscal: true,
        complete: true,
      },
      {
        label: "Checklist e manutenção",
        starter: true,
        fiscal: true,
        complete: true,
      },
      {
        label: "Controle de vencimentos e km",
        starter: true,
        fiscal: true,
        complete: true,
      },
      {
        label: "Baixa de peças do estoque na manutenção",
        starter: false,
        fiscal: true,
        complete: true,
      },
    ],
  },
  {
    id: "fiscal",
    title: "NF-e, estoque e documentos fiscais",
    rows: [
      {
        label: "Importação de XML da NF-e",
        starter: false,
        fiscal: true,
        complete: true,
      },
      {
        label: "Cadastro manual de notas",
        starter: false,
        fiscal: true,
        complete: true,
      },
      {
        label: "Estoque de peças ligado à frota",
        starter: false,
        fiscal: true,
        complete: true,
      },
      {
        label: "Empresa fiscal e certificado",
        starter: "+ R$ 149/mês",
        fiscal: true,
        complete: true,
      },
      {
        label: "CNPJs emitindo",
        starter: "1",
        fiscal: "1",
        complete: "Até 5",
      },
      {
        label: "Emissão de CT-e",
        starter: "+ R$ 149/mês",
        fiscal: true,
        complete: true,
      },
      {
        label: "Emissão de MDF-e",
        starter: "+ R$ 149/mês",
        fiscal: true,
        complete: true,
      },
      {
        label: "Seguro / averbação",
        starter: "+ R$ 149/mês",
        fiscal: true,
        complete: true,
      },
      {
        label: "Contrato de frete e CIOT",
        starter: "+ R$ 149/mês",
        fiscal: true,
        complete: true,
      },
      {
        label: "Ordem de coleta (PDF / e-mail) — exclusivo cliente ABroto",
        starter: false,
        fiscal: false,
        complete: false,
      },
    ],
  },
  {
    id: "relatorios",
    title: "Relatórios e indicadores",
    rows: [
      {
        label: "Relatório de custo por km",
        starter: true,
        fiscal: true,
        complete: true,
      },
      {
        label: "Visão consolidada de gastos e manutenção",
        starter: true,
        fiscal: true,
        complete: true,
      },
      {
        label: "Fretes a receber por cliente (vencidos e a vencer)",
        starter: false,
        fiscal: false,
        complete: true,
      },
      {
        label: "Ranking de motoristas (nota de condução e consumo, com telemetria)",
        starter: false,
        fiscal: false,
        complete: true,
      },
      {
        label: "Contas a pagar (boletos, parcelas e vencimentos)",
        starter: false,
        fiscal: true,
        complete: true,
      },
      {
        label: "Pacote mensal para o contador (XML de CT-e/MDF-e e gastos)",
        starter: false,
        fiscal: true,
        complete: true,
      },
      {
        label: "Exportação PDF / planilha",
        starter: true,
        fiscal: true,
        complete: true,
      },
      {
        label: "Auditoria de alterações",
        starter: true,
        fiscal: true,
        complete: true,
      },
    ],
  },
  {
    id: "equipe",
    title: "Equipe e plataforma",
    rows: [
      {
        label: "Usuários por empresa",
        starter: "Até 2",
        fiscal: "Até 8",
        complete: "Até 20",
      },
      {
        label: "Perfis admin / operador / leitura",
        starter: true,
        fiscal: true,
        complete: true,
      },
      {
        label: "Teste de 5 dias (Gestão)",
        starter: true,
        fiscal: false,
        complete: false,
      },
    ],
  },
  {
    id: "servicos",
    title: "Atendimento",
    rows: [
      {
        label: "Importamos sua planilha de veículos e gastos",
        starter: false,
        fiscal: true,
        complete: true,
      },
      {
        label: "Suporte por WhatsApp",
        starter: true,
        fiscal: true,
        complete: "Prioritário",
      },
      {
        label: "Treinamento da equipe",
        starter: false,
        fiscal: false,
        complete: true,
      },
    ],
  },
  {
    id: "telemetria",
    title: "Telemetria (módulo adicional)",
    rows: [
      {
        label: "Rastreamento e mapa em tempo real",
        starter: "Add-on",
        fiscal: "Add-on",
        complete: "Add-on",
      },
      {
        label: "Dispositivos, geocercas e alertas",
        starter: "Add-on",
        fiscal: "Add-on",
        complete: "Add-on",
      },
      {
        label: "Incluído na mensalidade do plano",
        starter: false,
        fiscal: false,
        complete: false,
      },
      {
        label: "Com rastreador emprestado (por caminhão)",
        starter: "R$ 150/mês",
        fiscal: "R$ 150/mês",
        complete: "R$ 150/mês",
      },
      {
        label: "Adesão por caminhão (instalação)",
        starter: "R$ 500",
        fiscal: "R$ 500",
        complete: "R$ 250",
      },
    ],
  },
];
