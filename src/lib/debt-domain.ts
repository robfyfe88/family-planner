import { z } from "zod";

export const moneySchema = z.number().int().min(0).max(2_000_000_000);
export const dateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((v) => {
    const d = new Date(`${v}T00:00:00Z`);
    return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === v;
  }, "Enter a valid date");
export const monthSchema = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/);
export const strategySchema = z.enum([
  "snowball",
  "avalanche",
  "minimum",
  "custom",
]);
export type Strategy = z.infer<typeof strategySchema>;
const rate = z.number().min(0).max(1000);
export const debtDetailsSchema = z.object({
  lender: z.string().max(200).default(""),
  category: z
    .enum([
      "consumer",
      "family-loan",
      "mortgage",
      "transactional",
      "salary-sacrifice",
    ])
    .default("consumer"),
  responsibleMember: z.string().max(200).default(""),
  originalPence: moneySchema.default(0),
  balanceAsOf: dateSchema,
  creditLimitPence: moneySchema.optional(),
  rateType: z
    .enum(["nominal", "effective", "apr", "free", "unknown"])
    .default("unknown"),
  annualRate: rate.default(0),
  provisionalRate: rate.default(0),
  requiredPence: moneySchema.default(0),
  dueDay: z.number().int().min(1).max(31).optional(),
  openedOn: dateSchema.optional(),
  termMonths: z.number().int().min(1).max(1200).optional(),
  contractualEnd: dateSchema.optional(),
  settlementPence: moneySchema.optional(),
  quoteExpires: dateSchema.optional(),
  allowOverpayment: z.boolean().default(true),
  monthlyOverpaymentCapPence: moneySchema.optional(),
  settlementFeePence: moneySchema.default(0),
  restrictions: z.string().max(2000).default(""),
  promotionalRate: rate.optional(),
  promotionalEnd: dateSchema.optional(),
  eligible: z.boolean().default(true),
  statusBeforeSettlement: z
    .enum(["active", "settled", "disputed", "excluded", "archived"])
    .optional(),
  priority: z.number().int().min(0).max(10000).default(0),
  notes: z.string().max(5000).default(""),
  minimumChanges: z
    .array(z.object({ month: monthSchema, amountPence: moneySchema }))
    .max(100)
    .default([]),
});
export type DebtDetails = z.infer<typeof debtDetailsSchema>;
export const debtSchema = z.object({
  id: z.string().min(1),
  name: z.string().trim().min(1).max(200),
  balancePence: moneySchema,
  scheduledPence: moneySchema,
  status: z.enum(["active", "settled", "disputed", "excluded", "archived"]),
  details: debtDetailsSchema,
});
export type ForecastDebt = z.infer<typeof debtSchema>;
export const eventSchema = z.object({
  id: z.string(),
  name: z.string().trim().min(1).max(200),
  description: z.string().max(2000).default(""),
  month: monthSchema,
  amountPence: z.number().int().min(-2_000_000_000).max(2_000_000_000),
  recurring: z.boolean(),
  enabled: z.boolean(),
  classification: z.enum(["confirmed", "hypothetical"]),
  allocationPercent: z.number().min(0).max(100).default(100),
});
export const planSchema = z.object({
  startMonth: monthSchema,
  strategy: strategySchema.default("snowball"),
  extraPence: moneySchema.default(0),
  mode: z.enum(["fixed", "percent", "all", "split"]).default("fixed"),
  surplusPercent: z.number().min(0).max(100).default(100),
  reservePence: moneySchema.default(0),
  savingsOpeningPence: moneySchema.optional(),
  savingsAnnualRate: z.number().min(0).max(100).default(0),
  // Preserve this commitment when accounts settle; it is not recomputed downwards.
  committedScheduledPence: moneySchema.default(0),
  horizon: z.number().int().min(1).max(600).default(360),
  events: z.array(eventSchema).max(100).default([]),
  scenario: z.boolean().default(false),
  protectedPence: moneySchema.default(200000),
  emergencyTargetPence: moneySchema.default(1200000),
  essentialCategories: z.array(z.string()).default([]),
  emergencyMonths: z.number().int().min(0).max(12).default(0),
  redirected: z.boolean().default(false),
  steps: z
    .record(
      z.string(),
      z.object({
        status: z.enum(["not-started", "in-progress", "completed", "paused"]),
        note: z.string().max(2000),
        completedOn: dateSchema.optional(),
      }),
    )
    .default({}),
  customOrder: z.array(z.string()).default([]),
  snowballOrder: z.array(z.string()).default([]),
});
export type RepaymentPlan = z.infer<typeof planSchema>;
export function nextMonth(month: string, offset = 1) {
  const [year, m] = month.split("-").map(Number);
  return new Date(Date.UTC(year, m - 1 + offset, 1)).toISOString().slice(0, 7);
}
export const gbp = (pence: number) =>
  new Intl.NumberFormat("en-GB", { style: "currency", currency: "GBP" }).format(
    pence / 100,
  );
export const monthLabel = (month: string | null) =>
  month
    ? new Date(`${month}-01T00:00:00Z`).toLocaleDateString("en-GB", {
        month: "short",
        year: "numeric",
        timeZone: "UTC",
      })
    : "Not reached";
export function isRepaymentCategory(d: ForecastDebt) {
  return (
    d.details.category === "consumer" || d.details.category === "family-loan"
  );
}
export function eligibleDebt(d: ForecastDebt) {
  return (
    d.status === "active" &&
    d.details.eligible &&
    isRepaymentCategory(d) &&
    d.balancePence > 0
  );
}
