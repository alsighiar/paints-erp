import "dotenv/config";
import { PrismaPg } from "@prisma/adapter-pg";
import { hash } from "bcryptjs";
import Decimal from "decimal.js";
import {
  AccountType,
  FiscalPeriodStatus,
  NormalBalance,
  PaymentChannelType,
  PriceTier,
  PrismaClient,
  UserRole,
  WarehouseType,
} from "../app/generated/prisma/client";

const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  throw new Error("DATABASE_URL is not configured");
}

const adapter = new PrismaPg({ connectionString });
const prisma = new PrismaClient({ adapter });

function requiredEnv(name: string): string {
  const value = process.env[name];
  if (!value || !value.trim()) {
    throw new Error(`${name} is required`);
  }
  return value;
}

async function main() {
  const tenantSlug = (process.env.SEED_TENANT_SLUG ?? "main-company").trim().toLowerCase();
  const tenantName = (process.env.SEED_TENANT_NAME ?? "شركة الدهانات ومواد البناء").trim();
  const adminName = (process.env.SEED_ADMIN_NAME ?? "مدير النظام").trim();
  const adminEmail = requiredEnv("SEED_ADMIN_EMAIL").trim().toLowerCase();
  const adminPassword = requiredEnv("SEED_ADMIN_PASSWORD");
  const deletePassword = requiredEnv("SEED_DELETE_PASSWORD");
  const currencyCode = (process.env.SEED_CURRENCY_CODE ?? "EGP").trim().toUpperCase();
  const [adminPasswordHash, deletePasswordHash] = await Promise.all([
    hash(adminPassword, 12),
    hash(deletePassword, 12),
  ]);

  console.log(`Seeding clean production baseline for "${tenantName}" (${tenantSlug})...`);

  // 1. Tenant
  const tenant = await prisma.tenant.upsert({
    where: { slug: tenantSlug },
    update: {},
    create: {
      slug: tenantSlug,
      name: tenantName,
      isActive: true,
    },
  });
  const tid = tenant.id;

  // 2. Tenant Settings
  await prisma.tenantSettings.upsert({
    where: { tenantId: tid },
    update: { deletePasswordHash },
    create: {
      tenantId: tid,
      deletePasswordHash,
      companyName: tenantName,
      currencyCode,
      idleTimeoutMinutes: 30,
    },
  });

  // 3. Default Branch
  const branch = await prisma.branch.upsert({
    where: { tenantId_code: { tenantId: tid, code: "BR-01" } },
    update: {},
    create: {
      tenantId: tid,
      code: "BR-01",
      name: "الفرع الرئيسي",
    },
  });

  // 4. Default Warehouse
  await prisma.warehouse.upsert({
    where: { tenantId_branchId_code: { tenantId: tid, branchId: branch.id, code: "WH-MAIN" } },
    update: {},
    create: {
      tenantId: tid,
      branchId: branch.id,
      code: "WH-MAIN",
      name: "المخزن الرئيسي",
      type: WarehouseType.MAIN_WAREHOUSE,
    },
  });

  // 5. Admin User (env-configurable)
  await prisma.user.upsert({
    where: { tenantId_email: { tenantId: tid, email: adminEmail } },
    update: {
      branchId: branch.id,
      name: adminName,
      passwordHash: adminPasswordHash,
      role: UserRole.ADMIN,
      isActive: true,
    },
    create: {
      tenantId: tid,
      branchId: branch.id,
      email: adminEmail,
      name: adminName,
      passwordHash: adminPasswordHash,
      role: UserRole.ADMIN,
      isActive: true,
    },
  });

  // 6. Open Fiscal Periods (current & next year)
  const currentYear = new Date().getFullYear();
  for (const year of [currentYear, currentYear + 1]) {
    await prisma.fiscalPeriod.upsert({
      where: { tenantId_name: { tenantId: tid, name: `السنة المالية ${year}` } },
      update: {},
      create: {
        tenantId: tid,
        name: `السنة المالية ${year}`,
        startDate: new Date(`${year}-01-01`),
        endDate: new Date(`${year}-12-31`),
        status: FiscalPeriodStatus.OPEN,
      },
    });
  }

  // 7. Standard Arabic Chart of Accounts
  const accountsSpec: Array<{
    code: string;
    name: string;
    type: AccountType;
    normal: NormalBalance;
    parentCode?: string;
    posting?: boolean;
    system?: boolean;
  }> = [
    { code: "1000", name: "الأصول", type: AccountType.ASSET, normal: NormalBalance.DEBIT, posting: false, system: true },
    { code: "1100", name: "الأصول المتداولة", type: AccountType.ASSET, normal: NormalBalance.DEBIT, parentCode: "1000", posting: false, system: true },
    { code: "1101", name: "الخزينة النقدية الرئيسية", type: AccountType.ASSET, normal: NormalBalance.DEBIT, parentCode: "1100", system: true },
    { code: "1102", name: "الحساب البنكي الرئيسي", type: AccountType.ASSET, normal: NormalBalance.DEBIT, parentCode: "1100", system: true },
    { code: "1103", name: "فودافون كاش", type: AccountType.ASSET, normal: NormalBalance.DEBIT, parentCode: "1100", system: true },
    { code: "1104", name: "إنستا باي", type: AccountType.ASSET, normal: NormalBalance.DEBIT, parentCode: "1100", system: true },
    { code: "1105", name: "أوراق قبض وشيكات", type: AccountType.ASSET, normal: NormalBalance.DEBIT, parentCode: "1100", system: true },
    { code: "1201", name: "ذمم العملاء (المدينون)", type: AccountType.ASSET, normal: NormalBalance.DEBIT, parentCode: "1100", system: true },
    { code: "1301", name: "مخزون البضاعة والدهانات", type: AccountType.ASSET, normal: NormalBalance.DEBIT, parentCode: "1100", system: true },
    { code: "1302", name: "مخزون الخامات والصبغات", type: AccountType.ASSET, normal: NormalBalance.DEBIT, parentCode: "1100", system: true },
    { code: "1401", name: "ضريبة قيمة مضافة (مدخلات)", type: AccountType.ASSET, normal: NormalBalance.DEBIT, parentCode: "1100", system: true },

    { code: "2000", name: "الالتزامات", type: AccountType.LIABILITY, normal: NormalBalance.CREDIT, posting: false, system: true },
    { code: "2101", name: "ذمم الموردين (الدائنون)", type: AccountType.LIABILITY, normal: NormalBalance.CREDIT, parentCode: "2000", system: true },
    { code: "2201", name: "ضريبة قيمة مضافة (مخرجات)", type: AccountType.LIABILITY, normal: NormalBalance.CREDIT, parentCode: "2000", system: true },

    { code: "3000", name: "حقوق الملكية", type: AccountType.EQUITY, normal: NormalBalance.CREDIT, posting: false, system: true },
    { code: "3101", name: "رأس المال", type: AccountType.EQUITY, normal: NormalBalance.CREDIT, parentCode: "3000", system: true },
    { code: "3201", name: "أرصدة افتتاحية / أرباح محتجزة", type: AccountType.EQUITY, normal: NormalBalance.CREDIT, parentCode: "3000", system: true },

    { code: "4000", name: "الإيرادات", type: AccountType.REVENUE, normal: NormalBalance.CREDIT, posting: false, system: true },
    { code: "4101", name: "إيرادات المبيعات", type: AccountType.REVENUE, normal: NormalBalance.CREDIT, parentCode: "4000", system: true },
    { code: "4102", name: "مرتجعات وخصومات المبيعات", type: AccountType.REVENUE, normal: NormalBalance.DEBIT, parentCode: "4000", system: true },

    { code: "5000", name: "المصروفات والتكاليف", type: AccountType.EXPENSE, normal: NormalBalance.DEBIT, posting: false, system: true },
    { code: "5101", name: "تكلفة البضاعة المباعة", type: AccountType.EXPENSE, normal: NormalBalance.DEBIT, parentCode: "5000", system: true },
    { code: "5201", name: "فروق تسوية الجرد والمخزون", type: AccountType.EXPENSE, normal: NormalBalance.DEBIT, parentCode: "5000", system: true },
    { code: "5301", name: "مصروفات تشغيلية وإدارية", type: AccountType.EXPENSE, normal: NormalBalance.DEBIT, parentCode: "5000", system: true },
  ];

  const accountMap = new Map<string, string>();
  for (const a of accountsSpec) {
    const parentId = a.parentCode ? accountMap.get(a.parentCode) ?? null : null;
    const acc = await prisma.account.upsert({
      where: { tenantId_code: { tenantId: tid, code: a.code } },
      update: {},
      create: {
        tenantId: tid,
        parentId,
        code: a.code,
        name: a.name,
        type: a.type,
        normalBalance: a.normal,
        isPostingAllowed: a.posting ?? true,
        isSystem: a.system ?? false,
      },
    });
    accountMap.set(a.code, acc.id);
  }

  // 8. Payment Channels
  const channelsSpec = [
    { code: "CH-CASH", name: "الخزينة النقدية الرئيسية", type: PaymentChannelType.CASH, accountCode: "1101" },
    { code: "CH-BANK", name: "الحساب البنكي", type: PaymentChannelType.BANK, accountCode: "1102" },
    { code: "CH-VF", name: "فودافون كاش", type: PaymentChannelType.MOBILE_WALLET, accountCode: "1103" },
    { code: "CH-IP", name: "إنستا باي", type: PaymentChannelType.INSTANT_TRANSFER, accountCode: "1104" },
    { code: "CH-CHK", name: "حافظة الشيكات", type: PaymentChannelType.CHECK, accountCode: "1105" },
  ];
  for (const ch of channelsSpec) {
    await prisma.paymentChannel.upsert({
      where: { tenantId_code: { tenantId: tid, code: ch.code } },
      update: {},
      create: {
        tenantId: tid,
        code: ch.code,
        name: ch.name,
        type: ch.type,
        accountId: accountMap.get(ch.accountCode)!,
      },
    });
  }

  // 9. Dynamic Units of Measure (editable/extensible from /settings)
  const unitsSpec = [
    { code: "PCS", name: "وحدة", symbol: "وحدة" },
    { code: "MTR", name: "متر", symbol: "م" },
    { code: "KG", name: "كيلو", symbol: "كجم" },
    { code: "TON", name: "طن", symbol: "طن" },
    { code: "CTN", name: "كرتونة", symbol: "كرتونة" },
    { code: "LTR", name: "لتر", symbol: "لتر" },
    { code: "ML", name: "مل", symbol: "مل" },
    { code: "GAL", name: "جالون", symbol: "جالون" },
    { code: "PAIL", name: "بستلة", symbol: "بستلة" },
    { code: "BAG", name: "شيكارة", symbol: "شيكارة" },
    { code: "CAN", name: "علبة", symbol: "علبة" },
  ];
  for (const u of unitsSpec) {
    await prisma.unit.upsert({
      where: { tenantId_code: { tenantId: tid, code: u.code } },
      update: {},
      create: { tenantId: tid, code: u.code, name: u.name, symbol: u.symbol },
    });
  }

  // 10. Price Lists
  const priceListsSpec = [
    { code: "PL-RETAIL", name: "سعر القطاعي", tier: PriceTier.RETAIL },
    { code: "PL-WHOLE", name: "سعر الجملة", tier: PriceTier.WHOLESALE },
    { code: "PL-CONTR", name: "سعر المقاولين", tier: PriceTier.CONTRACTOR },
  ];
  for (const pl of priceListsSpec) {
    await prisma.priceList.upsert({
      where: { tenantId_tier: { tenantId: tid, tier: pl.tier } },
      update: {},
      create: { tenantId: tid, code: pl.code, name: pl.name, tier: pl.tier },
    });
  }

  // 11. Tax Rates
  await prisma.taxRate.upsert({
    where: { tenantId_code: { tenantId: tid, code: "VAT-0" } },
    update: {},
    create: { tenantId: tid, code: "VAT-0", name: "معفى من الضريبة (0%)", rate: new Decimal(0) },
  });
  await prisma.taxRate.upsert({
    where: { tenantId_code: { tenantId: tid, code: "VAT-14" } },
    update: {},
    create: { tenantId: tid, code: "VAT-14", name: "ضريبة قيمة مضافة (14%)", rate: new Decimal("14") },
  });

  console.log("Clean production baseline seeded successfully!");
  console.log(`Admin Email: ${adminEmail}`);
}

main()
  .catch((err) => {
    console.error("Production seed failed:", err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
