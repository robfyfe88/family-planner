import { test } from "node:test";
import assert from "node:assert/strict";
import { planSchema, debtSchema } from "./debt-domain";
import { allocateSurplus, paymentSources } from "./debt-surplus";
import { forecastDebts } from "./debt-forecast";
const plan = planSchema.parse({
  startMonth: "2027-01",
  mode: "split",
  surplusPercent: 80,
  reservePence: 1000,
  committedScheduledPence: 2000,
});
test("split reserves recycled commitments before savings and conserves odd pennies", () => {
  for (const percent of [0, 33, 80, 100]) {
    const s = allocateSurplus(
      { ...plan, surplusPercent: percent },
      10001,
      1000,
    );
    assert.equal(s.recycled, 1000);
    assert.equal(s.distributable, 8001);
    assert.equal(s.debt + s.savings + s.recycled + s.unallocated, 10001);
    assert.equal(s.shortfall, 0);
  }
});
test("shortfalls do not create new surplus; minimum strategy can still save", () => {
  const s = allocateSurplus(plan, -500, 1000);
  assert.equal(s.debt, 0);
  assert.equal(s.savings, 0);
  assert.equal(s.shortfall, 1000);
  const minimum = allocateSurplus(
    { ...plan, strategy: "minimum" },
    10000,
    1000,
  );
  assert.equal(minimum.debt, 0);
  assert.equal(minimum.savings, 9000);
});
test("monthly sources reconcile after clearance, events, caps and settlement fees", () => {
  const debts = [
    debtSchema.parse({
      id: "a",
      name: "A",
      status: "active",
      balancePence: 1500,
      scheduledPence: 1000,
      details: {
        rateType: "free",
        balanceAsOf: "2026-12-01",
        settlementFeePence: 100,
      },
    }),
    debtSchema.parse({
      id: "b",
      name: "B",
      status: "active",
      balancePence: 50000,
      scheduledPence: 1000,
      details: {
        rateType: "free",
        balanceAsOf: "2026-12-01",
        monthlyOverpaymentCapPence: 5000,
      },
    }),
  ];
  for (const impact of [-2000, 0, 2000]) {
    const p = planSchema.parse({
      ...plan,
      events: [
        {
          id: "e",
          name: "Event",
          month: "2027-02",
          amountPence: impact,
          recurring: false,
          enabled: true,
          classification: "confirmed",
        },
      ],
    });
    const f = forecastDebts(debts, p, 10000);
    assert.equal(f.extra, 7200);
    assert.equal(f.savings, 1800);
    for (const month of f.months) {
      const rows = paymentSources(f, month);
      for (const a of rows)
        assert.equal(a.scheduled + a.recycled + a.surplus + a.event, a.payment);
      assert.equal(
        rows.reduce((s, a) => s + a.payment, 0) + month.unused,
        month.budget,
      );
      assert.ok(rows.reduce((s, a) => s + a.surplus, 0) <= f.extra);
    }
    assert.ok(paymentSources(f, f.months[1]).some((a) => a.recycled > 0));
  }
});
test("saving a larger share slows debt repayment and old plans retain their behaviour", () => {
  const debts = [
    debtSchema.parse({
      id: "a",
      name: "A",
      status: "active",
      balancePence: 100000,
      scheduledPence: 2000,
      details: { rateType: "free", balanceAsOf: "2026-12-01" },
    }),
  ];
  const faster = forecastDebts(debts, plan, 10000);
  const slower = forecastDebts(debts, { ...plan, surplusPercent: 20 }, 10000);
  assert.ok(slower.cycles! > faster.cycles!);
  assert.ok(slower.savings > faster.savings);
  assert.equal(
    forecastDebts(debts, { ...plan, mode: "percent" }, 10000).savings,
    0,
  );
});
