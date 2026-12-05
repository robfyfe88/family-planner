"use client";
import React from "react";
import { z } from "zod";
import {
  debtSchema,
  planSchema,
  gbp,
  type ForecastDebt,
  type RepaymentPlan,
} from "@/lib/debt-domain";
const setupSchema = z.object({
  debts: z.array(debtSchema).max(100),
  plan: planSchema.optional(),
});
export default function DebtSetupImport({
  debts,
  onReview,
  onPlan,
}: {
  debts: ForecastDebt[];
  onReview: (d: ForecastDebt) => void;
  onPlan: (p: RepaymentPlan) => void;
}) {
  const [setup, setSetup] = React.useState<z.infer<typeof setupSchema> | null>(
    null,
  );
  const [error, setError] = React.useState("");
  const normal = (v: string) => v.toLowerCase().replace(/[^a-z0-9]/g, "");
  return (
    <details className="finance-panel">
      <summary>Review an initial setup file</summary>
      <p>
        Load a local JSON setup to review proposed balances. Existing accounts
        are retained; matching names or lenders are flagged for reconciliation.
        Nothing saves automatically.
      </p>
      <label>
        Setup JSON file
        <input
          type="file"
          accept="application/json,.json"
          onChange={async (e) => {
            const file = e.target.files?.[0];
            if (!file) return;
            try {
              if (file.size > 1000000)
                throw new Error("Choose a file smaller than 1 MB.");
              setSetup(setupSchema.parse(JSON.parse(await file.text())));
              setError("");
            } catch (err) {
              setSetup(null);
              setError(
                err instanceof Error ? err.message : "Invalid setup file",
              );
            }
          }}
        />
      </label>
      {error && <p role="alert">{error}</p>}
      {setup && (
        <>
          {setup.debts.map((proposed) => {
            const match = debts.find(
              (d) =>
                normal(d.name) === normal(proposed.name) ||
                (proposed.details.lender &&
                  normal(d.details.lender || d.name).includes(
                    normal(proposed.details.lender),
                  )),
            );
            return (
              <article className="df-history" key={proposed.id}>
                <div>
                  <b>{proposed.name}</b>
                  <p>
                    Proposed {gbp(proposed.balancePence)} ·{" "}
                    {proposed.details.balanceAsOf} · {proposed.status}
                  </p>
                  {match && (
                    <p>
                      Existing account: {match.name} · {gbp(match.balancePence)}
                      . Keep the latest statement; this import does not
                      overwrite it.
                    </p>
                  )}
                </div>
                <button
                  className="soft-button"
                  onClick={() =>
                    onReview(
                      match ?? {
                        ...proposed,
                        id: `new-${crypto.randomUUID()}`,
                      },
                    )
                  }
                >
                  {match ? "Review existing account" : "Review new account"}
                </button>
              </article>
            );
          })}
          {setup.plan && (
            <button className="soft-button" onClick={() => onPlan(setup.plan!)}>
              Explore proposed plan as an unsaved scenario
            </button>
          )}
        </>
      )}
    </details>
  );
}
