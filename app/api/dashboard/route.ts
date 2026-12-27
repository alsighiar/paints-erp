import { InvoiceStatus, InvoiceType, MixingOrderStatus, VoucherStatus, VoucherType } from "@/app/generated/prisma/client";
import { handleApiError, jsonOk } from "@/src/lib/api-helpers";
import { requireAuth } from "@/src/lib/auth";
import { prisma } from "@/src/lib/db";
import { addDecimal, roundMoney, subtractDecimal, toDecimal } from "@/src/lib/decimal";
import { hasPermission } from "@/src/lib/permissions";

export async function GET() {
  try {
    const user = await requireAuth();
    const tid = user.tenantId;
    const canSeeCosts = hasPermission(user.role, "costs:read");
    const canSeeFinancial = hasPermission(user.role, "reports:financial:read");

    const now = new Date();
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);

    const [
      itemsCount,
      warehousesCount,
      partiesCount,
      salesInvoices,
      purchaseInvoices,
      vouchers,
      valuations,
      recentInvoices,
      mixingCount,
    ] = await Promise.all([
      prisma.item.count({ where: { tenantId: tid, isActive: true } }),
      prisma.warehouse.count({ where: { tenantId: tid, isActive: true } }),
      prisma.party.count({ where: { tenantId: tid, isActive: true } }),
      prisma.invoice.findMany({
        where: {
          tenantId: tid,
          status: InvoiceStatus.POSTED,
          type: { in: [InvoiceType.SALES, InvoiceType.SALES_RETURN] },
          invoiceDate: { gte: monthStart },
        },
        select: { type: true, total: true },
      }),
      canSeeCosts
        ? prisma.invoice.findMany({
            where: {
              tenantId: tid,
              status: InvoiceStatus.POSTED,
              type: { in: [InvoiceType.PURCHASE, InvoiceType.PURCHASE_RETURN] },
              invoiceDate: { gte: monthStart },
            },
            select: { type: true, total: true },
          })
        : Promise.resolve([]),
      canSeeFinancial
        ? prisma.voucher.findMany({
            where: { tenantId: tid, status: VoucherStatus.POSTED, voucherDate: { gte: monthStart } },
            select: { type: true, amount: true },
          })
        : Promise.resolve([]),
      canSeeCosts
        ? prisma.inventoryValuation.findMany({
            where: { tenantId: tid },
            select: { inventoryValue: true },
          })
        : Promise.resolve([]),
      prisma.invoice.findMany({
        where: { tenantId: tid },
        orderBy: { createdAt: "desc" },
        take: 6,
        select: {
          id: true,
          invoiceNumber: true,
          type: true,
          status: true,
          invoiceDate: true,
          total: true,
          party: { select: { name: true } },
        },
      }),
      prisma.colorMixingOrder.count({
        where: { tenantId: tid, status: MixingOrderStatus.COMPLETED, orderDate: { gte: monthStart } },
      }),
    ]);

    const monthlySales = salesInvoices.reduce((acc, inv) => {
      const t = toDecimal(inv.total.toString());
      return inv.type === InvoiceType.SALES ? addDecimal(acc, t) : subtractDecimal(acc, t);
    }, toDecimal(0));

    const monthlyPurchases = purchaseInvoices.reduce((acc, inv) => {
      const t = toDecimal(inv.total.toString());
      return inv.type === InvoiceType.PURCHASE ? addDecimal(acc, t) : subtractDecimal(acc, t);
    }, toDecimal(0));

    const totalReceipts = vouchers
      .filter((v) => v.type === VoucherType.RECEIPT)
      .reduce((acc, v) => addDecimal(acc, v.amount.toString()), toDecimal(0));
    const totalPayments = vouchers
      .filter((v) => v.type === VoucherType.PAYMENT)
      .reduce((acc, v) => addDecimal(acc, v.amount.toString()), toDecimal(0));

    const inventoryValue = valuations.reduce(
      (acc, v) => addDecimal(acc, v.inventoryValue.toString()),
      toDecimal(0),
    );

    return jsonOk({
      role: user.role,
      canSeeCosts,
      canSeeFinancial,
      itemsCount,
      warehousesCount,
      partiesCount,
      mixingCount,
      monthlySales: roundMoney(monthlySales).toString(),
      monthlyPurchases: canSeeCosts ? roundMoney(monthlyPurchases).toString() : null,
      monthlyReceipts: canSeeFinancial ? roundMoney(totalReceipts).toString() : null,
      monthlyPayments: canSeeFinancial ? roundMoney(totalPayments).toString() : null,
      inventoryValue: canSeeCosts ? roundMoney(inventoryValue).toString() : null,
      recentInvoices,
    });
  } catch (error) {
    return handleApiError(error);
  }
}
