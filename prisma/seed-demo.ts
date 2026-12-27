import "dotenv/config";
import { PrismaPg } from "@prisma/adapter-pg";
import { hash } from "bcryptjs";
import Decimal from "decimal.js";
import {
  ItemType,
  PartyType,
  PriceTier,
  PrismaClient,
  StockMovementType,
  UserRole,
  WarehouseType,
} from "../app/generated/prisma/client";

/**
 * Optional demo seed for local testing only.
 * Run `npm run seed` first for the clean production baseline,
 * then optionally `npm run seed:demo`.
 */
const connectionString = process.env.DATABASE_URL;
if (!connectionString) throw new Error("DATABASE_URL is not configured");

const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString }) });

async function main() {
  const tenantSlug = (process.env.SEED_TENANT_SLUG ?? "main-company").trim().toLowerCase();
  const tenant = await prisma.tenant.findUnique({ where: { slug: tenantSlug } });
  if (!tenant) throw new Error(`Tenant "${tenantSlug}" not found. Run npm run seed first.`);
  const tid = tenant.id;

  const branch = await prisma.branch.findFirstOrThrow({ where: { tenantId: tid } });
  const whMain = await prisma.warehouse.findFirstOrThrow({ where: { tenantId: tid, code: "WH-MAIN" } });
  const whShow = await prisma.warehouse.upsert({
    where: { tenantId_branchId_code: { tenantId: tid, branchId: branch.id, code: "WH-SHOW" } },
    update: {},
    create: {
      tenantId: tid,
      branchId: branch.id,
      code: "WH-SHOW",
      name: "معرض المبيعات",
      type: WarehouseType.SHOWROOM,
    },
  });

  const adminUser = await prisma.user.findFirstOrThrow({ where: { tenantId: tid, role: UserRole.ADMIN } });
  const extraUsers = [
    { email: "accountant@demo.local", name: "محاسب تجريبي", pass: "Accountant@1234", role: UserRole.ACCOUNTANT },
    { email: "cashier@demo.local", name: "كاشير تجريبي", pass: "Cashier@1234", role: UserRole.CASHIER },
    { email: "storekeeper@demo.local", name: "أمين مخزن تجريبي", pass: "Store@1234", role: UserRole.STOREKEEPER },
    { email: "auditor@demo.local", name: "مراجع تجريبي", pass: "Auditor@1234", role: UserRole.AUDITOR },
  ];
  for (const u of extraUsers) {
    const exists = await prisma.user.findUnique({ where: { tenantId_email: { tenantId: tid, email: u.email } } });
    if (!exists) {
      await prisma.user.create({
        data: { tenantId: tid, branchId: branch.id, email: u.email, name: u.name, passwordHash: await hash(u.pass, 12), role: u.role },
      });
    }
  }

  const invAcc = await prisma.account.findUniqueOrThrow({ where: { tenantId_code: { tenantId: tid, code: "1301" } } });
  const rawAcc = await prisma.account.findUniqueOrThrow({ where: { tenantId_code: { tenantId: tid, code: "1302" } } });
  const revAcc = await prisma.account.findUniqueOrThrow({ where: { tenantId_code: { tenantId: tid, code: "4101" } } });
  const cogsAcc = await prisma.account.findUniqueOrThrow({ where: { tenantId_code: { tenantId: tid, code: "5101" } } });
  const arAcc = await prisma.account.findUniqueOrThrow({ where: { tenantId_code: { tenantId: tid, code: "1201" } } });
  const apAcc = await prisma.account.findUniqueOrThrow({ where: { tenantId_code: { tenantId: tid, code: "2101" } } });
  const plRetail = await prisma.priceList.findUniqueOrThrow({ where: { tenantId_tier: { tenantId: tid, tier: PriceTier.RETAIL } } });

  const units = await prisma.unit.findMany({ where: { tenantId: tid } });
  const uMap = new Map(units.map((u) => [u.code, u.id]));

  const cat = await prisma.itemCategory.upsert({
    where: { tenantId_code: { tenantId: tid, code: "DEMO-PAINTS" } },
    update: {},
    create: { tenantId: tid, code: "DEMO-PAINTS", name: "دهانات تجريبية" },
  });

  const demoItems = [
    { code: "BASE-WHT", barcode: "6229000000011", name: "بيز أبيض مط 15 لتر", type: ItemType.PAINT_BASE, unit: "PAIL", inv: rawAcc.id, price: "950", cost: "720", qty: "30", wh: whMain.id },
    { code: "CLR-BLU", barcode: "6229000000028", name: "صبغة أزرق مركز", type: ItemType.COLORANT, unit: "ML", inv: rawAcc.id, price: "0.65", cost: "0.42", qty: "5000", wh: whMain.id },
    { code: "MIX-SKY", barcode: "6229000000035", name: "دهان أزرق سماوي مخلوط", type: ItemType.CUSTOM_MIXED_PAINT, unit: "PAIL", inv: invAcc.id, price: "1100", cost: "745", qty: "5", wh: whShow.id },
    { code: "CEM-50", barcode: "6229000000042", name: "أسمنت بورتلاندي 50 كجم", type: ItemType.COMMERCIAL, unit: "BAG", inv: invAcc.id, price: "155", cost: "132", qty: "100", wh: whShow.id },
  ];

  for (const s of demoItems) {
    const baseUnitId = uMap.get(s.unit)!;
    const item = await prisma.item.upsert({
      where: { tenantId_code: { tenantId: tid, code: s.code } },
      update: {},
      create: {
        tenantId: tid,
        categoryId: cat.id,
        baseUnitId,
        inventoryAccountId: s.inv,
        revenueAccountId: revAcc.id,
        cogsAccountId: cogsAcc.id,
        code: s.code,
        barcode: s.barcode,
        name: s.name,
        type: s.type,
      },
    });
    await prisma.itemUnit.upsert({
      where: { tenantId_itemId_unitId: { tenantId: tid, itemId: item.id, unitId: baseUnitId } },
      update: {},
      create: { tenantId: tid, itemId: item.id, unitId: baseUnitId, conversionFactor: new Decimal(1), isBaseUnit: true },
    });
    const ep = await prisma.itemPrice.findFirst({ where: { tenantId: tid, itemId: item.id, priceListId: plRetail.id, unitId: baseUnitId } });
    if (!ep) {
      await prisma.itemPrice.create({ data: { tenantId: tid, itemId: item.id, priceListId: plRetail.id, unitId: baseUnitId, unitPrice: new Decimal(s.price) } });
    }
    const batch = await prisma.batch.upsert({
      where: { tenantId_itemId_batchNumber: { tenantId: tid, itemId: item.id, batchNumber: "DEMO-OPEN" } },
      update: {},
      create: { tenantId: tid, itemId: item.id, batchNumber: "DEMO-OPEN" },
    });
    const eb = await prisma.inventoryBalance.findUnique({ where: { tenantId_warehouseId_itemId_batchId: { tenantId: tid, warehouseId: s.wh, itemId: item.id, batchId: batch.id } } });
    if (!eb) {
      const q = new Decimal(s.qty);
      const c = new Decimal(s.cost);
      await prisma.inventoryBalance.create({ data: { tenantId: tid, warehouseId: s.wh, itemId: item.id, batchId: batch.id, quantity: q } });
      await prisma.inventoryValuation.upsert({
        where: { tenantId_warehouseId_itemId: { tenantId: tid, warehouseId: s.wh, itemId: item.id } },
        update: {},
        create: { tenantId: tid, warehouseId: s.wh, itemId: item.id, quantityOnHand: q, weightedAverageCost: c, inventoryValue: q.times(c).toDecimalPlaces(4) },
      });
      await prisma.stockMovement.upsert({
        where: { tenantId_movementNumber: { tenantId: tid, movementNumber: `DEMO-OPEN-${s.code}` } },
        update: {},
        create: {
          tenantId: tid, branchId: branch.id, itemId: item.id, batchId: batch.id, destinationWarehouseId: s.wh,
          movementType: StockMovementType.RECEIPT, documentType: "DEMO_OPENING", movementNumber: `DEMO-OPEN-${s.code}`,
          movementDate: new Date(), quantity: q, unitCost: c, totalCost: q.times(c).toDecimalPlaces(4), reason: "رصيد تجريبي", createdById: adminUser.id,
        },
      });
    }
  }

  await prisma.party.upsert({
    where: { tenantId_code: { tenantId: tid, code: "DEMO-CUST" } },
    update: {},
    create: { tenantId: tid, code: "DEMO-CUST", name: "عميل تجريبي", type: PartyType.CUSTOMER, receivableAccountId: arAcc.id, creditLimit: new Decimal("100000") },
  });
  await prisma.party.upsert({
    where: { tenantId_code: { tenantId: tid, code: "DEMO-SUPP" } },
    update: {},
    create: { tenantId: tid, code: "DEMO-SUPP", name: "مورد تجريبي", type: PartyType.SUPPLIER, payableAccountId: apAcc.id },
  });

  console.log("Demo data seeded successfully.");
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
