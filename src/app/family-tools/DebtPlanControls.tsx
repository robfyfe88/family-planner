"use client";
import React from "react";
import { Plus } from "lucide-react";
import {
  gbp,
  eligibleDebt,
  type RepaymentPlan,
  type ForecastDebt,
  type Strategy,
} from "@/lib/debt-domain";
import type { fetchDebtWorkspace } from "@/app/app/budget/debt-actions";
type Workspace = Awaited<ReturnType<typeof fetchDebtWorkspace>>;
export const strategies: Record<Strategy, string> = {
  snowball: "Snowball · smallest balance",
  avalanche: "Avalanche · highest rate",
  minimum: "Minimum payments only",
  custom: "Custom repayment order",
};
export function DebtPlanControls({
  data,
  draft,
  patch,
  budget,
  ordered,
}: {
  data: Workspace;
  draft: RepaymentPlan;
  patch: (p: Partial<RepaymentPlan>) => void;
  budget: Workspace["budget"] | null;
  ordered: ForecastDebt[];
}) {
  return (
    <section className="finance-panel">
      <span className="section-kicker">
        Explore without changing your records
      </span>
      <h3>Your repayment simulator</h3>
      <div className="df-fields">
        <label>
          Strategy
          <select
            value={draft.strategy}
            onChange={(e) => patch({ strategy: e.target.value as Strategy })}
          >
            {Object.entries(strategies).map(([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
        </label>
        <label>
          First repayment month
          <input
            type="month"
            value={draft.startMonth}
            onChange={(e) =>
              e.target.value && patch({ startMonth: e.target.value })
            }
          />
        </label>
        <label>
          Extra repayment method
          <select
            value={draft.mode}
            onChange={(e) =>
              patch({ mode: e.target.value as RepaymentPlan["mode"] })
            }
          >
            <option value="fixed">Fixed amount</option>
            <option value="percent">Percentage of surplus</option>
            <option value="split">
              Split surplus between debt and savings
            </option>
            <option value="all">All available surplus</option>
          </select>
        </label>
        <PenceInput
          label="Additional monthly repayment"
          value={draft.extraPence}
          onChange={(v) => patch({ extraPence: v })}
        />
        <label>
          Surplus to debt (%) · remainder goes to savings in split mode
          <input
            type="number"
            min="0"
            max="100"
            value={draft.surplusPercent}
            onChange={(e) =>
              patch({
                surplusPercent: Math.min(
                  100,
                  Math.max(0, Number(e.target.value)),
                ),
              })
            }
          />
        </label>
        <PenceInput
          label="Leave unallocated each month"
          value={draft.reservePence}
          onChange={(v) => patch({ reservePence: v })}
        />
        <label>
          Forecast horizon (months)
          <input
            type="number"
            min="1"
            max="600"
            value={draft.horizon}
            onChange={(e) =>
              patch({
                horizon: Math.max(1, Math.min(600, Number(e.target.value))),
              })
            }
          />
        </label>
        <label>
          Forecast mode
          <select
            value={draft.scenario ? "scenario" : "baseline"}
            onChange={(e) => patch({ scenario: e.target.value === "scenario" })}
          >
            <option value="baseline">Confirmed events only</option>
            <option value="scenario">
              Include enabled hypothetical events
            </option>
          </select>
        </label>
      </div>
      <label className="df-slider">
        Additional monthly repayment: {gbp(draft.extraPence)}
        <input
          type="range"
          min="0"
          max={Math.max(200000, draft.extraPence)}
          step="1000"
          value={draft.extraPence}
          onChange={(e) => patch({ extraPence: Number(e.target.value) })}
        />
      </label>
      <p>
        Available surplus: {budget ? gbp(budget.surplus) : "Loading…"} · buffer
        top-up: {gbp(budget?.topUp ?? 0)} · other committed allocations:{" "}
        {gbp(budget?.commitments ?? 0)}. Uses the previous month’s take-home pay
        to fund the selected month’s bills.
      </p>
      {draft.strategy === "custom" && (
        <div className="df-fields">
          {data.debts.filter(eligibleDebt).map((d) => (
            <label key={d.id}>
              {d.name} priority
              <select
                value={
                  draft.customOrder.indexOf(d.id) < 0
                    ? ""
                    : draft.customOrder.indexOf(d.id)
                }
                onChange={(e) => {
                  const ids = ordered
                    .map((x) => x.id)
                    .filter((id) => id !== d.id);
                  ids.splice(Number(e.target.value), 0, d.id);
                  patch({ customOrder: ids });
                }}
              >
                <option value="">Choose position</option>
                {ordered.map((_, i) => (
                  <option key={i} value={i}>
                    {i + 1}
                  </option>
                ))}
              </select>
            </label>
          ))}
        </div>
      )}
      <button
        className="soft-button"
        onClick={() =>
          patch({
            snowballOrder: [...data.debts]
              .filter(eligibleDebt)
              .sort(
                (a, b) =>
                  a.balancePence - b.balancePence || a.id.localeCompare(b.id),
              )
              .map((d) => d.id),
          })
        }
      >
        Recalculate snowball order from current balances
      </button>
      <h4>Future events & one-off payments</h4>
      <p>
        Enter expected changes in net household cash flow. Gross salaries are
        not converted into take-home pay. Negative amounts represent extra
        costs.
      </p>
      {draft.events.map((event, i) => (
        <div className="df-event" key={event.id}>
          <div className="df-fields">
            <label>
              Event name
              <input
                value={event.name}
                onChange={(e) =>
                  patch({
                    events: draft.events.map((x, j) =>
                      j === i ? { ...x, name: e.target.value } : x,
                    ),
                  })
                }
              />
            </label>
            <label>
              Effective month
              <input
                type="month"
                value={event.month}
                onChange={(e) =>
                  e.target.value &&
                  patch({
                    events: draft.events.map((x, j) =>
                      j === i ? { ...x, month: e.target.value } : x,
                    ),
                  })
                }
              />
            </label>
            <PenceInput
              label="Net cash flow change (£)"
              signed
              value={event.amountPence}
              onChange={(v) =>
                patch({
                  events: draft.events.map((x, j) =>
                    j === i ? { ...x, amountPence: v } : x,
                  ),
                })
              }
            />
            <label>
              Allocated to debt (%)
              <input
                type="number"
                min="0"
                max="100"
                value={event.allocationPercent}
                onChange={(e) =>
                  patch({
                    events: draft.events.map((x, j) =>
                      j === i
                        ? {
                            ...x,
                            allocationPercent: Math.min(
                              100,
                              Math.max(0, Number(e.target.value)),
                            ),
                          }
                        : x,
                    ),
                  })
                }
              />
            </label>
            <label>
              Classification
              <select
                value={event.classification}
                onChange={(e) =>
                  patch({
                    events: draft.events.map((x, j) =>
                      j === i
                        ? {
                            ...x,
                            classification: e.target.value as
                              "confirmed" | "hypothetical",
                          }
                        : x,
                    ),
                  })
                }
              >
                <option value="hypothetical">Hypothetical</option>
                <option value="confirmed">Confirmed</option>
              </select>
            </label>
            <label>
              Description
              <input
                value={event.description}
                onChange={(e) =>
                  patch({
                    events: draft.events.map((x, j) =>
                      j === i ? { ...x, description: e.target.value } : x,
                    ),
                  })
                }
              />
            </label>
          </div>
          <div className="df-actions">
            <label>
              <input
                type="checkbox"
                checked={event.recurring}
                onChange={(e) =>
                  patch({
                    events: draft.events.map((x, j) =>
                      j === i ? { ...x, recurring: e.target.checked } : x,
                    ),
                  })
                }
              />{" "}
              Recurring monthly
            </label>
            <label>
              <input
                type="checkbox"
                checked={event.enabled}
                onChange={(e) =>
                  patch({
                    events: draft.events.map((x, j) =>
                      j === i ? { ...x, enabled: e.target.checked } : x,
                    ),
                  })
                }
              />{" "}
              Enabled
            </label>
            <button
              onClick={() =>
                patch({ events: draft.events.filter((_, j) => j !== i) })
              }
            >
              Remove event
            </button>
          </div>
        </div>
      ))}
      <button
        className="soft-button"
        onClick={() =>
          patch({
            events: [
              ...draft.events,
              {
                id: crypto.randomUUID(),
                name: "One-off payment",
                description: "",
                month: draft.startMonth,
                amountPence: 0,
                recurring: false,
                enabled: true,
                classification: "hypothetical",
                allocationPercent: 100,
              },
            ],
          })
        }
      >
        <Plus size={16} /> Add event
      </button>
    </section>
  );
}
export function PenceInput({
  label,
  value,
  onChange,
  signed = false,
}: {
  label: string;
  value: number;
  onChange: (n: number) => void;
  signed?: boolean;
}) {
  return (
    <label>
      {label}
      <input
        type="number"
        min={signed ? undefined : 0}
        max="20000000"
        step="0.01"
        value={value / 100}
        onChange={(e) => {
          const n = Math.round(Number(e.target.value) * 100);
          if (Number.isFinite(n))
            onChange(Math.min(2000000000, signed ? n : Math.max(0, n)));
        }}
      />
    </label>
  );
}
