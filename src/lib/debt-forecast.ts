import { allocateSurplus } from "./debt-surplus";
import {
  debtSchema,
  eligibleDebt,
  nextMonth,
  planSchema,
  type ForecastDebt,
  type RepaymentPlan,
} from "./debt-domain";

export type Allocation = {
  id: string;
  opening: number;
  interest: number;
  fees: number;
  scheduled: number;
  extra: number;
  payment: number;
  principal: number;
  closing: number;
};
export type ForecastMonth = {
  month: string;
  opening: number;
  budget: number;
  interest: number;
  fees: number;
  payment: number;
  principal: number;
  closing: number;
  unused: number;
  allocations: Allocation[];
  cleared: string[];
  paymentOrder: string[];
};
export function monthlyRate(d: ForecastDebt, month: string) {
  const s = d.details;
  const annual =
    s.promotionalRate !== undefined &&
    s.promotionalEnd &&
    month <= s.promotionalEnd.slice(0, 7)
      ? s.promotionalRate
      : s.rateType === "free"
        ? 0
        : s.rateType === "unknown"
          ? s.provisionalRate
          : s.annualRate;
  return s.rateType === "effective" || s.rateType === "apr"
    ? Math.pow(1 + annual / 100, 1 / 12) - 1
    : annual / 100 / 12;
}
export function orderForecastDebts(debts: ForecastDebt[], plan: RepaymentPlan) {
  return [...debts].sort((a, b) => {
    if (plan.strategy === "custom") {
      const rank = (d: ForecastDebt) =>
        plan.customOrder.includes(d.id)
          ? plan.customOrder.indexOf(d.id)
          : plan.customOrder.length + d.details.priority;
      return rank(a) - rank(b) || a.id.localeCompare(b.id);
    }
    if (plan.strategy === "avalanche")
      return (
        monthlyRate(b, plan.startMonth) - monthlyRate(a, plan.startMonth) ||
        a.balancePence - b.balancePence ||
        a.id.localeCompare(b.id)
      );
    if (plan.strategy === "snowball" && plan.snowballOrder.length) {
      const rank = (id: string) => {
        const index = plan.snowballOrder.indexOf(id);
        return index < 0 ? plan.snowballOrder.length : index;
      };
      const difference = rank(a.id) - rank(b.id);
      if (difference) return difference;
    }
    return a.balancePence - b.balancePence || a.id.localeCompare(b.id);
  });
}

export function forecastDebts(
  input: ForecastDebt[],
  inputPlan: RepaymentPlan,
  availableSurplusPence?: number,
) {
  if (new Set(input.map((d) => d.id)).size !== input.length)
    throw new Error("Debt IDs must be unique");
  const debts = input.map((d) => debtSchema.parse(d)).filter(eligibleDebt);
  const plan = planSchema.parse(inputPlan);
  const warnings = new Set<string>();
  const assumptions = [
    "Interest is estimated monthly on opening balances, rounded to the nearest penny per account. Payments follow interest. Promotional rates apply through the expiry month.",
    "Settlement quotes are used only for actual settlements; projections use balances plus estimated interest and fees.",
    "Future months repeat the starting month’s income, commitments and surplus. Update the plan when these change. Savings are planned contributions, not recorded transfers.",
    "Minimum-only does not roll released payments forward. Other strategies retain the starting repayment budget.",
  ];
  for (const d of debts) {
    if (d.details.rateType === "unknown")
      warnings.add(
        `${d.name}: unknown interest; provisional ${d.details.provisionalRate}% nominal rate used.`,
      );
    if (d.details.rateType === "apr")
      warnings.add(
        `${d.name}: APR is an effective-rate approximation, not a contractual rate.`,
      );
    if (d.details.balanceAsOf < nextMonth(plan.startMonth, -3) + "-01")
      warnings.add(
        `${d.name}: balance is over three months old at forecast start.`,
      );
    if (d.details.balanceAsOf.slice(0, 7) > plan.startMonth)
      warnings.add(
        `${d.name}: balance date is after forecast start; update the start date.`,
      );
  }
  const scheduled = debts.reduce(
    (s, d) => s + Math.max(d.scheduledPence, d.details.requiredPence),
    0,
  );
  const surplus = Math.max(0, (availableSurplusPence ?? 0) - plan.reservePence);
  const split = allocateSurplus(plan, availableSurplusPence ?? 0, scheduled);
  const extra = split.debt;
  if (plan.mode !== "fixed" && availableSurplusPence === undefined)
    warnings.add("Surplus unavailable; no surplus-based overpayment assumed.");
  const monthlyBudget =
    plan.strategy === "minimum"
      ? scheduled
      : Math.max(scheduled, plan.committedScheduledPence) + extra;
  if (
    availableSurplusPence !== undefined &&
    monthlyBudget - scheduled > surplus
  )
    warnings.add(
      "Repayment target exceeds available surplus. Protected emergency savings are not used.",
    );
  const ordered = orderForecastDebts(debts, plan);
  const balances = new Map(debts.map((d) => [d.id, d.balancePence]));
  const startingDebt = debts.reduce((s, d) => s + d.balancePence, 0);
  const months: ForecastMonth[] = [];
  const settlementDates: Record<string, string> = {};
  let blocked = false;
  for (
    let cycle = 0;
    cycle < plan.horizon && [...balances.values()].some((v) => v > 0);
    cycle++
  ) {
    const month = nextMonth(plan.startMonth, cycle);
    const allocations: Allocation[] = debts
      .filter((d) => balances.get(d.id)! > 0)
      .map((d) => {
        const opening = balances.get(d.id)!;
        const interest = Math.round(opening * monthlyRate(d, month));
        return {
          id: d.id,
          opening,
          interest,
          fees: 0,
          scheduled: 0,
          extra: 0,
          payment: 0,
          principal: 0,
          closing: opening + interest,
        };
      });
    if (allocations.some((a) => !Number.isSafeInteger(a.closing))) {
      warnings.add(
        `${month}: balances exceed safe calculation limits; forecast stopped.`,
      );
      blocked = true;
      break;
    }
    const due = (d: ForecastDebt) => {
      const change = [...d.details.minimumChanges]
        .filter((c) => c.month <= month)
        .sort((a, b) => b.month.localeCompare(a.month))[0];
      return Math.max(
        change?.amountPence ?? d.scheduledPence,
        d.details.requiredPence,
      );
    };
    const required = allocations.reduce(
      (s, a) => s + Math.min(a.closing, due(debts.find((d) => d.id === a.id)!)),
      0,
    );
    const impact = plan.events
      .filter(
        (e) =>
          e.enabled &&
          (e.classification === "confirmed" || plan.scenario) &&
          (e.recurring ? e.month <= month : e.month === month),
      )
      .reduce(
        (s, e) => s + Math.round((e.amountPence * e.allocationPercent) / 100),
        0,
      );
    const budget = Math.max(
      0,
      (plan.strategy === "minimum" ? required : monthlyBudget) +
        (plan.strategy === "minimum" ? 0 : impact),
    );
    if (budget < required) {
      warnings.add(
        `${month}: budget cannot cover scheduled payments (${required} pence required). Forecast stopped; payments were not reduced.`,
      );
      blocked = true;
      break;
    }
    let remaining = budget;
    for (const a of allocations) {
      a.scheduled = Math.min(a.closing, due(debts.find((d) => d.id === a.id)!));
      a.closing -= a.scheduled;
      remaining -= a.scheduled;
    }
    const priority =
      plan.strategy === "avalanche"
        ? [...ordered].sort(
            (a, b) =>
              monthlyRate(b, month) - monthlyRate(a, month) ||
              ordered.indexOf(a) - ordered.indexOf(b),
          )
        : ordered;
    for (const d of priority) {
      const a = allocations.find((a) => a.id === d.id);
      if (!a) continue;
      const cap =
        d.details.allowOverpayment && plan.strategy !== "minimum"
          ? (d.details.monthlyOverpaymentCapPence ?? remaining)
          : 0;
      let payment = Math.min(a.closing, remaining, cap);
      const fee = d.details.settlementFeePence;
      // Fee is charged once on clearance, including clearance by scheduled payment.
      if (a.closing === 0 || (payment === a.closing && payment > 0)) {
        if (remaining >= payment + fee && cap >= payment) {
          a.fees = fee;
          remaining -= fee;
        } else if (a.closing > 0)
          payment = Math.max(0, Math.min(payment - 1, remaining - fee));
        else {
          warnings.add(
            `${month}: settlement fee cannot be covered. Forecast stopped.`,
          );
          blocked = true;
          break;
        }
      }
      a.extra = payment;
      a.closing -= payment;
      remaining -= payment;
    }
    if (blocked) break;
    const cleared: string[] = [];
    for (const a of allocations) {
      a.payment = a.scheduled + a.extra + a.fees;
      a.principal = a.payment - a.interest - a.fees;
      if (a.interest + a.fees > a.payment)
        warnings.add(
          `${debts.find((d) => d.id === a.id)!.name}: interest or fees exceed repayments in at least one month.`,
        );
      balances.set(a.id, a.closing);
      if (a.closing === 0) {
        settlementDates[a.id] = month;
        cleared.push(a.id);
      }
    }
    const sum = (key: keyof Omit<Allocation, "id">) =>
      allocations.reduce((s, a) => s + a[key], 0);
    months.push({
      month,
      opening: sum("opening"),
      budget,
      interest: sum("interest"),
      fees: sum("fees"),
      payment: sum("payment"),
      principal: sum("principal"),
      closing: sum("closing"),
      unused: remaining,
      allocations,
      cleared,
      paymentOrder: priority.map((d) => d.id),
    });
  }
  const complete = !blocked && [...balances.values()].every((v) => v === 0);
  if (!complete && !blocked)
    warnings.add("Debt freedom not reached within the forecast horizon.");
  return {
    startingDebt,
    monthlyBudget,
    extra,
    savings: split.savings,
    scheduled,
    order: ordered.map((d) => d.id),
    months,
    settlementDates,
    complete,
    debtFreeDate: complete ? (months.at(-1)?.month ?? plan.startMonth) : null,
    cycles: complete ? months.length : null,
    totalInterest: months.reduce((s, m) => s + m.interest, 0),
    totalFees: months.reduce((s, m) => s + m.fees, 0),
    totalRepayments: months.reduce((s, m) => s + m.payment, 0),
    releasedCashFlow:
      plan.strategy === "minimum"
        ? scheduled
        : Math.max(
            0,
            monthlyBudget +
              plan.events
                .filter(
                  (e) =>
                    e.enabled &&
                    e.recurring &&
                    (e.classification === "confirmed" || plan.scenario) &&
                    e.month <= (months.at(-1)?.month ?? plan.startMonth),
                )
                .reduce(
                  (s, e) =>
                    s + Math.round((e.amountPence * e.allocationPercent) / 100),
                  0,
                ),
          ),
    warnings: [...warnings],
    assumptions,
  };
}
export type DebtForecast = ReturnType<typeof forecastDebts>;
