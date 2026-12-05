import type { RepaymentPlan } from "./debt-domain";
import type { DebtForecast, ForecastMonth } from "./debt-forecast";

/** All values are pence. Released commitments are reserved before splitting new surplus. */
export function allocateSurplus(
  plan: RepaymentPlan,
  surplus: number,
  scheduled: number,
) {
  const available = Math.max(0, surplus - plan.reservePence);
  const recycled =
    plan.strategy === "minimum"
      ? 0
      : Math.max(0, plan.committedScheduledPence - scheduled);
  const distributable = Math.max(0, available - recycled);
  const debt =
    plan.strategy === "minimum"
      ? 0
      : plan.mode === "fixed"
        ? plan.extraPence
        : Math.round(
            distributable *
              (plan.mode === "all" ? 1 : plan.surplusPercent / 100),
          );
  const savings =
    plan.mode === "split"
      ? distributable - (plan.strategy === "minimum" ? 0 : debt)
      : 0;
  return {
    available,
    recycled,
    distributable,
    debt,
    savings,
    unallocated: Math.max(0, surplus - recycled - debt - savings),
    shortfall: Math.max(0, recycled + debt + savings - available),
  };
}

/** Attribute payments in repayment order; fees belong to the same funding source. */
export function paymentSources(forecast: DebtForecast, month: ForecastMonth) {
  const scheduled = month.allocations.reduce((s, a) => s + a.scheduled, 0);
  let regular = Math.max(
    0,
    Math.min(month.budget, forecast.monthlyBudget - forecast.extra) - scheduled,
  );
  let surplus = Math.min(
    forecast.extra,
    Math.max(0, month.budget - scheduled - regular),
  );
  const rows = month.allocations.map((a) => ({
    ...a,
    recycled: 0,
    surplus: 0,
    event: 0,
  }));
  // The engine records transfers in this order (including monthly avalanche changes).
  for (const id of month.paymentOrder) {
    const a = rows.find((a) => a.id === id);
    if (!a) continue;
    let remaining = a.extra + a.fees;
    a.recycled = Math.min(remaining, regular);
    regular -= a.recycled;
    remaining -= a.recycled;
    a.surplus = Math.min(remaining, surplus);
    surplus -= a.surplus;
    a.event = remaining - a.surplus;
  }
  return rows;
}
