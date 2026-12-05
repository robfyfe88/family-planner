"use client";
import React from "react";
import { babySteps } from "@/lib/debt-progress";
import {
  gbp,
  monthLabel,
  nextMonth,
  type RepaymentPlan,
} from "@/lib/debt-domain";
import type { DebtForecast } from "@/lib/debt-forecast";
import type { fetchDebtWorkspace } from "@/app/app/budget/debt-actions";
import { saveGoal } from "@/app/app/budget/freedom-actions";
import { MoneyField } from "./DebtForms";

type Data = Awaited<ReturnType<typeof fetchDebtWorkspace>>;
export default function FinancialRoadmap({
  data,
  plan,
  patch,
  forecast,
  essentialPence,
  run,
}: {
  data: Data;
  plan: RepaymentPlan;
  patch: (p: Partial<RepaymentPlan>) => void;
  forecast: DebtForecast;
  essentialPence: number;
  run: (a: () => Promise<unknown>, m: string) => Promise<void>;
}) {
  const emergency = data.goals.find((g) => /emergency|rainy day/i.test(g.name));
  const [saved, setSaved] = React.useState(emergency?.savedPence ?? 0);
  const [goal, setGoal] = React.useState({
    name: "",
    target: 0,
    saved: 0,
    monthly: 0,
    targetDate: "",
  });
  const roadmap = babySteps(
    plan,
    emergency?.savedPence ?? 0,
    data.debts,
    essentialPence,
  );
  const months =
    forecast.releasedCashFlow > 0
      ? Math.ceil(
          Math.max(0, roadmap.target - (emergency?.savedPence ?? 0)) /
            forecast.releasedCashFlow,
        )
      : null;
  const fullDate =
    forecast.debtFreeDate && months !== null
      ? nextMonth(forecast.debtFreeDate, months)
      : null;
  return (
    <>
      <section className="finance-panel">
        <span className="section-kicker">A framework you can adapt</span>
        <h3>Your Seven Baby Steps</h3>
        <p>
          Keep existing workplace pension contributions and employer matching in
          mind. These steps support your household’s decisions.
        </p>
        <div className="df-steps">
          {roadmap.steps.map((s) => (
            <article
              key={s.id}
              className={s.status === "completed" ? "df-success" : ""}
            >
              <b>{s.id}</b>
              <div>
                <h4>{s.name}</h4>
                <p>{s.status.replaceAll("-", " ")}</p>
                <label>
                  Progress setting
                  <select
                    value={plan.steps[s.id]?.status ?? "not-started"}
                    onChange={(e) =>
                      patch({
                        steps: {
                          ...plan.steps,
                          [s.id]: {
                            status: e.target
                              .value as RepaymentPlan["steps"][string]["status"],
                            note: plan.steps[s.id]?.note ?? "",
                            completedOn:
                              e.target.value === "completed"
                                ? new Date().toISOString().slice(0, 10)
                                : undefined,
                          },
                        },
                      })
                    }
                  >
                    {(Number(s.id) <= 3
                      ? ["not-started", "paused"]
                      : ["not-started", "in-progress", "completed", "paused"]
                    ).map((v) => (
                      <option key={v} value={v}>
                        {Number(s.id) <= 3 && v === "not-started"
                          ? "Use actual records"
                          : v.replaceAll("-", " ")}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  {s.id === "4"
                    ? "Workplace / employer contributions and goal"
                    : "Notes / contribution goals"}
                  <input
                    value={plan.steps[s.id]?.note ?? ""}
                    onChange={(e) =>
                      patch({
                        steps: {
                          ...plan.steps,
                          [s.id]: {
                            status: plan.steps[s.id]?.status ?? "not-started",
                            note: e.target.value,
                            completedOn: plan.steps[s.id]?.completedOn,
                          },
                        },
                      })
                    }
                  />
                </label>
                {s.status === "completed" && (
                  <label>
                    Confirmed completion date
                    <input
                      type="date"
                      value={plan.steps[s.id]?.completedOn ?? ""}
                      onChange={(e) =>
                        patch({
                          steps: {
                            ...plan.steps,
                            [s.id]: {
                              status: plan.steps[s.id]?.status ?? "not-started",
                              note: plan.steps[s.id]?.note ?? "",
                              completedOn: e.target.value || undefined,
                            },
                          },
                        })
                      }
                    />
                  </label>
                )}
                {plan.steps[s.id]?.completedOn && (
                  <small>Confirmed {plan.steps[s.id].completedOn}</small>
                )}
              </div>
            </article>
          ))}
        </div>
      </section>
      <section className="finance-panel">
        <h3>Protected emergency savings</h3>
        <div className="df-fields">
          <MoneyField
            label="Starter fund target"
            value={plan.protectedPence}
            onChange={(v) => patch({ protectedPence: v })}
          />
          <MoneyField
            label="Actual savings balance"
            value={saved}
            onChange={setSaved}
          />
          <label>
            Full fund target method
            <select
              value={plan.emergencyMonths}
              onChange={(e) =>
                patch({ emergencyMonths: Number(e.target.value) })
              }
            >
              <option value="0">Custom target</option>
              {[3, 4, 6].map((n) => (
                <option key={n} value={n}>
                  {n} months of essential expenses
                </option>
              ))}
            </select>
          </label>
          <MoneyField
            label="Custom full fund target"
            value={plan.emergencyTargetPence}
            onChange={(v) => patch({ emergencyTargetPence: v })}
          />
        </div>
        <p>
          Select essential categories (mortgage, food, utilities and other
          must-pay costs). Consumer debt repayments are not included in the
          post-debt emergency target.
        </p>
        <div className="df-actions">
          {data.categories
            .filter((c) => c !== "Debt repayments")
            .map((c) => (
              <label key={c}>
                <input
                  type="checkbox"
                  checked={plan.essentialCategories.includes(c)}
                  onChange={(e) =>
                    patch({
                      essentialCategories: e.target.checked
                        ? [...plan.essentialCategories, c]
                        : plan.essentialCategories.filter((x) => x !== c),
                    })
                  }
                />{" "}
                {c}
              </label>
            ))}
        </div>
        <p>
          Essential costs {gbp(essentialPence)}/month · full target{" "}
          {gbp(roadmap.target)} · starter savings count towards the full target.
        </p>
        <button
          className="soft-button"
          onClick={() =>
            run(
              () =>
                saveGoal({
                  id: emergency?.id,
                  name: emergency?.name ?? "Emergency fund",
                  target: roadmap.target / 100,
                  saved: saved / 100,
                  monthly: (emergency?.monthlyPence ?? 0) / 100,
                }),
              "Emergency savings balance saved.",
            )
          }
        >
          Save actual savings
        </button>
      </section>
      <section className="finance-panel">
        <span className="section-kicker">From repayments to possibilities</span>
        <h3>Your financial roadmap</h3>
        <ol className="df-roadmap">
          <li>
            Maintain {gbp(plan.protectedPence)} starter savings —{" "}
            {(emergency?.savedPence ?? 0) >= plan.protectedPence
              ? "funded"
              : "in progress"}
          </li>
          <li>
            Clear consumer debt — estimated {monthLabel(forecast.debtFreeDate)}
          </li>
          <li>
            Build emergency savings to {gbp(roadmap.target)} — estimated{" "}
            {monthLabel(fullDate)}
          </li>
          <li>Optional Step 3b: build a dedicated house-moving fund</li>
          <li>Move home, while continuing retirement and longer-term goals</li>
        </ol>
        <label>
          Optional Step 3b · house move plans and assumptions
          <textarea
            value={plan.steps["3b"]?.note ?? ""}
            onChange={(e) =>
              patch({
                steps: {
                  ...plan.steps,
                  "3b": {
                    status: plan.steps["3b"]?.status ?? "not-started",
                    note: e.target.value,
                  },
                },
              })
            }
          />
        </label>
        <label>
          <input
            type="checkbox"
            checked={plan.redirected}
            onChange={(e) => patch({ redirected: e.target.checked })}
          />{" "}
          Plan to redirect {gbp(forecast.releasedCashFlow)}/month after debt
          freedom
        </label>
        <p>
          {plan.redirected
            ? "Redirection selected: future savings projections use the former repayment budget. Save the active plan to retain this choice. No bank transfers are made."
            : "Dates illustrate what redirecting the former repayment budget could achieve. Select redirection to include it in savings projections."}
        </p>
      </section>
      <section className="finance-panel">
        <h3>Savings goals · house move, children and beyond</h3>
        <p>
          A house-moving goal is optional Step 3b, separate from the standard
          seven steps. Mortgage overpayments stay outside consumer debt
          forecasts. Record target location, catchment checks and unverified
          mortgage dates in your goal name or roadmap notes.
        </p>
        {data.goals
          .filter((g) => g.id !== emergency?.id)
          .map((g) => {
            const monthly = plan.redirected
              ? forecast.releasedCashFlow
              : g.monthlyPence;
            // Ordered goals share the released budget sequentially rather than each claiming it at once.
            const preceding = data.goals
              .filter((x) => x.id !== emergency?.id)
              .slice(
                0,
                data.goals
                  .filter((x) => x.id !== emergency?.id)
                  .findIndex((x) => x.id === g.id),
              );
            const remaining =
              Math.max(0, g.targetPence - g.savedPence) +
              preceding.reduce(
                (s, x) => s + Math.max(0, x.targetPence - x.savedPence),
                0,
              );
            const date =
              fullDate && monthly > 0
                ? nextMonth(fullDate, Math.ceil(remaining / monthly))
                : null;
            return (
              <article key={g.id} className="df-history">
                <div>
                  <b>{g.name}</b>
                  <p>
                    {gbp(g.savedPence)} / {gbp(g.targetPence)} · target{" "}
                    {g.targetDate
                      ? monthLabel(g.targetDate.slice(0, 7))
                      : "not set"}{" "}
                    · projected {monthLabel(date)}
                  </p>
                </div>
                <button
                  className="soft-button"
                  onClick={() =>
                    setGoal({
                      name: g.name,
                      target: g.targetPence,
                      saved: g.savedPence,
                      monthly: g.monthlyPence,
                      targetDate: g.targetDate ?? "",
                    })
                  }
                >
                  Use values in form
                </button>
              </article>
            );
          })}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const existing = data.goals.find(
              (g) =>
                g.name.trim().toLowerCase() === goal.name.trim().toLowerCase(),
            );
            void run(
              () =>
                saveGoal({
                  id: existing?.id,
                  name: goal.name,
                  target: goal.target / 100,
                  saved: goal.saved / 100,
                  monthly: goal.monthly / 100,
                  targetDate: goal.targetDate,
                }),
              "Savings goal saved.",
            );
          }}
        >
          <div className="df-fields">
            <label>
              Goal name (existing name updates that goal)
              <input
                required
                value={goal.name}
                onChange={(e) => setGoal({ ...goal, name: e.target.value })}
              />
            </label>
            <MoneyField
              label="Target"
              value={goal.target}
              onChange={(v) => setGoal({ ...goal, target: v })}
            />
            <MoneyField
              label="Already saved"
              value={goal.saved}
              onChange={(v) => setGoal({ ...goal, saved: v })}
            />
            <MoneyField
              label="Current monthly contribution"
              value={goal.monthly}
              onChange={(v) => setGoal({ ...goal, monthly: v })}
            />
            <label>
              Target date
              <input
                type="date"
                value={goal.targetDate}
                onChange={(e) =>
                  setGoal({ ...goal, targetDate: e.target.value })
                }
              />
            </label>
          </div>
          <button className="soft-button">Save goal</button>
        </form>
      </section>
    </>
  );
}
