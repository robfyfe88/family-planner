"use client";
import React from "react";
import {
  gbp,
  monthLabel,
  type ForecastDebt,
  type RepaymentPlan,
} from "@/lib/debt-domain";
import type { DebtForecast } from "@/lib/debt-forecast";
import { allocateSurplus, paymentSources } from "@/lib/debt-surplus";

export default function DebtSurplus({
  plan,
  patch,
  forecast,
  debts,
  surplus,
  save,
  busy,
  changed,
}: {
  plan: RepaymentPlan;
  patch: (p: Partial<RepaymentPlan>) => void;
  forecast: DebtForecast;
  debts: ForecastDebt[];
  surplus?: number;
  save: () => void;
  busy: boolean;
  changed: boolean;
}) {
  const [selected, setSelected] = React.useState("");
  const month =
    forecast.months.find((m) => m.month === selected) ?? forecast.months[0];
  const split = allocateSurplus(plan, surplus ?? 0, forecast.scheduled);
  const rows = month ? paymentSources(forecast, month) : [];
  const total = (
    key: "scheduled" | "recycled" | "surplus" | "event" | "payment",
  ) => rows.reduce((s, a) => s + a[key], 0);
  return (
    <section className="finance-panel df-surplus">
      <span className="section-kicker">Debt freedom + savings</span>
      <h3>Where your monthly surplus goes</h3>
      <p>
        Your surplus is what remains after commitments and scheduled debt
        payments. Recycled payments from cleared debts stay in your snowball;
        the sliders divide the remaining surplus.
      </p>
      {surplus === undefined ? (
        <p role="status">Loading your budget…</p>
      ) : (
        <>
          <div className="df-fields">
            <div>
              <span>Starting monthly surplus</span>
              <h3>{gbp(surplus)}</h3>
            </div>
            <div>
              <span>New surplus for debt</span>
              <h3>{gbp(split.debt)}</h3>
            </div>
            <div>
              <span>Monthly savings contribution</span>
              <h3>{gbp(split.savings)}</h3>
            </div>
            <div>
              <span>Left unallocated (including reserve)</span>
              <h3>{gbp(split.unallocated)}</h3>
            </div>
          </div>
          {plan.mode !== "split" ? (
            <button
              className="soft-button"
              onClick={() => patch({ mode: "split", surplusPercent: 80 })}
            >
              Set a debt / savings split
            </button>
          ) : (
            <div className="df-fields">
              <label>
                Extra debt payments ·{" "}
                {plan.strategy === "minimum" ? 0 : plan.surplusPercent}%
                <input
                  aria-label="Surplus to debt"
                  type="range"
                  min="0"
                  max="100"
                  step="1"
                  disabled={plan.strategy === "minimum"}
                  value={plan.strategy === "minimum" ? 0 : plan.surplusPercent}
                  onChange={(e) =>
                    patch({ surplusPercent: Number(e.target.value) })
                  }
                />
              </label>
              <label>
                Savings ·{" "}
                {plan.strategy === "minimum" ? 100 : 100 - plan.surplusPercent}%
                <input
                  aria-label="Surplus to savings"
                  type="range"
                  min="0"
                  max="100"
                  step="1"
                  disabled={plan.strategy === "minimum"}
                  value={
                    plan.strategy === "minimum"
                      ? 100
                      : 100 - plan.surplusPercent
                  }
                  onChange={(e) =>
                    patch({ surplusPercent: 100 - Number(e.target.value) })
                  }
                />
              </label>
            </div>
          )}
          <p>
            These linked sliders share {gbp(split.distributable)} each month
            after your {gbp(plan.reservePence)} reserve and{" "}
            {gbp(split.recycled)} of existing recycled payments. Savings are
            planned contributions; record actual savings separately.
          </p>
          <p>
            <strong>Already saving through a commitment?</strong> That amount is
            already deducted before this split. To replace it with these savings
            contributions, remove that savings commitment in your monthly
            budget, then return here and adopt your split. Keep it if you want
            these savings on top.
          </p>
          {split.shortfall > 0 && (
            <p role="alert">
              Your repayment commitment exceeds available surplus by{" "}
              {gbp(split.shortfall)}. Review the plan before adopting.
            </p>
          )}
          <button
            className="primary-button"
            disabled={busy || !changed}
            onClick={save}
          >
            {busy ? "Saving…" : "Adopt surplus allocation"}
          </button>
        </>
      )}
      {month && (
        <>
          <label className="df-month-picker">
            View repayment month{" "}
            <select
              aria-label="Surplus breakdown month"
              value={month.month}
              onChange={(e) => setSelected(e.target.value)}
            >
              {forecast.months.map((m) => (
                <option key={m.month} value={m.month}>
                  {monthLabel(m.month)}
                </option>
              ))}
            </select>
          </label>
          <p>
            Monthly projections repeat the starting month’s budget. Scenario
            events adjust debt payments separately. Change the starting budget
            when income or commitments change.
          </p>
          <div className="df-surplus-desktop" style={{ overflowX: "auto" }}>
            <table className="df-surplus-table">
              <caption>
                Payments for {monthLabel(month.month)} — all amounts include any
                settlement fees
              </caption>
              <thead>
                <tr>
                  <th scope="col">Debt</th>
                  <th scope="col">Scheduled</th>
                  <th scope="col">Recycled payments</th>
                  <th scope="col">New surplus</th>
                  <th scope="col">Events</th>
                  <th scope="col">Total paid</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((a) => (
                  <tr key={a.id}>
                    <th scope="row">
                      {debts.find((d) => d.id === a.id)?.name}
                    </th>
                    <td>{gbp(a.scheduled)}</td>
                    <td>{gbp(a.recycled)}</td>
                    <td>{gbp(a.surplus)}</td>
                    <td>{gbp(a.event)}</td>
                    <td>{gbp(a.payment)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <th scope="row">Total</th>
                  {(
                    [
                      "scheduled",
                      "recycled",
                      "surplus",
                      "event",
                      "payment",
                    ] as const
                  ).map((k) => (
                    <td key={k}>{gbp(total(k))}</td>
                  ))}
                </tr>
              </tfoot>
            </table>
          </div>
          <div className="df-surplus-cards">
            {rows.map((a) => (
              <article key={a.id}>
                <h4>{debts.find((d) => d.id === a.id)?.name}</h4>
                <dl>
                  <div>
                    <dt>New surplus</dt>
                    <dd>
                      <strong>{gbp(a.surplus)}</strong>
                    </dd>
                  </div>
                  <div>
                    <dt>Scheduled payment</dt>
                    <dd>{gbp(a.scheduled)}</dd>
                  </div>
                  <div>
                    <dt>Recycled payments</dt>
                    <dd>{gbp(a.recycled)}</dd>
                  </div>
                  <div>
                    <dt>Events</dt>
                    <dd>{gbp(a.event)}</dd>
                  </div>
                  <div>
                    <dt>Total paid</dt>
                    <dd>{gbp(a.payment)}</dd>
                  </div>
                </dl>
              </article>
            ))}
            <p>
              Total new surplus paid to debts:{" "}
              <strong>{gbp(total("surplus"))}</strong>. Total debt payments:{" "}
              {gbp(total("payment"))}.
            </p>
          </div>
          <p>
            <strong>Savings this month: {gbp(forecast.savings)}.</strong> Unused
            debt budget: {gbp(month.unused)} (stays unallocated). Recycled
            payments are scheduled money freed by a smaller final payment or a
            cleared debt.
          </p>
        </>
      )}
    </section>
  );
}
