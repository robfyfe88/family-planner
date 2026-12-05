import {
  debtDetailsSchema,
  eligibleDebt,
  nextMonth,
  planSchema,
  type ForecastDebt,
  type RepaymentPlan,
  type Strategy,
} from "./debt-domain";
import { forecastDebts, orderForecastDebts } from "./debt-forecast";

export type DebtPlanItem = {
  id: string;
  name: string;
  balance: number;
  apr: number;
  minimum: number;
  promotionalEndDate: string;
  forecastDebt?: ForecastDebt;
};
export type DebtStrategy = Strategy;
export function asForecastDebt(d: DebtPlanItem): ForecastDebt {
  return d.forecastDebt
    ? {
        ...d.forecastDebt,
        balancePence: Math.round(d.balance * 100),
        scheduledPence: Math.round(d.minimum * 100),
      }
    : {
        id: d.id,
        name: d.name,
        balancePence: Math.round(d.balance * 100),
        scheduledPence: Math.round(d.minimum * 100),
        status: "active",
        details: debtDetailsSchema.parse({
          originalPence: Math.round(d.balance * 100),
          balanceAsOf: new Date().toISOString().slice(0, 10),
          rateType: d.apr > 0 ? "apr" : "unknown",
          annualRate: d.apr,
          promotionalEnd: d.promotionalEndDate || undefined,
        }),
      };
}
export function canReceiveOverpayment(debt: DebtPlanItem) {
  const d = asForecastDebt(debt);
  return eligibleDebt(d) && d.details.allowOverpayment;
}
export function legacyForecast(
  debts: DebtPlanItem[],
  strategy: Strategy,
  extra: number,
  plan?: RepaymentPlan,
) {
  return forecastDebts(
    debts.map(asForecastDebt),
    planSchema.parse({
      ...plan,
      startMonth:
        plan?.startMonth ?? nextMonth(new Date().toISOString().slice(0, 7)),
      strategy,
      extraPence: Math.round(Math.max(0, extra) * 100),
      mode: "fixed",
    }),
  );
}
export function orderDebts<T extends DebtPlanItem>(
  debts: T[],
  strategy: Strategy,
  plan?: RepaymentPlan,
) {
  const ids = orderForecastDebts(
    debts.map(asForecastDebt).filter(eligibleDebt),
    planSchema.parse({
      ...plan,
      startMonth: nextMonth(new Date().toISOString().slice(0, 7)),
      strategy,
    }),
  ).map((d) => d.id);
  return [...debts].sort((a, b) => {
    const ai = ids.indexOf(a.id),
      bi = ids.indexOf(b.id);
    return (ai < 0 ? Infinity : ai) - (bi < 0 ? Infinity : bi);
  });
}
export function overpaymentCapacity(debts: DebtPlanItem[]) {
  return debts
    .filter(canReceiveOverpayment)
    .reduce((sum, d) => sum + Math.max(0, d.balance - d.minimum), 0);
}
export function allocateDebtOverpayment(
  debts: DebtPlanItem[],
  strategy: Strategy,
  extra: number,
  plan?: RepaymentPlan,
) {
  let remaining = Math.round(Math.max(0, extra) * 100);
  const allocations: Array<{ id: string; name: string; amount: number }> = [];
  if (strategy !== "minimum")
    for (const d of orderDebts(
      debts.filter(canReceiveOverpayment),
      strategy,
      plan,
    )) {
      const cap =
        d.forecastDebt?.details.monthlyOverpaymentCapPence ?? remaining;
      const amount = Math.min(
        remaining,
        cap,
        Math.max(0, Math.round((d.balance - d.minimum) * 100)),
      );
      if (amount > 0)
        allocations.push({ id: d.id, name: d.name, amount: amount / 100 });
      remaining -= amount;
    }
  return { allocations, unallocated: remaining / 100 };
}
