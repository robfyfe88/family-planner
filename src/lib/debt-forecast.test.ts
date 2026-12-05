import { test } from "node:test";
import assert from "node:assert/strict";
import {
  debtDetailsSchema,
  planSchema,
  nextMonth,
  type ForecastDebt,
} from "./debt-domain";
import { forecastDebts, monthlyRate } from "./debt-forecast";
import {
  actualProgress,
  babySteps,
  reconcileBalance,
  reconciledDebtState,
  repaymentCapacity,
} from "./debt-progress";
// Anonymous regression fixtures; no lender/member/account identifiers.
function debt(
  id: string,
  balance: number,
  payment: number,
  rate = 0,
  type: "nominal" | "effective" | "unknown" | "free" = "free",
): ForecastDebt {
  return {
    id,
    name: `Account ${id}`,
    balancePence: Math.round(balance * 100),
    scheduledPence: Math.round(payment * 100),
    status: "active",
    details: debtDetailsSchema.parse({
      balanceAsOf: "2026-12-01",
      originalPence: Math.round(balance * 100),
      annualRate: rate,
      rateType: type,
    }),
  };
}
const fixture = () => [
  debt("a", 647, 150, 0, "unknown"),
  debt("b", 850, 286, 0, "unknown"),
  debt("c", 1248, 30),
  debt("d", 6679, 150, 12.192, "nominal"),
  debt("e", 13107, 573, 15.8, "effective"),
];
const plan = (extra = 750) =>
  planSchema.parse({ startMonth: "2027-01", extraPence: extra * 100 });
test("January 2027 baseline reconciles every penny and fixed snowball order", () => {
  const f = forecastDebts(fixture(), plan());
  assert.equal(f.startingDebt, 2253100);
  assert.equal(f.monthlyBudget, 193900);
  assert.equal(f.cycles, 13);
  assert.deepEqual(f.settlementDates, {
    a: "2027-01",
    b: "2027-02",
    c: "2027-03",
    d: "2027-08",
    e: "2028-01",
  });
  assert.ok(
    Math.abs(f.totalInterest - 178671) < 5,
    `Interest ${f.totalInterest}`,
  );
  assert.ok(Math.abs(f.totalRepayments - 2431771) < 5);
  assert.ok(Math.abs(f.months.at(-1)!.payment - 104971) < 5);
  assert.ok(Math.abs(f.months.at(-1)!.unused - 88929) < 5);
  const expected = [
    20821, 19105, 17383, 15646, 13891, 12117, 10323, 8511, 6676, 4820, 2940,
    1037, 0,
  ];
  f.months.forEach((m, i) =>
    assert.ok(
      Math.abs(m.closing / 100 - expected[i]) < 1,
      `${m.month}: ${m.closing / 100}`,
    ),
  );
});
for (const [extra, cycles] of [
  [0, 22],
  [500, 15],
  [600, 14],
  [750, 13],
  [900, 12],
  [1000, 12],
])
  test(`Regression £${extra} extra = ${cycles} cycles`, () =>
    assert.equal(forecastDebts(fixture(), plan(extra)).cycles, cycles));
test("Snowball, avalanche, custom and minimum-only ordering", () => {
  const debts = [
    debt("large", 1000, 50, 30, "nominal"),
    debt("small", 200, 50),
  ];
  assert.deepEqual(forecastDebts(debts, plan()).order, ["small", "large"]);
  assert.deepEqual(
    forecastDebts(debts, { ...plan(), strategy: "avalanche" }).order,
    ["large", "small"],
  );
  assert.deepEqual(
    forecastDebts(debts, {
      ...plan(),
      strategy: "custom",
      customOrder: ["large", "small"],
    }).order,
    ["large", "small"],
  );
  const minimum = forecastDebts(debts, { ...plan(), strategy: "minimum" });
  assert.ok(
    minimum.months.every((m) => m.allocations.every((a) => a.extra === 0)),
  );
  assert.equal(minimum.months[4].budget, 5000);
});
test("Monthly rate semantics and penny rounding", () => {
  assert.equal(monthlyRate(debt("x", 1, 1, 12, "nominal"), "2027-01"), 0.01);
  assert.ok(
    Math.abs(
      monthlyRate(debt("x", 1, 1, 12, "effective"), "2027-01") -
        (1.12 ** (1 / 12) - 1),
    ) < 1e-12,
  );
  const f = forecastDebts([debt("x", 10.5, 1, 12, "nominal")], plan(0));
  assert.equal(f.months[0].interest, 11);
});
test("Partial payments, same-month rollover, released payments retained", () => {
  const f = forecastDebts([debt("a", 10, 20), debt("b", 200, 20)], plan(10));
  assert.equal(f.months[0].budget, 5000);
  assert.equal(f.months[0].allocations[0].payment, 1000);
  assert.equal(f.months[0].allocations[1].payment, 4000);
  assert.equal(f.months[1].budget, 5000);
  assert.equal(f.totalRepayments, 21000);
  assert.equal(f.months.at(-1)!.unused, 4000);
});
test("Unknown interest is provisional and excluded categories never participate", () => {
  const d = debt("x", 100, 10, 0, "unknown");
  const f = forecastDebts([d], plan());
  assert.match(f.warnings.join(" "), /unknown interest.*provisional/);
  const debts = ["mortgage", "transactional", "salary-sacrifice"].map(
    (category, i) => ({
      ...debt(String(i), 100, 10),
      details: {
        ...d.details,
        category: category as ForecastDebt["details"]["category"],
      },
    }),
  );
  debts.push(
    { ...d, id: "disputed", status: "disputed" },
    { ...d, id: "excluded", status: "excluded" },
  );
  assert.equal(forecastDebts(debts, plan()).startingDebt, 0);
});
test("Lump sum, hypothetical future income and negative events", () => {
  const debts = [debt("a", 1000, 100)];
  const p = plan(0);
  const event = {
    id: "1",
    name: "Net pay change",
    description: "",
    month: "2027-02",
    amountPence: 10000,
    recurring: true,
    enabled: true,
    classification: "hypothetical" as const,
    allocationPercent: 50,
  };
  assert.equal(forecastDebts(debts, { ...p, events: [event] }).cycles, 10);
  assert.equal(
    forecastDebts(debts, { ...p, events: [event], scenario: true }).months[1]
      .budget,
    15000,
  );
  assert.equal(
    forecastDebts(debts, {
      ...p,
      events: [
        {
          ...event,
          recurring: false,
          classification: "confirmed",
          amountPence: 180000,
          allocationPercent: 100,
        },
      ],
    }).cycles,
    2,
  );
  const blocked = forecastDebts(debts, {
    ...p,
    events: [{ ...event, classification: "confirmed", amountPence: -10000 }],
  });
  assert.equal(blocked.complete, false);
  assert.equal(blocked.months.length, 1);
  assert.match(blocked.warnings.join(" "), /cannot cover scheduled/);
});
test("Minimum changes, promotion expiry, restrictions and horizon", () => {
  const d = debt("a", 1000, 10, 24, "nominal");
  d.details.promotionalRate = 0;
  d.details.promotionalEnd = "2027-01-15";
  d.details.allowOverpayment = false;
  const f = forecastDebts([d], { ...plan(), horizon: 2 });
  assert.equal(f.months[0].interest, 0);
  assert.equal(f.months[1].interest, 1980);
  assert.equal(f.complete, false);
  assert.ok(f.months[0].unused > 0);
  assert.match(f.warnings.join(" "), /interest or fees exceed/);
  d.details.minimumChanges = [{ month: "2027-02", amountPence: 100000 }];
  assert.match(
    forecastDebts([d], plan(0)).warnings.join(" "),
    /cannot cover scheduled/,
  );
});
test("Budget surplus, rolling buffer and emergency protection", () => {
  const b = repaymentCapacity({
    income: 500000,
    expenses: 400000,
    scheduled: 100000,
    debtAlreadyInExpenses: 100000,
    bufferTarget: 15000,
    bufferBalance: 7500,
    bufferAlreadyInExpenses: 15000,
    commitments: 10000,
    reserve: 5000,
  });
  assert.equal(b.topUp, 7500);
  assert.equal(b.surplus, 97500);
  assert.equal(b.available, 92500);
  const p = { ...plan(), protectedPence: 200000 };
  const copy = structuredClone(p);
  const f = forecastDebts([debt("a", 1000, 100)], p, 1000);
  assert.match(f.warnings.join(" "), /exceeds available surplus/);
  assert.deepEqual(p, copy);
  assert.equal(
    forecastDebts(
      [debt("a", 1000, 100)],
      { ...p, mode: "percent", surplusPercent: 50, reservePence: 1000 },
      11000,
    ).extra,
    5000,
  );
});
test("Lender reconciliation supersedes included transactions; corrections replay", () => {
  const entry = (
    id: string,
    kind: string,
    date: string,
    amountPence: number,
  ) => ({
    id,
    kind,
    date,
    amountPence,
    interestPence: 0,
    feesPence: 0,
    createdAt: date,
  });
  const entries = [
    entry("1", "balance", "2027-01-01", 10000),
    entry("2", "scheduled", "2027-01-05", 2000),
    entry("3", "balance", "2027-01-31", 7500),
    entry("4", "additional", "2027-02-01", 1000),
  ];
  assert.equal(reconcileBalance(entries).balancePence, 6500);
  assert.equal(
    reconcileBalance(
      entries.map((e) => (e.id === "4" ? { ...e, voidedAt: true } : e)),
    ).balancePence,
    7500,
  );
  assert.equal(
    reconcileBalance([...entries, entry("5", "settlement", "2027-02-03", 6000)])
      .balancePence,
    0,
  );
  assert.throws(
    () =>
      reconcileBalance([
        ...entries,
        entry("5", "scheduled", "2027-02-03", 10000),
      ]),
    /exceeds/,
  );
});
test("Actual progress and Baby Steps never use forecast clearance", () => {
  const d = debt("a", 100, 100);
  assert.equal(actualProgress([d], 10000).milestones.at(-1)![1], false);
  assert.equal(
    babySteps(plan(), 200000, [d], 100000).steps[0].status,
    "completed",
  );
  assert.equal(
    babySteps(plan(), 200000, [d], 100000).steps[1].status,
    "in-progress",
  );
  assert.equal(
    babySteps(
      plan(),
      200000,
      [{ ...d, balancePence: 0, status: "settled" }],
      100000,
    ).steps[1].status,
    "completed",
  );
  assert.equal(nextMonth("2027-12"), "2028-01");
  assert.equal(nextMonth("2028-01", -1), "2027-12");
});
test("Financial invariants across strategies, fees and caps", () => {
  for (const strategy of [
    "snowball",
    "avalanche",
    "minimum",
    "custom",
  ] as const)
    for (let seed = 1; seed <= 20; seed++) {
      const debts = [
        debt("a", seed * 113, 33, 12.34, "nominal"),
        debt("b", seed * 217, 59, 21, "effective"),
      ];
      debts[0].details.settlementFeePence = 150;
      debts[1].details.monthlyOverpaymentCapPence = 30000;
      const before = structuredClone(debts);
      const f = forecastDebts(debts, { ...plan(100), strategy });
      assert.deepEqual(debts, before);
      for (const m of f.months) {
        assert.ok(m.payment <= m.budget);
        assert.equal(m.opening + m.interest + m.fees - m.payment, m.closing);
        assert.equal(m.budget - m.payment, m.unused);
        for (const a of m.allocations) {
          assert.ok(a.closing >= 0);
          assert.ok(a.payment <= a.opening + a.interest + a.fees);
          assert.equal(a.opening - a.principal, a.closing);
        }
      }
    }
});

test("Saved snowball order survives balance updates; safe limits stop runaway debt", () => {
  const debts = [debt("a", 500, 20), debt("b", 100, 20)];
  assert.deepEqual(
    forecastDebts(debts, { ...plan(), snowballOrder: ["a", "b"] }).order,
    ["a", "b"],
  );
  const d = debt("x", 20000000, 0, 1000, "nominal");
  const f = forecastDebts([d], { ...plan(0), horizon: 600 });
  assert.equal(f.complete, false);
  assert.match(f.warnings.join(" "), /safe calculation limits/);
});

test("Surplus allocation does not count released scheduled payments twice", () => {
  const p = { ...plan(), mode: "all" as const, committedScheduledPence: 20000 };
  const initial = forecastDebts(
    [debt("a", 100, 100), debt("b", 1000, 100)],
    p,
    75000,
  );
  const after = forecastDebts([debt("b", 900, 100)], p, 85000);
  assert.equal(initial.monthlyBudget, 95000);
  assert.equal(after.monthlyBudget, 95000);
  const minimum = forecastDebts(
    [debt("b", 900, 100)],
    { ...p, strategy: "minimum" },
    85000,
  );
  assert.equal(minimum.monthlyBudget, 10000);
  assert.equal(minimum.extra, 0);
});

test("Duplicate debt identifiers are rejected before projection", () => {
  const d = debt("same", 100, 10);
  assert.throws(() => forecastDebts([d, d], plan()), /IDs must be unique/);
});

test("Settling and correcting disputed debt preserves exclusion from snowball achievements", () => {
  const d = { ...debt("dispute", 100, 10), status: "disputed" as const };
  const settled = reconciledDebtState(d, 0);
  assert.equal(settled.status, "settled");
  assert.equal(settled.details.eligible, false);
  assert.equal(
    actualProgress([{ ...d, ...settled, balancePence: 0 }], 10000)
      .milestones[0][1],
    false,
  );
  const corrected = reconciledDebtState(
    { ...d, ...settled, balancePence: 0 },
    10000,
  );
  assert.equal(corrected.status, "disputed");
  assert.equal(corrected.details.eligible, false);
});
