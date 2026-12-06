"use client";
import React from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import {
  debtSchema,
  gbp,
  type ForecastDebt,
  type DebtDetails,
} from "@/lib/debt-domain";

export function MoneyField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: number | undefined;
  onChange: (v: number) => void;
}) {
  return (
    <label>
      {label} (£)
      <input
        type="number"
        min="0"
        max="20000000"
        step="0.01"
        value={value === undefined ? "" : value / 100}
        onChange={(e) =>
          onChange(Math.max(0, Math.round(Number(e.target.value) * 100)))
        }
      />
    </label>
  );
}
export function DebtEditor({
  debt,
  serverError,
  busy,
  onClose,
  onSave,
}: {
  debt: ForecastDebt;
  serverError?: string;
  busy: boolean;
  onClose: () => void;
  onSave: (d: ForecastDebt) => void;
}) {
  const [form, setForm] = React.useState(debt);
  const [error, setError] = React.useState("");
  const isNew = debt.id.startsWith("new-");
  const details = (patch: Partial<DebtDetails>) =>
    setForm({ ...form, details: { ...form.details, ...patch } });
  return (
    <Dialog open onOpenChange={(v) => !v && !busy && onClose()}>
      <DialogContent className="df-dialog">
        <DialogHeader>
          <DialogTitle>{isNew ? "Add debt" : "Edit debt details"}</DialogTitle>
          <DialogDescription>
            Use the latest lender statement. Classify transactional cards,
            mortgages and disputed balances separately.
          </DialogDescription>
        </DialogHeader>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const result = debtSchema.safeParse(form);
            if (!result.success) {
              setError(result.error.issues.map((i) => i.message).join(". "));
              return;
            }
            onSave(result.data);
          }}
        >
          {(error || serverError) && (
            <p role="alert" className="df-warning df-error">
              {error || serverError}
            </p>
          )}
          <div className="df-fields">
            <label>
              Display name
              <input
                required
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
              />
            </label>
            <label>
              Lender
              <input
                value={form.details.lender}
                onChange={(e) => details({ lender: e.target.value })}
              />
            </label>
            <label>
              Category
              <select
                value={form.details.category}
                onChange={(e) =>
                  details({
                    category: e.target.value as DebtDetails["category"],
                  })
                }
              >
                <option value="consumer">Consumer debt</option>
                <option value="family-loan">Family loan</option>
                <option value="mortgage">
                  Residential mortgage (excluded)
                </option>
                <option value="transactional">
                  Transactional card (cleared monthly)
                </option>
                <option value="salary-sacrifice">
                  Salary sacrifice (already deducted)
                </option>
              </select>
            </label>
            <label>
              Status
              <select
                value={form.status}
                onChange={(e) =>
                  setForm({
                    ...form,
                    status: e.target.value as ForecastDebt["status"],
                  })
                }
              >
                {[
                  "active",
                  "disputed",
                  "excluded",
                  "archived",
                  ...(form.status === "settled" ? ["settled"] : []),
                ].map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Responsible household member
              <input
                value={form.details.responsibleMember}
                onChange={(e) => details({ responsibleMember: e.target.value })}
              />
            </label>
            <MoneyField
              label="Original balance"
              value={form.details.originalPence}
              onChange={(v) => details({ originalPence: v })}
            />
            {isNew ? (
              <>
                <MoneyField
                  label="Current outstanding balance"
                  value={form.balancePence}
                  onChange={(v) =>
                    setForm({
                      ...form,
                      balancePence: v,
                      details: {
                        ...form.details,
                        originalPence: Math.max(v, form.details.originalPence),
                      },
                    })
                  }
                />
                <label>
                  Balance as of
                  <input
                    required
                    type="date"
                    value={form.details.balanceAsOf}
                    onChange={(e) => details({ balanceAsOf: e.target.value })}
                  />
                </label>
              </>
            ) : (
              <p>
                Current balance {gbp(form.balancePence)}. Use Update balance to
                reconcile a new statement.
              </p>
            )}
            <MoneyField
              label="Scheduled monthly payment"
              value={form.scheduledPence}
              onChange={(v) => setForm({ ...form, scheduledPence: v })}
            />
            <MoneyField
              label="Minimum required payment"
              value={form.details.requiredPence}
              onChange={(v) => details({ requiredPence: v })}
            />
            <MoneyField
              label="Credit limit (optional)"
              value={form.details.creditLimitPence}
              onChange={(v) => details({ creditLimitPence: v })}
            />
            <label>
              Rate type
              <select
                value={form.details.rateType}
                onChange={(e) =>
                  details({
                    rateType: e.target.value as DebtDetails["rateType"],
                  })
                }
              >
                {[
                  ["unknown", "Unknown — provisional assumption"],
                  ["free", "Confirmed interest-free"],
                  ["nominal", "Nominal annual rate"],
                  ["effective", "Effective annual rate"],
                  ["apr", "APR estimate"],
                ].map(([id, label]) => (
                  <option key={id} value={id}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Annual rate (%)
              <input
                type="number"
                min="0"
                max="1000"
                step="0.001"
                value={form.details.annualRate}
                onChange={(e) =>
                  details({ annualRate: Number(e.target.value) })
                }
              />
            </label>
            <label>
              Provisional nominal rate for unknown interest (%)
              <input
                type="number"
                min="0"
                max="1000"
                step="0.001"
                value={form.details.provisionalRate}
                onChange={(e) =>
                  details({ provisionalRate: Number(e.target.value) })
                }
              />
            </label>
            <label>
              Payment due day
              <input
                type="number"
                min="1"
                max="31"
                value={form.details.dueDay ?? ""}
                onChange={(e) =>
                  details({
                    dueDay: e.target.value ? Number(e.target.value) : undefined,
                  })
                }
              />
            </label>
          </div>
          <details>
            <summary>Contract, settlement quote & overpayment rules</summary>
            <div className="df-fields">
              <label>
                Opening date
                <input
                  type="date"
                  value={form.details.openedOn ?? ""}
                  onChange={(e) =>
                    details({ openedOn: e.target.value || undefined })
                  }
                />
              </label>
              <label>
                Original term (months)
                <input
                  type="number"
                  min="1"
                  max="1200"
                  value={form.details.termMonths ?? ""}
                  onChange={(e) =>
                    details({
                      termMonths: e.target.value
                        ? Number(e.target.value)
                        : undefined,
                    })
                  }
                />
              </label>
              <label>
                Contractual completion date
                <input
                  type="date"
                  value={form.details.contractualEnd ?? ""}
                  onChange={(e) =>
                    details({ contractualEnd: e.target.value || undefined })
                  }
                />
              </label>
              <MoneyField
                label="Settlement quote (optional)"
                value={form.details.settlementPence}
                onChange={(v) => details({ settlementPence: v })}
              />
              <label>
                Quote expiry
                <input
                  type="date"
                  value={form.details.quoteExpires ?? ""}
                  onChange={(e) =>
                    details({ quoteExpires: e.target.value || undefined })
                  }
                />
              </label>
              <MoneyField
                label="Estimated settlement charge"
                value={form.details.settlementFeePence}
                onChange={(v) => details({ settlementFeePence: v })}
              />
              <label>
                Monthly overpayment cap (£; blank = unlimited)
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={
                    form.details.monthlyOverpaymentCapPence === undefined
                      ? ""
                      : form.details.monthlyOverpaymentCapPence / 100
                  }
                  onChange={(e) =>
                    details({
                      monthlyOverpaymentCapPence: e.target.value
                        ? Math.round(Number(e.target.value) * 100)
                        : undefined,
                    })
                  }
                />
              </label>
              <label>
                Promotional annual rate (%; optional)
                <input
                  type="number"
                  min="0"
                  max="1000"
                  step="0.001"
                  value={form.details.promotionalRate ?? ""}
                  onChange={(e) =>
                    details({
                      promotionalRate: e.target.value
                        ? Number(e.target.value)
                        : undefined,
                    })
                  }
                />
              </label>
              <label>
                Promotion expires
                <input
                  type="date"
                  value={form.details.promotionalEnd ?? ""}
                  onChange={(e) =>
                    details({ promotionalEnd: e.target.value || undefined })
                  }
                />
              </label>
              <label>
                Manual priority
                <input
                  type="number"
                  min="0"
                  max="10000"
                  value={form.details.priority}
                  onChange={(e) =>
                    details({ priority: Number(e.target.value) })
                  }
                />
              </label>
            </div>
            <div className="df-actions">
              <label>
                <input
                  type="checkbox"
                  checked={form.details.allowOverpayment}
                  onChange={(e) =>
                    details({ allowOverpayment: e.target.checked })
                  }
                />{" "}
                Overpayments allowed
              </label>
              <label>
                <input
                  type="checkbox"
                  checked={form.details.eligible}
                  onChange={(e) => details({ eligible: e.target.checked })}
                />{" "}
                Include this consumer debt or family loan in the repayment plan
              </label>
            </div>
            <label>
              Restrictions / settlement quote reference
              <textarea
                value={form.details.restrictions}
                onChange={(e) => details({ restrictions: e.target.value })}
              />
            </label>
            <h4>Scheduled payment changes</h4>
            {form.details.minimumChanges.map((c, i) => (
              <div className="df-fields" key={i}>
                <label>
                  Effective month
                  <input
                    type="month"
                    required
                    value={c.month}
                    onChange={(e) =>
                      details({
                        minimumChanges: form.details.minimumChanges.map(
                          (x, j) =>
                            i === j ? { ...x, month: e.target.value } : x,
                        ),
                      })
                    }
                  />
                </label>
                <MoneyField
                  label="New scheduled payment"
                  value={c.amountPence}
                  onChange={(v) =>
                    details({
                      minimumChanges: form.details.minimumChanges.map((x, j) =>
                        i === j ? { ...x, amountPence: v } : x,
                      ),
                    })
                  }
                />
                <button
                  type="button"
                  onClick={() =>
                    details({
                      minimumChanges: form.details.minimumChanges.filter(
                        (_, j) => i !== j,
                      ),
                    })
                  }
                >
                  Remove change
                </button>
              </div>
            ))}
            <button
              type="button"
              className="soft-button"
              onClick={() =>
                details({
                  minimumChanges: [
                    ...form.details.minimumChanges,
                    {
                      month: new Date().toISOString().slice(0, 7),
                      amountPence: form.scheduledPence,
                    },
                  ],
                })
              }
            >
              Add payment change
            </button>
          </details>
          <label>
            Notes
            <textarea
              value={form.details.notes}
              onChange={(e) => details({ notes: e.target.value })}
            />
          </label>
          <p>
            Transactional card purchases belong in the spending budget;
            repayments are transfers, not a second expense. Salary-sacrifice
            costs already deducted from net pay should not be added again.
          </p>
          <button className="primary-button" disabled={busy}>
            {busy ? "Saving…" : "Save debt details"}
          </button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
type EntryInput = {
  requestId: string;
  kind:
    | "scheduled"
    | "additional"
    | "lump-sum"
    | "balance"
    | "charges"
    | "settlement";
  date: string;
  amountPence: number;
  interestPence: number;
  feesPence: number;
  note: string;
  transactionId?: string;
};
export function PaymentEditor({
  debt,
  serverError,
  kind,
  busy,
  onClose,
  onSave,
}: {
  debt: ForecastDebt;
  serverError?: string;
  kind: EntryInput["kind"];
  busy: boolean;
  onClose: () => void;
  onSave: (e: EntryInput) => void;
}) {
  const [form, setForm] = React.useState<EntryInput>({
    requestId: crypto.randomUUID(),
    kind,
    date: new Date().toISOString().slice(0, 10),
    amountPence:
      kind === "balance"
        ? debt.balancePence
        : kind === "settlement"
          ? (debt.details.settlementPence ?? debt.balancePence)
          : debt.scheduledPence,
    interestPence: 0,
    feesPence: 0,
    note: "",
  });
  const [confirmed, setConfirmed] = React.useState(false);
  const patch = (p: Partial<EntryInput>) => setForm({ ...form, ...p });
  const quoteExpired =
    debt.details.quoteExpires && debt.details.quoteExpires < form.date;
  return (
    <Dialog open onOpenChange={(v) => !v && !busy && onClose()}>
      <DialogContent className="df-dialog">
        <DialogHeader>
          <DialogTitle>Record activity · {debt.name}</DialogTitle>
          <DialogDescription>
            Record actual lender activity. Forecast balances are never written
            to your accounts.
          </DialogDescription>
        </DialogHeader>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            onSave(form);
          }}
        >
          {serverError && (
            <p role="alert" className="df-warning df-error">
              {serverError}
            </p>
          )}
          <div className="df-fields">
            <label>
              Activity
              <select
                value={form.kind}
                onChange={(e) => {
                  patch({
                    kind: e.target.value as EntryInput["kind"],
                    amountPence:
                      e.target.value === "charges" ? 0 : form.amountPence,
                  });
                  setConfirmed(false);
                }}
              >
                {[
                  "scheduled",
                  "additional",
                  "lump-sum",
                  "balance",
                  "charges",
                  "settlement",
                ].map((k) => (
                  <option key={k} value={k}>
                    {k}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Date / statement as-of
              <input
                required
                type="date"
                value={form.date}
                onChange={(e) => patch({ date: e.target.value })}
              />
            </label>
            <MoneyField
              label={
                form.kind === "balance"
                  ? "Reported closing balance"
                  : "Actual payment (charges only: zero)"
              }
              value={form.amountPence}
              onChange={(v) => patch({ amountPence: v })}
            />
            {form.kind !== "balance" && (
              <>
                <MoneyField
                  label="Interest charged"
                  value={form.interestPence}
                  onChange={(v) => patch({ interestPence: v })}
                />
                <MoneyField
                  label="Fees charged"
                  value={form.feesPence}
                  onChange={(v) => patch({ feesPence: v })}
                />
              </>
            )}
            {!["balance", "charges"].includes(form.kind) && (
              <label>
                Existing budget transaction ID (optional)
                <input
                  value={form.transactionId ?? ""}
                  onChange={(e) =>
                    patch({ transactionId: e.target.value || undefined })
                  }
                />
              </label>
            )}
          </div>
          <label>
            Note / lender quote reference
            <textarea
              required={form.kind === "settlement"}
              value={form.note}
              onChange={(e) => patch({ note: e.target.value })}
            />
          </label>
          {form.kind === "balance" ? (
            <p>
              This replaces the balance through this date, including payments
              and charges already reflected in the statement. Later activity is
              replayed.
            </p>
          ) : (
            <p>
              Link an existing budget transaction to avoid another outflow.
              Otherwise one cash transaction is created for the payment. Charges
              do not create cash outflows.
            </p>
          )}
          {form.kind === "settlement" && (
            <div className="df-warning">
              <p>
                {quoteExpired
                  ? "The stored quote has expired. Obtain and record a current quote."
                  : "Use the lender’s confirmed settlement figure; this overrides the modelled balance."}
              </p>
              <label>
                <input
                  type="checkbox"
                  checked={confirmed}
                  onChange={(e) => setConfirmed(e.target.checked)}
                />{" "}
                I confirm this actual payment fully settled the account,
                including all charges.
              </label>
            </div>
          )}
          <button
            className="primary-button"
            disabled={busy || (form.kind === "settlement" && !confirmed)}
          >
            {busy ? "Saving…" : "Record actual activity"}
          </button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
