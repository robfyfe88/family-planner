"use client";
import React from "react";
import { DebtChart, ForecastSchedule } from "./DebtCharts";
import { ArrowRight, Check, Flag, Plus, ShieldCheck } from "lucide-react";
import {
  fetchDebtWorkspace,
  fetchDebtBudget,
  saveDebtPlan,
  saveDebtRecord,
  recordDebtEntry,
  voidDebtEntry,
} from "@/app/app/budget/debt-actions";
import {
  debtDetailsSchema,
  debtSchema,
  eligibleDebt,
  isRepaymentCategory,
  gbp,
  monthLabel,
  nextMonth,
  planSchema,
  type ForecastDebt,
  type RepaymentPlan,
} from "@/lib/debt-domain";
import { forecastDebts } from "@/lib/debt-forecast";
import { actualProgress, milestoneHistory } from "@/lib/debt-progress";
import { DebtEditor, PaymentEditor } from "./DebtForms";
import { DebtPlanControls, strategies } from "./DebtPlanControls";
import DebtSurplus from "./DebtSurplus";
import DebtSetupImport from "./DebtSetupImport";
import FinancialRoadmap from "./FinancialRoadmap";

type Workspace = Awaited<ReturnType<typeof fetchDebtWorkspace>>;
export default function DebtFreedom({ onChanged }: { onChanged: () => void }) {
  const [data, setData] = React.useState<Workspace | null>(null);
  const [draft, setDraft] = React.useState<RepaymentPlan | null>(null);
  const [error, setError] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [notice, setNotice] = React.useState("");
  const [editor, setEditor] = React.useState<ForecastDebt | null>(null);
  const [payment, setPayment] = React.useState<{
    debt: ForecastDebt;
    kind: "scheduled" | "additional" | "balance" | "settlement";
  } | null>(null);
  const [tab, setTab] = React.useState("plan");
  const [budget, setBudget] = React.useState<Workspace["budget"] | null>(null);
  const load = React.useCallback(async () => {
    try {
      const d = await fetchDebtWorkspace();
      setData(d);
      setDraft(d.plan);
      setBudget(d.budget);
      setError("");
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : "Could not load debt plan. Please retry.",
      );
    }
  }, []);
  React.useEffect(() => {
    void load();
  }, [load]);
  const budgetMonth = draft?.startMonth;
  const budgetReserve = draft?.reservePence ?? 0;
  const budgetCategories = JSON.stringify(draft?.essentialCategories ?? []);
  React.useEffect(() => {
    if (!budgetMonth) return;
    let current = true;
    setBudget(null);
    void fetchDebtBudget(
      budgetMonth,
      budgetReserve,
      JSON.parse(budgetCategories) as string[],
    )
      .then((b) => {
        if (current) setBudget(b);
      })
      .catch(() => {
        if (current) {
          setBudget(null);
          setError(
            "Budget unavailable for this month. Refresh before adopting the plan.",
          );
        }
      });
    return () => {
      current = false;
    };
  }, [budgetMonth, budgetReserve, budgetCategories]);
  async function run(action: () => Promise<unknown>, message: string) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await action();
      await load();
      onChanged();
      setEditor(null);
      setPayment(null);
      setNotice(message);
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : "Could not save. Your changes are still here.",
      );
    } finally {
      setBusy(false);
    }
  }
  if (!data || !draft)
    return (
      <section className="finance-panel" role="status">
        {error || "Loading your debt freedom plan…"}
        {error && (
          <button className="soft-button" onClick={load}>
            Retry
          </button>
        )}
      </section>
    );
  return (
    <DebtWorkspace
      data={data}
      draft={draft}
      setDraft={setDraft}
      budget={budget}
      busy={busy}
      error={error}
      notice={notice}
      tab={tab}
      setTab={setTab}
      setEditor={setEditor}
      setPayment={setPayment}
      run={run}
    >
      {editor && (
        <DebtEditor
          debt={editor}
          serverError={error}
          busy={busy}
          onClose={() => setEditor(null)}
          onSave={(d) =>
            run(
              () => saveDebtRecord(d, data.revisions[d.id]),
              "Debt details saved.",
            )
          }
        />
      )}
      {payment && (
        <PaymentEditor
          debt={payment.debt}
          serverError={error}
          kind={payment.kind}
          busy={busy}
          onClose={() => setPayment(null)}
          onSave={(entry) =>
            run(
              () =>
                recordDebtEntry({
                  ...entry,
                  debtId: payment.debt.id,
                  revision: data.revisions[payment.debt.id],
                }),
              "Actual activity recorded. Future projections updated.",
            )
          }
        />
      )}
    </DebtWorkspace>
  );
}
function DebtWorkspace({
  data,
  draft,
  setDraft,
  budget,
  busy,
  error,
  notice,
  tab,
  setTab,
  setEditor,
  setPayment,
  run,
  children,
}: {
  data: Workspace;
  draft: RepaymentPlan;
  setDraft: React.Dispatch<React.SetStateAction<RepaymentPlan | null>>;
  budget: Workspace["budget"] | null;
  busy: boolean;
  error: string;
  notice: string;
  tab: string;
  setTab: (t: string) => void;
  setEditor: (d: ForecastDebt) => void;
  setPayment: (p: {
    debt: ForecastDebt;
    kind: "scheduled" | "additional" | "balance" | "settlement";
  }) => void;
  run: (a: () => Promise<unknown>, m: string) => Promise<void>;
  children: React.ReactNode;
}) {
  const patch = (p: Partial<RepaymentPlan>) => setDraft({ ...draft, ...p });
  const parsedDraft = React.useMemo(() => planSchema.safeParse(draft), [draft]);
  const calculationPlan = parsedDraft.success ? parsedDraft.data : data.plan;
  const forecast = React.useMemo(
    () => forecastDebts(data.debts, calculationPlan, budget?.surplus),
    [data.debts, calculationPlan, budget],
  );
  const baseline = React.useMemo(
    () => forecastDebts(data.debts, data.plan, data.budget.surplus),
    [data],
  );
  const firstSnapshot = data.snapshots.find((s) => s.kind === "baseline");
  const historical = React.useMemo(() => {
    if (!firstSnapshot) return null;
    const raw = firstSnapshot.inputs as {
      plan: unknown;
      debts: unknown[];
      surplus?: number;
    };
    return forecastDebts(
      raw.debts.map((d) => debtSchema.parse(d)),
      planSchema.parse(raw.plan),
      raw.surplus,
    );
  }, [firstSnapshot]);
  const original = data.debts
    .filter(
      (d) =>
        isRepaymentCategory(d) &&
        d.details.eligible &&
        (d.status === "active" || d.status === "settled"),
    )
    .reduce((s, d) => s + Math.max(d.details.originalPence, d.balancePence), 0);
  const progress = actualProgress(
    data.debts,
    historical?.startingDebt ?? original,
  );
  const achievedDates = milestoneHistory(
    data.debts,
    data.entries,
    historical?.startingDebt ?? original,
  );
  const ordered = forecast.order.map((id) =>
    data.debts.find((d) => d.id === id)!,
  );
  const target = ordered[0];
  const targetRow = forecast.months[0]?.allocations.find(
    (a) => a.id === target?.id,
  );
  const saved =
    data.goals.find((g) => /emergency|rainy day/i.test(g.name))?.savedPence ??
    0;
  const changed = JSON.stringify(draft) !== JSON.stringify(data.plan);
  const comparison = forecastDebts(
    data.debts,
    {
      ...calculationPlan,
      strategy: draft.strategy === "avalanche" ? "snowball" : "avalanche",
    },
    budget?.surplus,
  );
  const warnings = [...forecast.warnings];
  if (!parsedDraft.success)
    warnings.push(
      "Complete all scenario fields to recalculate and save. Showing the active plan until inputs are valid.",
    );
  if (
    data.debts.some(
      (d) =>
        d.status === "active" && d.scheduledPence > 0 && d.balancePence === 0,
    )
  )
    warnings.push(
      "An active account has a scheduled payment but no balance. Confirm its balance or settlement before relying on the forecast.",
    );
  if (!budget?.hasIncome)
    warnings.push(
      "No confirmed take-home income for the funding month. Enter income in Monthly plan before relying on affordability.",
    );
  if (budget && budget.surplus < 0)
    warnings.push(
      "Household commitments and scheduled debt repayments exceed income.",
    );
  if (budget?.hasEmbeddedDebt && budget.embeddedDebt !== budget.scheduled)
    warnings.push(
      `Budget debt category ${gbp(budget.embeddedDebt)} differs from eligible debt repayments ${gbp(budget.scheduled)}. Difference ${gbp(budget.embeddedDebt - budget.scheduled)}; no individual payment was adjusted.`,
    );
  if (saved < draft.protectedPence)
    warnings.push(
      `Protected starter fund is ${gbp(Math.max(0, draft.protectedPence - saved))} below target. Forecasts never withdraw it.`,
    );
  return (
    <div className="debt-freedom-v2">
      <div className="panel-title-row">
        <div>
          <span className="section-kicker">Your next chapter</span>
          <h2>Debt freedom</h2>
          <p>Small steps today. More room for tomorrow.</p>
        </div>
        <span className="df-status">
          <ShieldCheck size={16} /> {gbp(saved)} emergency savings protected
        </span>
      </div>
      <nav className="segmented df-tabs" aria-label="Debt freedom sections">
        {[
          ["plan", "Your plan"],
          ["simulator", "What if?"],
          ["history", "Actual progress"],
          ["roadmap", "Baby Steps & roadmap"],
        ].map(([id, label]) => (
          <button
            key={id}
            className={tab === id ? "active" : ""}
            onClick={() => setTab(id)}
          >
            {label}
          </button>
        ))}
      </nav>
      {error && (
        <div role="alert" className="df-warning df-error">
          {error}
        </div>
      )}
      {notice && (
        <div role="status" className="df-success">
          {notice}
        </div>
      )}
      {changed && (
        <div className="df-warning">
          Unsaved scenario — actual debts and your active plan are unchanged.{" "}
          <button onClick={() => setDraft(data.plan)}>Reset to baseline</button>
        </div>
      )}
      <div className="stat-grid">
        <Kpi
          title="Consumer debt remaining"
          value={gbp(progress.remaining)}
          note={`${data.debts.filter(eligibleDebt).length} active accounts`}
        />
        <Kpi
          title="Projected debt-free"
          value={monthLabel(forecast.debtFreeDate)}
          note={
            forecast.cycles !== null
              ? `${forecast.cycles} repayment cycles · estimate`
              : "Review forecast warnings"
          }
        />
        <Kpi
          title="Monthly repayment budget"
          value={gbp(forecast.monthlyBudget)}
          note={`${gbp(forecast.extra)} extra + scheduled and released payments`}
        />
        <Kpi
          title="Debt eliminated"
          value={gbp(progress.cleared)}
          note={`${progress.percent.toFixed(1)}% of starting debt · actual`}
        />
      </div>
      {warnings.length > 0 && (
        <details
          className="df-warning"
          open={
            !parsedDraft.success ||
            !forecast.complete ||
            Boolean(
              budget &&
              (budget.surplus < 0 ||
                forecast.monthlyBudget - forecast.scheduled > budget.available),
            )
          }
        >
          <summary>{warnings.length} things to review</summary>
          <ul>
            {warnings.map((w) => (
              <li key={w}>{w}</li>
            ))}
          </ul>
        </details>
      )}
      {tab === "plan" && (
        <>
          <DebtSurplus
            plan={calculationPlan}
            patch={patch}
            forecast={forecast}
            debts={data.debts}
            surplus={budget?.surplus}
            busy={busy || !parsedDraft.success}
            changed={changed}
            save={() => {
              void run(
                () => saveDebtPlan(draft, "Surplus allocation", true),
                "Debt and savings allocation adopted.",
              );
            }}
          />
          <div className="overview-grid">
            <section className="finance-panel df-target">
              <span className="section-kicker">Your current target</span>
              <h3>{target?.name ?? "Ready for your next chapter"}</h3>
              {target ? (
                <>
                  <strong className="df-big">{gbp(target.balancePence)}</strong>
                  <p>
                    Estimated clearance{" "}
                    {monthLabel(forecast.settlementDates[target.id] ?? null)}.
                    Confirm a lender settlement quote before paying off a loan.
                  </p>
                  <progress
                    aria-label="Debt clearance progress"
                    value={Math.max(
                      0,
                      target.details.originalPence - target.balancePence,
                    )}
                    max={Math.max(
                      target.details.originalPence,
                      target.balancePence,
                      1,
                    )}
                  />
                  <dl className="df-facts">
                    <div>
                      <dt>Scheduled payment</dt>
                      <dd>{gbp(target.scheduledPence)}</dd>
                    </div>
                    <div>
                      <dt>Available extra this month</dt>
                      <dd>{gbp(targetRow?.extra ?? 0)}</dd>
                    </div>
                    <div>
                      <dt>After projected payment</dt>
                      <dd>{gbp(targetRow?.closing ?? target.balancePence)}</dd>
                    </div>
                    <div>
                      <dt>Next in the queue</dt>
                      <dd>{ordered[1]?.name ?? "Consumer debt-free"}</dd>
                    </div>
                  </dl>
                  <div className="df-actions">
                    <button
                      className="primary-button"
                      onClick={() =>
                        setPayment({ debt: target, kind: "additional" })
                      }
                    >
                      Record repayment <ArrowRight size={16} />
                    </button>
                    <button
                      className="soft-button"
                      onClick={() =>
                        setPayment({ debt: target, kind: "balance" })
                      }
                    >
                      Update balance
                    </button>
                    <button
                      className="soft-button"
                      onClick={() =>
                        setPayment({ debt: target, kind: "settlement" })
                      }
                    >
                      Record settlement
                    </button>
                  </div>
                </>
              ) : (
                <p>
                  Add your debts below, or follow the roadmap after confirming
                  all accounts are settled.
                </p>
              )}
            </section>
            <section className="finance-panel">
              <span className="section-kicker">The growing snowball</span>
              <h3>Every cleared debt builds momentum</h3>
              <p>
                Illustrative target capacity, including each account’s own
                payment. Actual monthly allocations are below.
              </p>
              {ordered.map((d, i) => {
                const amount =
                  forecast.extra +
                  ordered
                    .slice(0, i + 1)
                    .reduce(
                      (s, x) =>
                        s + Math.max(x.scheduledPence, x.details.requiredPence),
                      0,
                    ) +
                  Math.max(
                    0,
                    draft.committedScheduledPence - forecast.scheduled,
                  );
                return (
                  <div className="df-queue" key={d.id}>
                    <div>
                      <span>
                        {i + 1}. {d.name}
                      </span>
                      <b>
                        {gbp(
                          draft.strategy === "minimum"
                            ? d.scheduledPence
                            : amount,
                        )}
                      </b>
                    </div>
                    <progress
                      value={amount}
                      max={Math.max(forecast.monthlyBudget, amount, 1)}
                      aria-label={`${d.name} target payment`}
                    />
                    <small>
                      {i === 0 ? "Current target" : "Awaiting its turn"} ·{" "}
                      {monthLabel(forecast.settlementDates[d.id] ?? null)} ·
                      releases {gbp(d.scheduledPence)}/month
                    </small>
                  </div>
                );
              })}
            </section>
          </div>
          <DebtChart
            data={data}
            forecast={forecast}
            historical={historical}
            plan={calculationPlan}
            patch={patch}
          />
          <section className="finance-panel">
            <div className="panel-title-row">
              <div>
                <span className="section-kicker">All accounts</span>
                <h3>Your household debts</h3>
              </div>
              <button
                className="soft-button"
                onClick={() =>
                  setEditor({
                    id: `new-${crypto.randomUUID()}`,
                    name: "",
                    balancePence: 0,
                    scheduledPence: 0,
                    status: "active",
                    details: debtDetailsSchema.parse({
                      balanceAsOf: new Date().toISOString().slice(0, 10),
                    }),
                  })
                }
              >
                <Plus size={16} /> Add debt
              </button>
            </div>
            {!data.debts.length && (
              <p>
                Add balances from your latest statements. No personal debts are
                created automatically.
              </p>
            )}
            <div className="df-accounts">
              {data.debts.map((d) => (
                <article key={d.id}>
                  <div>
                    <b>{d.name}</b>
                    <small>
                      {d.status} ·{" "}
                      {d.details.category === "family-loan"
                        ? "Family loan"
                        : d.details.category}{" "}
                      ·{" "}
                      {d.details.rateType === "unknown"
                        ? "Interest unconfirmed"
                        : `${d.details.annualRate}% ${d.details.rateType}`}
                    </small>
                  </div>
                  <strong>{gbp(d.balancePence)}</strong>
                  <small>{gbp(d.scheduledPence)}/month</small>
                  <div className="df-actions">
                    <button
                      className="soft-button"
                      onClick={() => setEditor(d)}
                    >
                      Edit details
                    </button>
                    <button
                      className="soft-button"
                      onClick={() => setPayment({ debt: d, kind: "scheduled" })}
                    >
                      Record activity
                    </button>
                  </div>
                </article>
              ))}
            </div>
          </section>
          <DebtSetupImport
            debts={data.debts}
            onReview={setEditor}
            onPlan={(p) => {
              setDraft(p);
              setTab("simulator");
            }}
          />
          <ForecastSchedule forecast={forecast} debts={data.debts} />
        </>
      )}
      {tab === "simulator" && (
        <>
          <DebtPlanControls
            data={data}
            draft={draft}
            patch={patch}
            budget={budget}
            ordered={ordered}
          />
          <div className="stat-grid">
            <Kpi
              title="Months saved vs active plan"
              value={
                baseline.cycles !== null && forecast.cycles !== null
                  ? String(baseline.cycles - forecast.cycles)
                  : "Not comparable"
              }
            />
            <Kpi
              title="Estimated interest"
              value={gbp(forecast.totalInterest)}
              note={`${gbp(baseline.totalInterest - forecast.totalInterest)} saved vs active plan`}
            />
            <Kpi
              title="Total repayments"
              value={gbp(forecast.totalRepayments)}
              note={`${gbp(forecast.totalFees)} estimated fees`}
            />
            <Kpi
              title="Monthly cash flow released"
              value={gbp(forecast.releasedCashFlow)}
              note="Available to redirect after debt freedom"
            />
          </div>
          <section className="finance-panel">
            <h3>Compare strategies</h3>
            <div className="df-comparison">
              {[forecast, comparison].map((f, i) => (
                <div key={i}>
                  <b>
                    {i === 0
                      ? strategies[draft.strategy]
                      : draft.strategy === "avalanche"
                        ? "Snowball"
                        : "Avalanche"}
                  </b>
                  <p>
                    {monthLabel(f.debtFreeDate)} · {gbp(f.totalInterest)}{" "}
                    interest · {gbp(f.totalRepayments)} repaid
                  </p>
                  <p>
                    {f.order
                      .map((id) => data.debts.find((d) => d.id === id)?.name)
                      .join(" → ")}
                  </p>
                </div>
              ))}
            </div>
            <p>
              Alternative interest difference:{" "}
              {gbp(comparison.totalInterest - forecast.totalInterest)}. Choose
              the approach that helps your household stay consistent.
            </p>
          </section>
          <ForecastSchedule forecast={forecast} debts={data.debts} />
        </>
      )}
      {tab === "history" && (
        <>
          <DebtChart
            data={data}
            forecast={forecast}
            historical={historical}
            plan={calculationPlan}
            patch={patch}
          />
          <section className="finance-panel">
            <h3>Actual milestones</h3>
            <p>
              Based on recorded balances and settlements, never on a forecast
              date.
            </p>
            <div className="df-milestones">
              {progress.milestones.map(([name, done]) => (
                <div key={name} className={done ? "df-success" : ""}>
                  {done ? <Check size={18} /> : <Flag size={18} />}
                  <span>
                    {name} ·{" "}
                    {done
                      ? `Achieved${achievedDates.find((m) => m.name === name)?.date ? " · " + new Date(achievedDates.find((m) => m.name === name)!.date + "T00:00:00Z").toLocaleDateString("en-GB") : ""}`
                      : "Ahead of you"}
                  </span>
                </div>
              ))}
            </div>
          </section>
          <section className="finance-panel">
            <h3>Repayment & balance history</h3>
            <p>
              Balance statements include activity up to their as-of date.
              Voiding corrects the debt ledger; the linked bank transaction
              stays in the budget and must be corrected there if it was itself
              erroneous.
            </p>
            {!data.entries.length && <p>No activity recorded yet.</p>}
            {data.entries.map((e) => (
              <article className="df-history" key={e.id}>
                <div>
                  <b>
                    {data.debts.find((d) => d.id === e.debtId)?.name} · {e.kind}
                  </b>
                  <small>
                    {new Date(e.date + "T00:00:00Z").toLocaleDateString(
                      "en-GB",
                    )}{" "}
                    · {e.note}
                  </small>
                  {e.transactionId && (
                    <small>Budget transaction: {e.transactionId}</small>
                  )}
                </div>
                <span>
                  {gbp(e.amountPence)}{" "}
                  {e.interestPence > 0 && `+ ${gbp(e.interestPence)} interest`}{" "}
                  {e.feesPence > 0 && `+ ${gbp(e.feesPence)} fees`}
                </span>
                {e.voidedAt ? (
                  <span>Voided</span>
                ) : (
                  !e.requestId.startsWith("opening-") && (
                    <button
                      disabled={busy}
                      className="soft-button"
                      onClick={() =>
                        run(
                          () => voidDebtEntry(e.id, data.revisions[e.debtId]),
                          "Entry voided and balance recalculated. Bank transaction retained.",
                        )
                      }
                    >
                      Void ledger entry
                    </button>
                  )
                )}
              </article>
            ))}
          </section>
          <section className="finance-panel">
            <h3>Saved plans & scenarios</h3>
            {data.snapshots.map((s) => (
              <div className="df-history" key={s.id}>
                <span>
                  {s.name} · {s.kind} ·{" "}
                  {new Date(s.createdAt).toLocaleDateString("en-GB")}
                </span>
                <button
                  className="soft-button"
                  onClick={() => {
                    const value = s.inputs as { plan: unknown };
                    setDraft(planSchema.parse(value.plan));
                    setTab("simulator");
                  }}
                >
                  Explore with current balances
                </button>
              </div>
            ))}
          </section>
        </>
      )}
      {tab === "roadmap" && (
        <FinancialRoadmap
          data={data}
          plan={draft}
          patch={patch}
          forecast={forecast}
          essentialPence={budget?.essentialPence ?? 0}
          run={run}
        />
      )}
      <section className="finance-panel df-save">
        <div>
          <h3>
            {changed ? "Keep this plan?" : "Make your starting point explicit"}
          </h3>
          <p>
            Saving a scenario keeps it separate. Adopting preserves a dated
            snapshot and updates the active plan. Hypothetical events remain
            labelled.
          </p>
        </div>
        <div className="df-actions">
          <button
            className="soft-button"
            disabled={busy}
            onClick={() => setDraft(data.plan)}
          >
            Reset to baseline
          </button>
          <button
            className="soft-button"
            disabled={busy}
            onClick={() =>
              run(
                () =>
                  saveDebtPlan(
                    draft,
                    `Scenario ${new Date().toLocaleDateString("en-GB")}`,
                    false,
                  ),
                "Scenario saved separately.",
              )
            }
          >
            Save scenario
          </button>
          <button
            className="primary-button"
            disabled={busy || !budget || !parsedDraft.success}
            onClick={() =>
              run(
                () =>
                  saveDebtPlan(
                    draft,
                    `Plan ${new Date().toLocaleDateString("en-GB")}`,
                    true,
                  ),
                "Active plan saved with a historical snapshot.",
              )
            }
          >
            {busy ? "Saving…" : "Adopt as active plan"}
          </button>
        </div>
      </section>
      <details className="finance-panel">
        <summary>Calculation assumptions</summary>
        {forecast.assumptions.map((a) => (
          <p key={a}>{a}</p>
        ))}
      </details>
      {children}
    </div>
  );
}
function Kpi({
  title,
  value,
  note,
}: {
  title: string;
  value: string;
  note?: string;
}) {
  return (
    <article className="metric-card mint">
      <span>{title}</span>
      <strong>{value}</strong>
      {note && <small>{note}</small>}
    </article>
  );
}
