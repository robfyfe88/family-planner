import {
  eligibleDebt,
  type ForecastDebt,
  type RepaymentPlan,
} from "./debt-domain";

export type LedgerEntry = {
  id: string;
  kind: string;
  date: string;
  amountPence: number;
  interestPence: number;
  feesPence: number;
  voidedAt?: unknown;
  createdAt: string;
};
// A balance statement includes all entries dated on or before that statement.
export function reconcileBalance(entries: LedgerEntry[]) {
  const active = entries
    .filter((e) => !e.voidedAt)
    .sort(
      (a, b) =>
        a.date.localeCompare(b.date) ||
        a.createdAt.localeCompare(b.createdAt) ||
        a.id.localeCompare(b.id),
    );
  const anchor = active.filter((e) => e.kind === "balance").at(-1);
  let balance = anchor?.amountPence ?? 0;
  const from = anchor?.date ?? "";
  let settledOn: string | null = null;
  for (const e of active.filter((e) => e.kind !== "balance" && e.date > from)) {
    if (e.kind === "settlement") {
      balance = 0;
      settledOn = e.date;
    } else {
      balance += e.interestPence + e.feesPence - e.amountPence;
      if (balance < 0)
        throw new Error(
          "Payment exceeds recorded balance. Reconcile interest or record a settlement quote.",
        );
    }
  }
  if (balance > 0) settledOn = null;
  return {
    balancePence: balance,
    settledOn,
    asOf: active.at(-1)?.date ?? from,
    anchorDate: from,
  };
}
export function repaymentCapacity(input: {
  income: number;
  expenses: number;
  scheduled: number;
  debtAlreadyInExpenses: number;
  bufferTarget: number;
  bufferBalance: number;
  bufferAlreadyInExpenses: number;
  commitments: number;
  reserve: number;
}) {
  const topUp = Math.max(0, input.bufferTarget - input.bufferBalance);
  const expenses =
    input.expenses -
    input.debtAlreadyInExpenses -
    input.bufferAlreadyInExpenses +
    topUp;
  const surplus = input.income - expenses - input.scheduled - input.commitments;
  return {
    topUp,
    expenses,
    surplus,
    available: Math.max(0, surplus - input.reserve),
  };
}
export function actualProgress(debts: ForecastDebt[], startingDebt: number) {
  const consumer = debts.filter(
    (d) =>
      d.details.category === "consumer" &&
      d.details.eligible &&
      (d.status === "active" || d.status === "settled"),
  );
  const remaining = consumer
    .filter(eligibleDebt)
    .reduce((s, d) => s + d.balancePence, 0);
  const cleared = Math.max(0, startingDebt - remaining);
  const settled = consumer.filter((d) => d.status === "settled").length;
  const milestones = [
    ["First debt cleared", settled >= 1],
    ["£1,000 eliminated", cleared >= 100000],
    ["£5,000 eliminated", cleared >= 500000],
    ...[25, 50, 75].map((p) => [
      `${p}% cleared`,
      startingDebt > 0 && cleared / startingDebt >= p / 100,
    ]),
    [
      "Half of accounts cleared",
      consumer.length > 0 && settled >= Math.ceil(consumer.length / 2),
    ],
    [
      "Final debt remaining",
      consumer.length > 1 && consumer.filter(eligibleDebt).length === 1,
    ],
    ["Consumer debt-free", consumer.length > 0 && remaining === 0],
  ] as [string, boolean][];
  return {
    remaining,
    cleared,
    percent: startingDebt ? Math.min(100, (cleared / startingDebt) * 100) : 0,
    milestones,
  };
}
export function babySteps(
  plan: RepaymentPlan,
  saved: number,
  debts: ForecastDebt[],
  essentialPence: number,
) {
  const target = plan.emergencyMonths
    ? essentialPence * plan.emergencyMonths
    : plan.emergencyTargetPence;
  const debtComplete =
    debts.some(
      (d) =>
        d.details.category === "consumer" &&
        d.details.eligible &&
        d.status === "settled",
    ) && !debts.some(eligibleDebt);
  const automatic = [
    saved >= plan.protectedPence && plan.protectedPence > 0,
    debtComplete,
    saved >= target && target > 0,
  ];
  return {
    target,
    steps: [
      "Starter emergency fund",
      "Consumer debt freedom",
      "Full emergency fund",
      "Retirement saving",
      "Children’s future",
      "Mortgage freedom",
      "Build wealth and give",
    ].map((name, i) => ({
      id: String(i + 1),
      name,
      status:
        plan.steps[String(i + 1)]?.status === "paused"
          ? "paused"
          : i < 3
            ? automatic[i]
              ? "completed"
              : i === 0 || automatic[i - 1]
                ? "in-progress"
                : "not-started"
            : (plan.steps[String(i + 1)]?.status ?? "not-started"),
    })),
  };
}

export function milestoneHistory(
  debts: ForecastDebt[],
  entries: (LedgerEntry & { debtId: string })[],
  startingDebt: number,
) {
  const relevant = debts.filter(
    (d) =>
      d.details.category === "consumer" &&
      d.details.eligible &&
      (d.status === "active" || d.status === "settled"),
  );
  const dates = [
    ...new Set(entries.filter((e) => !e.voidedAt).map((e) => e.date)),
  ].sort();
  const achieved = new Map<string, string>();
  for (const date of dates) {
    if (
      !relevant.every((d) =>
        entries.some(
          (e) =>
            e.debtId === d.id &&
            e.kind === "balance" &&
            !e.voidedAt &&
            e.date <= date,
        ),
      )
    )
      continue;
    const actual = relevant.map((d) => {
      const state = reconcileBalance(
        entries.filter((e) => e.debtId === d.id && e.date <= date),
      );
      return {
        ...d,
        balancePence: state.balancePence,
        status:
          state.balancePence === 0 ? ("settled" as const) : ("active" as const),
      };
    });
    for (const [name, done] of actualProgress(actual, startingDebt).milestones)
      if (done && !achieved.has(name)) achieved.set(name, date);
  }
  return [...achieved].map(([name, date]) => ({ name, date }));
}

// Clearing a disputed/excluded account must not turn it into a snowball achievement.
export function reconciledDebtState(debt: ForecastDebt, balancePence: number) {
  const wasExcluded = !["active", "settled"].includes(debt.status);
  const previous = debt.details.statusBeforeSettlement ?? debt.status;
  return {
    status:
      balancePence === 0
        ? ("settled" as const)
        : debt.status === "settled"
          ? previous === "settled"
            ? ("active" as const)
            : previous
          : debt.status,
    details: {
      ...debt.details,
      eligible: debt.details.eligible && !wasExcluded,
      statusBeforeSettlement: balancePence === 0 ? previous : undefined,
    },
  };
}
