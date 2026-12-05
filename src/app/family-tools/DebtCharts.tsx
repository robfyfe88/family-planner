"use client";
import React from "react";
import {
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
  CartesianGrid,
  Legend,
} from "recharts";
import { Download } from "lucide-react";
import { gbp, monthLabel, type ForecastDebt } from "@/lib/debt-domain";
import type { DebtForecast } from "@/lib/debt-forecast";
import { reconcileBalance } from "@/lib/debt-progress";
import type { fetchDebtWorkspace } from "@/app/app/budget/debt-actions";
type Workspace = Awaited<ReturnType<typeof fetchDebtWorkspace>>;
export function DebtChart({
  data,
  forecast,
  historical,
}: {
  data: Workspace;
  forecast: DebtForecast;
  historical: DebtForecast | null;
}) {
  const actualDates = [
    ...new Set(
      data.entries.filter((e) => !e.voidedAt).map((e) => e.date.slice(0, 7)),
    ),
  ];
  const months = [
    ...new Set([
      ...forecast.months.map((m) => m.month),
      ...(historical?.months.map((m) => m.month) ?? []),
      ...actualDates,
    ]),
  ].sort();
  const points = months.map((month) => {
    let actual: number | null = null;
    if (actualDates.includes(month)) {
      const eligible = data.debts.filter(
        (d) =>
          d.details.category === "consumer" &&
          d.details.eligible &&
          (d.status === "active" || d.status === "settled"),
      );
      const complete = eligible.every((d) =>
        data.entries.some(
          (e) =>
            e.debtId === d.id &&
            !e.voidedAt &&
            e.kind === "balance" &&
            e.date.slice(0, 7) <= month,
        ),
      );
      if (complete)
        actual =
          eligible.reduce(
            (s, d) =>
              s +
              reconcileBalance(
                data.entries.filter(
                  (e) => e.debtId === d.id && e.date.slice(0, 7) <= month,
                ),
              ).balancePence,
            0,
          ) / 100;
    }
    return {
      month,
      label: monthLabel(month),
      revised:
        forecast.months.find((m) => m.month === month)?.closing === undefined
          ? null
          : forecast.months.find((m) => m.month === month)!.closing / 100,
      original:
        historical?.months.find((m) => m.month === month)?.closing === undefined
          ? null
          : historical.months.find((m) => m.month === month)!.closing / 100,
      actual,
    };
  });
  const latest = points
    .filter((p) => p.actual !== null && p.original !== null)
    .at(-1);
  return (
    <section className="finance-panel">
      <div className="panel-title-row">
        <div>
          <span className="section-kicker">The path ahead</span>
          <h3>Debt reduction over time</h3>
        </div>
        <small>Forecasts are estimates</small>
      </div>
      <p>
        {historical
          ? "Original plan is preserved from your first adopted snapshot."
          : "Adopt a plan to preserve an original comparison."}{" "}
        Actual points appear only where all included accounts have a recorded
        balance anchor.
      </p>
      {latest && (
        <p>
          At {latest.label}, actual debt is{" "}
          {gbp(Math.round(Math.abs(latest.actual! - latest.original!) * 100))}{" "}
          {latest.actual! <= latest.original!
            ? "below (ahead of)"
            : "above (behind)"}{" "}
          the original plan.
        </p>
      )}
      <div
        className="df-chart"
        role="img"
        aria-label="Original, revised and actual outstanding debt. Values are available in the table below."
      >
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={points}>
            <CartesianGrid strokeDasharray="3 3" vertical={false} />
            <XAxis dataKey="label" minTickGap={35} />
            <YAxis
              tickFormatter={(v) => `£${Math.round(Number(v) / 1000)}k`}
              width={55}
            />
            <Tooltip formatter={(v) => gbp(Number(v) * 100)} />
            <Legend />
            <Line
              isAnimationActive={false}
              name="Original plan"
              dataKey="original"
              stroke="#a07855"
              dot={false}
              strokeDasharray="5 4"
            />
            <Line
              isAnimationActive={false}
              name="Revised forecast"
              dataKey="revised"
              stroke="#287566"
              strokeWidth={3}
              dot={false}
            />
            <Line
              isAnimationActive={false}
              name="Actual balances"
              dataKey="actual"
              stroke="#6c51a3"
              strokeWidth={2}
              connectNulls={false}
            />
          </LineChart>
        </ResponsiveContainer>
      </div>
      <details>
        <summary>Chart data and actual comparison</summary>
        <div className="df-table-wrap">
          <table>
            <thead>
              <tr>
                <th>Month</th>
                <th>Original</th>
                <th>Revised</th>
                <th>Actual</th>
              </tr>
            </thead>
            <tbody>
              {points.map((p) => (
                <tr key={p.month}>
                  <th>{p.label}</th>
                  {[p.original, p.revised, p.actual].map((v, i) => (
                    <td key={i}>
                      {v === null ? "—" : gbp(Math.round(v * 100))}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </section>
  );
}
export function ForecastSchedule({
  forecast,
  debts,
}: {
  forecast: DebtForecast;
  debts: ForecastDebt[];
}) {
  const [mode, setMode] = React.useState<
    "payment" | "closing" | "principal" | "interest"
  >("payment");
  const columns = forecast.order.map((id) => debts.find((d) => d.id === id)!);
  function csv() {
    const escape = (v: string | number) =>
      `"${String(v)
        .replace(/^[=+@-]/, "'$&")
        .replaceAll('"', '""')}"`;
    const rows = [
      [
        "Month",
        "Opening (£)",
        "Budget (£)",
        "Interest (£)",
        "Fees (£)",
        ...columns.map((d) => `${d.name} ${mode} (£)`),
        "Principal (£)",
        "Closing (£)",
        "Unused (£)",
      ],
      ...forecast.months.map((m) => [
        m.month,
        ...[
          m.opening,
          m.budget,
          m.interest,
          m.fees,
          ...columns.map(
            (d) => m.allocations.find((a) => a.id === d.id)?.[mode] ?? 0,
          ),
          m.principal,
          m.closing,
          m.unused,
        ].map((v) => (v / 100).toFixed(2)),
      ]),
    ];
    const url = URL.createObjectURL(
      new Blob(
        ["\uFEFF" + rows.map((r) => r.map(escape).join(",")).join("\r\n")],
        { type: "text/csv;charset=utf-8" },
      ),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = "debt-forecast.csv";
    a.click();
    URL.revokeObjectURL(url);
  }
  return (
    <section className="finance-panel">
      <div className="panel-title-row">
        <div>
          <span className="section-kicker">One month at a time</span>
          <h3>Repayment forecast</h3>
        </div>
        <button className="soft-button" onClick={csv}>
          <Download size={16} /> Export CSV
        </button>
      </div>
      <label>
        Show per debt
        <select
          value={mode}
          onChange={(e) => setMode(e.target.value as typeof mode)}
        >
          <option value="payment">Payment allocations</option>
          <option value="closing">Remaining balances</option>
          <option value="principal">Principal repayments</option>
          <option value="interest">Interest charges</option>
        </select>
      </label>
      <div className="df-table-wrap df-desktop">
        <table>
          <thead>
            <tr>
              <th>Month</th>
              <th>Opening</th>
              <th>Budget</th>
              <th>Interest / fees</th>
              {columns.map((d) => (
                <th key={d.id}>{d.name}</th>
              ))}
              <th>Principal</th>
              <th>Remaining</th>
              <th>Unused</th>
            </tr>
          </thead>
          <tbody>
            {forecast.months.map((m) => (
              <tr key={m.month} className={m.closing === 0 ? "df-cleared" : ""}>
                <th>
                  {monthLabel(m.month)}
                  {m.month === new Date().toISOString().slice(0, 7) &&
                    " · current"}
                  {m.cleared.length > 0 && (
                    <small>
                      Cleared:{" "}
                      {m.cleared
                        .map((id) => debts.find((d) => d.id === id)?.name)
                        .join(", ")}
                    </small>
                  )}
                </th>
                <td>{gbp(m.opening)}</td>
                <td>{gbp(m.budget)}</td>
                <td>
                  {gbp(m.interest)} / {gbp(m.fees)}
                </td>
                {columns.map((d) => (
                  <td key={d.id}>
                    {gbp(m.allocations.find((a) => a.id === d.id)?.[mode] ?? 0)}
                  </td>
                ))}
                <td>{gbp(m.principal)}</td>
                <td>{gbp(m.closing)}</td>
                <td>{gbp(m.unused)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="df-mobile">
        {forecast.months.map((m) => (
          <details key={m.month}>
            <summary>
              {monthLabel(m.month)} · {gbp(m.closing)} left{" "}
              {m.cleared.length ? "· debt cleared" : ""}
            </summary>
            <p>
              Opening {gbp(m.opening)} + interest {gbp(m.interest)} + fees{" "}
              {gbp(m.fees)} − payments {gbp(m.payment)} = {gbp(m.closing)}.
              Unused {gbp(m.unused)}.
            </p>
            {m.allocations.map((a) => (
              <p key={a.id}>
                {debts.find((d) => d.id === a.id)?.name}: {gbp(a[mode])} ({mode}
                )
              </p>
            ))}
          </details>
        ))}
      </div>
    </section>
  );
}
