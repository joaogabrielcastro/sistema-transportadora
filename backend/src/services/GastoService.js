import prisma from "../lib/prisma.js";
import { gastosModel } from "../models/gastosModel.js";
import { caminhoesModel } from "../models/caminhoesModel.js";
import {
  syncKmFromRegistro,
  recalculateKmAtual,
} from "./KmCaminhaoService.js";
import { EstoqueService } from "./NotaFiscalService.js";
import { dataLocalBrasil } from "./viagens/viagemRules.js";

const assertCaminhaoPertenceAoTenant = async (tenantId, caminhaoId) => {
  const caminhao = await caminhoesModel.getById(tenantId, caminhaoId);
  if (!caminhao) {
    throw new Error("Caminhão não encontrado");
  }
  return caminhao;
};

const assertMotoristaPertenceAoTenant = async (tenantId, motoristaId) => {
  if (motoristaId == null || motoristaId === "") return null;
  const motorista = await prisma.motoristas.findFirst({
    where: { id: Number(motoristaId), tenant_id: Number(tenantId) },
    select: { id: true },
  });
  if (!motorista) {
    const err = new Error("Motorista não encontrado");
    err.statusCode = 400;
    throw err;
  }
  return motorista;
};

/** Despesas de viagem só mudam pela viagem (permissões próprias e histórico). */
const assertNaoVinculadoAViagem = (gasto) => {
  if (gasto?.viagem_id) {
    const err = new Error(
      "Esta despesa pertence a uma viagem. Altere ou exclua pela tela da viagem.",
    );
    err.statusCode = 409;
    err.code = "GASTO_DE_VIAGEM";
    throw err;
  }
};

export class GastoService {
  static async createWithCaminhaoUpdate(tenantId, gastoData) {
    const {
      produto_id,
      quantidade_estoque,
      ...rest
    } = gastoData;
    const novoKm = rest.km_registro;
    const caminhaoId = rest.caminhao_id;

    if (caminhaoId) {
      await assertCaminhaoPertenceAoTenant(tenantId, caminhaoId);
    }
    if (rest.motorista_id) {
      await assertMotoristaPertenceAoTenant(tenantId, rest.motorista_id);
    }

    const novoGasto = await prisma.$transaction(async (tx) => {
      const createData = {
        ...rest,
        tenant_id: Number(tenantId),
      };
      if (produto_id) {
        createData.produto_id = Number(produto_id);
      }

      const gastoCriado = await tx.gastos.create({
        data: createData,
        include: {
          caminhoes: {
            select: { placa: true },
          },
          tipos_gastos: {
            select: { nome_tipo: true },
          },
        },
      });

      if (produto_id) {
        const qtd =
          quantidade_estoque != null && quantidade_estoque !== ""
            ? Number(quantidade_estoque)
            : 1;
        await EstoqueService.baixarComTx(tx, tenantId, {
          produto_id,
          quantidade: qtd,
          caminhao_id: caminhaoId,
          motivo: `Gasto #${gastoCriado.id}`,
        });
      }

      if (caminhaoId && novoKm != null) {
        await syncKmFromRegistro(caminhaoId, novoKm, { tx, tenantId });
      }

      return gastoCriado;
    });

    return gastosModel.getById(tenantId, novoGasto.id);
  }

  static async updateWithCaminhaoUpdate(tenantId, id, gastoData) {
    const existing = await gastosModel.getById(tenantId, id);
    if (!existing) {
      throw new Error("Gasto não encontrado");
    }
    assertNaoVinculadoAViagem(existing);

    const { produto_id, quantidade_estoque, ...rest } = gastoData;
    void produto_id;
    void quantidade_estoque;

    if (rest.caminhao_id) {
      await assertCaminhaoPertenceAoTenant(tenantId, rest.caminhao_id);
    }
    if (rest.motorista_id) {
      await assertMotoristaPertenceAoTenant(tenantId, rest.motorista_id);
    }

    // Contas a pagar: o dia do pagamento acompanha o status.
    if (rest.status_pagamento !== undefined) {
      if (rest.status_pagamento !== "pago") rest.pago_em = null;
      else if (!existing.pago_em) rest.pago_em = new Date(`${dataLocalBrasil(new Date())}T00:00:00Z`);
    }

    const parsedId = Number(id);
    const caminhaoId = rest.caminhao_id ?? existing.caminhao_id;
    const kmAlterado = rest.km_registro !== undefined;
    const novoKm = kmAlterado ? rest.km_registro : undefined;

    await prisma.$transaction(async (tx) => {
      const updated = await tx.gastos.updateMany({
        where: { id: parsedId, tenant_id: Number(tenantId) },
        data: rest,
      });
      if (updated.count === 0) {
        throw new Error("Gasto não encontrado");
      }

      if (!caminhaoId) return;

      if (kmAlterado && novoKm != null && novoKm !== "") {
        await syncKmFromRegistro(caminhaoId, novoKm, { tx, tenantId });
      } else if (kmAlterado) {
        await recalculateKmAtual(caminhaoId, { tx, tenantId });
      }
    });

    return gastosModel.getById(tenantId, parsedId);
  }

  static async deleteWithKmSync(tenantId, id) {
    const existing = await gastosModel.getById(tenantId, id);
    if (!existing) {
      throw new Error("Gasto não encontrado");
    }
    assertNaoVinculadoAViagem(existing);

    const caminhaoId = existing.caminhao_id;

    await prisma.$transaction(async (tx) => {
      if (existing.produto_id) {
        await EstoqueService.estornarBaixaPorMotivoComTx(tx, tenantId, {
          motivo: `Gasto #${id}`,
          prefixo: `Gasto #${id} —`,
        });
      }
      await tx.gastos.deleteMany({
        where: { id: Number(id), tenant_id: Number(tenantId) },
      });
      if (caminhaoId) {
        await recalculateKmAtual(caminhaoId, { tx, tenantId });
      }
    });
  }
}
