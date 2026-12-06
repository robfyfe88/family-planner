import { test } from "node:test";
import assert from "node:assert/strict";
import { forecastSavings } from "./savings-forecast";
import { debtSchema, eligibleDebt, planSchema, nextMonth } from "./debt-domain";
import { forecastDebts } from "./debt-forecast";
import { actualProgress } from "./debt-progress";

const months = (count: number, contribution: number) =>
  Array.from({ length: count }, (_, i) => ({
    month: nextMonth("2027-01", i),
    contribution,
  }));
test("2.5% AER compounds to its annual return with penny rounding", () => {
  const f = forecastSavings(1000000, 2.5, months(12, 0));
  assert.ok(Math.abs(f.closing - 1025000) <= 6);
  assert.equal(f.contributions, 0);
  assert.equal(f.closing, f.openingPence + f.interest);
});
test("end of month deposits earn interest from the next month", () => {
  const f = forecastSavings(0, 2.5, months(2, 40000));
  assert.equal(f.months[0].interest, 0);
  assert.equal(
    f.months[1].interest,
    Math.round(40000 * (Math.pow(1.025, 1 / 12) - 1)),
  );
  for (const m of f.months)
    assert.equal(m.closing, m.opening + m.interest + m.contribution);
  assert.equal(f.closing, f.contributions + f.interest);
  assert.equal(forecastSavings(200000, 0, months(12, 40000)).closing, 680000);
});
test("empty schedules, invalid rates and invalid deposits are handled", () => {
  assert.equal(forecastSavings(200000, 2.5, []).closing, 200000);
  assert.throws(() => forecastSavings(0, -1, []));
  assert.throws(() => forecastSavings(0, NaN, []));
  assert.throws(() => forecastSavings(0, 2.5, months(1, -1)));
});
const family = debtSchema.parse({
  id: "family",
  name: "Family loan",
  status: "active",
  balancePence: 100000,
  scheduledPence: 10000,
  details: {
    category: "family-loan",
    rateType: "free",
    balanceAsOf: "2026-12-01",
  },
});
test("family loans participate in debt freedom and savings end on the clearance month", () => {
  const plan = planSchema.parse({
    startMonth: "2027-01",
    mode: "split",
    surplusPercent: 60,
    savingsAnnualRate: 2.5,
  });
  const f = forecastDebts([family], plan, 100000);
  assert.equal(f.extra, 60000);
  assert.equal(f.savings, 40000);
  assert.equal(f.cycles, 2);
  assert.equal(f.debtFreeDate, "2027-02");
  assert.equal(eligibleDebt(family), true);
  assert.equal(actualProgress([family], 100000).remaining, 100000);
  assert.equal(
    actualProgress([{ ...family, status: "settled", balancePence: 0 }], 100000)
      .remaining,
    0,
  );
  const s = forecastSavings(
    200000,
    plan.savingsAnnualRate,
    f.months.map((m) => ({ month: m.month, contribution: f.savings })),
  );
  assert.equal(s.months.at(-1)?.month, f.debtFreeDate);
  assert.equal(s.contributions, 80000);
  assert.ok(s.closing > 280000);
  assert.equal(
    forecastDebts([{ ...family, status: "excluded" }], plan, 100000)
      .startingDebt,
    0,
  );
});
test("legacy plans default to zero savings interest and family type survives schema round trip", () => {
  assert.equal(
    planSchema.parse({ startMonth: "2027-01" }).savingsAnnualRate,
    0,
  );
  assert.equal(
    debtSchema.parse(JSON.parse(JSON.stringify(family))).details.category,
    "family-loan",
  );
});
test("extreme long forecasts stop safely without claiming completion", () => {
  const f = forecastSavings(2000000000, 100, months(600, 2000000000));
  assert.equal(f.complete, false);
  assert.ok(Number.isSafeInteger(f.closing));
});
