"use server";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getHouseholdIdOrThrow } from "@/lib/household";
import {
  dateSchema,
  debtSchema,
  eligibleDebt,
  moneySchema,
  nextMonth,
  planSchema,
} from "@/lib/debt-domain";
import { orderForecastDebts } from "@/lib/debt-forecast";
import { toForecastDebt } from "@/lib/debt-record";
import {
  reconcileBalance,
  repaymentCapacity,
  reconciledDebtState,
} from "@/lib/debt-progress";
import { fetchBudgetRowsForMonth } from "./actions";

const json = (value: unknown) =>
  JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
const iso = (d: Date) => d.toISOString().slice(0, 10);
async function replay(tx: Prisma.TransactionClient, debtId: string) {
  const entries = await tx.debtEntry.findMany({ where: { debtId } });
  return reconcileBalance(
    entries.map((e) => ({
      ...e,
      date: iso(e.date),
      createdAt: e.createdAt.toISOString(),
    })),
  );
}
export async function fetchDebtWorkspace() {
  const householdId = await getHouseholdIdOrThrow();
  const [profile, records, snapshots, goals, buffer, categories] =
    await Promise.all([
      prisma.financialProfile.findUnique({ where: { householdId } }),
      prisma.debt.findMany({
        where: { householdId },
        include: {
          entries: { orderBy: [{ date: "desc" }, { createdAt: "desc" }] },
        },
        orderBy: { createdAt: "asc" },
      }),
      prisma.debtPlanSnapshot.findMany({
        where: { householdId },
        orderBy: { createdAt: "asc" },
      }),
      prisma.financialGoal.findMany({
        where: { householdId },
        orderBy: { createdAt: "asc" },
      }),
      prisma.savingsPot.findUnique({
        where: {
          householdId_name: { householdId, name: "Unforeseen costs buffer" },
        },
      }),
      prisma.budgetCategory.findMany({
        where: { householdId, flow: "expense" },
        select: { name: true },
      }),
    ]);
  const debts = records.map(toForecastDebt);
  const plan = planSchema.parse(
    profile?.repaymentPlan ?? {
      startMonth: nextMonth(new Date().toISOString().slice(0, 7)),
      strategy: profile?.debtStrategy ?? "snowball",
      extraPence: profile?.extraPaymentPence ?? 0,
      committedScheduledPence: debts
        .filter(eligibleDebt)
        .reduce(
          (s, d) => s + Math.max(d.scheduledPence, d.details.requiredPence),
          0,
        ),
    },
  );
  const budget = await fetchDebtBudget(
    plan.startMonth,
    plan.reservePence,
    plan.essentialCategories,
  );
  return {
    debts,
    plan,
    budget,
    categories: categories.map((c) => c.name),
    revisions: Object.fromEntries(records.map((d) => [d.id, d.revision])),
    entries: records.flatMap((d) =>
      d.entries.map((e) => ({
        ...e,
        date: iso(e.date),
        createdAt: e.createdAt.toISOString(),
        voidedAt: e.voidedAt?.toISOString() ?? null,
      })),
    ),
    snapshots: snapshots.map((s) => ({
      ...s,
      createdAt: s.createdAt.toISOString(),
    })),
    goals: goals.map((g) => ({
      ...g,
      targetDate: g.targetDate ? iso(g.targetDate) : null,
      createdAt: g.createdAt.toISOString(),
      updatedAt: g.updatedAt.toISOString(),
    })),
    buffer: buffer
      ? { target: buffer.targetPence ?? 0, balance: buffer.balancePence }
      : null,
  };
}
export async function fetchDebtBudget(
  month: string,
  reserve = 0,
  essentialCategories: string[] = [],
) {
  const householdId = await getHouseholdIdOrThrow();
  const start = planSchema.shape.startMonth.parse(month);
  const [y, m] = start.split("-").map(Number);
  // This application's pay cycle funds next month's bills from the previous month's pay.
  const [py, pm] = nextMonth(start, -1).split("-").map(Number);
  const [b, pay, records, buffer, pots] = await Promise.all([
    fetchBudgetRowsForMonth(y, m),
    fetchBudgetRowsForMonth(py, pm),
    prisma.debt.findMany({ where: { householdId } }),
    prisma.savingsPot.findUnique({
      where: {
        householdId_name: { householdId, name: "Unforeseen costs buffer" },
      },
    }),
    prisma.potMonthly.findMany({
      where: { householdId, year: y, month: m },
      include: { pot: true },
    }),
  ]);
  const sum = (rows: typeof b.expenses) =>
    rows.reduce((s, r) => s + Math.round(r.amount * 100), 0);
  const embeddedDebt = b.expenses.filter(
    (r) => r.categoryName === "Debt repayments",
  );
  const embeddedBuffer = b.expenses.filter(
    (r) => r.label.trim().toLowerCase() === "unforeseen monthly costs",
  );
  const scheduled = records
    .map(toForecastDebt)
    .filter(eligibleDebt)
    .reduce(
      (s, d) => s + Math.max(d.scheduledPence, d.details.requiredPence),
      0,
    );
  const commitments = pots
    .filter((p) => p.pot.name !== "Unforeseen costs buffer")
    .reduce((s, p) => s + p.amountPence, 0);
  const capacity = repaymentCapacity({
    income: sum(pay.incomes),
    expenses: sum(b.expenses),
    scheduled,
    debtAlreadyInExpenses: sum(embeddedDebt),
    bufferTarget: buffer?.targetPence ?? sum(embeddedBuffer),
    bufferBalance: buffer?.balancePence ?? 0,
    bufferAlreadyInExpenses: sum(embeddedBuffer),
    commitments,
    reserve,
  });
  return {
    ...capacity,
    income: sum(pay.incomes),
    scheduled,
    commitments,
    embeddedDebt: sum(embeddedDebt),
    hasEmbeddedDebt: embeddedDebt.length > 0,
    essentialPence: sum(
      b.expenses.filter((r) =>
        essentialCategories.includes(r.categoryName ?? ""),
      ),
    ),
    hasIncome: pay.incomes.length > 0,
    rows: b.expenses,
  };
}
export async function saveDebtRecord(raw: unknown, revision?: number) {
  const input = debtSchema.parse(raw);
  const householdId = await getHouseholdIdOrThrow();
  return prisma.$transaction(
    async (tx) => {
      const creating = input.id.startsWith("new-");
      const recordId = creating
        ? z.string().uuid().parse(input.id.slice(4))
        : input.id;
      const existing = await tx.debt.findFirst({
        where: { id: recordId, householdId },
      });
      if (existing && creating) return existing.id;
      if (
        creating &&
        (await tx.debt.findFirst({
          where: {
            householdId,
            name: { equals: input.name, mode: "insensitive" },
          },
        }))
      )
        throw new Error(
          "An account with this name already exists. Refresh and review its latest balance.",
        );
      if (existing && revision !== existing.revision)
        throw new Error("This debt changed. Refresh before saving.");
      if (!existing && !input.id.startsWith("new-"))
        throw new Error("Debt not found");
      if (existing && input.balancePence !== existing.balancePence)
        throw new Error("Use Update balance to reconcile a lender statement.");
      if (
        input.status === "settled" &&
        (!existing || existing.status !== "settled")
      )
        throw new Error("Use Record settlement to confirm clearance.");
      const data = {
        name: input.name,
        minimumPence: input.scheduledPence,
        aprBasisPoints: Math.round(input.details.annualRate * 100),
        status: input.status,
        details: json(input.details),
        promotionalEndDate: input.details.promotionalEnd
          ? new Date(input.details.promotionalEnd)
          : null,
      };
      if (existing) {
        const changed = await tx.debt.updateMany({
          where: { id: existing.id, householdId, revision },
          data: { ...data, revision: { increment: 1 } },
        });
        if (!changed.count)
          throw new Error("This debt changed. Refresh before saving.");
        return existing.id;
      }
      const created = await tx.debt.create({
        data: {
          ...data,
          id: recordId,
          householdId,
          balancePence: input.balancePence,
        },
      });
      await tx.debtEntry.create({
        data: {
          debtId: created.id,
          requestId: `opening-${created.id}`,
          kind: "balance",
          date: new Date(input.details.balanceAsOf),
          amountPence: input.balancePence,
          note: "Opening lender balance",
        },
      });
      return created.id;
    },
    { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
  );
}
const entrySchema = z.object({
  debtId: z.string(),
  requestId: z.string().uuid(),
  revision: z.number().int(),
  kind: z.enum([
    "scheduled",
    "additional",
    "lump-sum",
    "balance",
    "charges",
    "settlement",
  ]),
  date: dateSchema,
  amountPence: moneySchema,
  interestPence: moneySchema,
  feesPence: moneySchema,
  note: z.string().max(2000),
  transactionId: z.string().optional(),
});
export async function recordDebtEntry(raw: unknown) {
  const input = entrySchema.parse(raw);
  const householdId = await getHouseholdIdOrThrow();
  return prisma.$transaction(
    async (tx) => {
      const debt = await tx.debt.findFirst({
        where: { id: input.debtId, householdId },
      });
      if (!debt) throw new Error("Debt not found");
      const duplicate = await tx.debtEntry.findUnique({
        where: { requestId: input.requestId },
      });
      if (duplicate) {
        if (duplicate.debtId !== debt.id)
          throw new Error("Request already used");
        return { ok: true };
      }
      if (debt.revision !== input.revision)
        throw new Error("This debt changed. Refresh before recording.");
      const details = toForecastDebt(debt).details;
      if (!(await tx.debtEntry.count({ where: { debtId: debt.id } })))
        await tx.debtEntry.create({
          data: {
            debtId: debt.id,
            requestId: `opening-${debt.id}`,
            kind: "balance",
            date: new Date(details.balanceAsOf),
            amountPence: debt.balancePence,
            note: "Balance before ledger tracking",
          },
        });
      const currentBalance = await replay(tx, debt.id);
      if (input.kind !== "balance" && input.date <= currentBalance.anchorDate)
        throw new Error(
          "Payments must be after the balance as-of date. Use a balance reconciliation for activity already reflected in a statement.",
        );
      let transactionId = input.transactionId || null;
      const cash = !["balance", "charges"].includes(input.kind);
      if (
        !cash &&
        (input.interestPence || input.feesPence) &&
        input.kind === "balance"
      )
        throw new Error("Balance must already include all charges.");
      if (input.kind === "charges" && input.amountPence !== 0)
        throw new Error("Use the interest and fees fields for charges.");
      if (cash && input.amountPence <= 0)
        throw new Error("Enter the actual payment amount.");
      if (cash && transactionId) {
        const t = await tx.transaction.findFirst({
          where: { id: transactionId, householdId, flow: "expense" },
        });
        if (
          !t ||
          Math.abs(t.amountPence) !== input.amountPence ||
          iso(t.date) !== input.date
        )
          throw new Error(
            "Linked transaction must match the payment date and amount.",
          );
        if (await tx.debtEntry.findUnique({ where: { transactionId } }))
          throw new Error(
            "This transaction is already linked to a debt payment.",
          );
      } else if (cash) {
        const candidate = await tx.transaction.findFirst({
          where: {
            householdId,
            flow: "expense",
            date: new Date(input.date),
            amountPence: { in: [input.amountPence, -input.amountPence] },
          },
        });
        if (candidate)
          throw new Error(
            `A matching cash transaction exists. Link transaction ${candidate.id} instead of creating another outflow.`,
          );
        const category = await tx.budgetCategory.upsert({
          where: { householdId_name: { householdId, name: "Debt repayments" } },
          update: {},
          create: {
            householdId,
            name: "Debt repayments",
            group: "Debt",
            flow: "expense",
          },
        });
        transactionId = (
          await tx.transaction.create({
            data: {
              householdId,
              date: new Date(input.date),
              amountPence: -input.amountPence,
              flow: "expense",
              categoryId: category.id,
              description: `${debt.name}: ${input.kind}`,
            },
          })
        ).id;
      }
      const repeated = await tx.debtEntry.findFirst({
        where: {
          debtId: debt.id,
          kind: input.kind,
          date: new Date(input.date),
          amountPence: input.amountPence,
          interestPence: input.interestPence,
          feesPence: input.feesPence,
          voidedAt: null,
        },
      });
      if (repeated)
        throw new Error(
          "An identical entry already exists. Review history before recording another.",
        );
      const { revision: _, ...entry } = input;
      await tx.debtEntry.create({
        data: {
          ...entry,
          date: new Date(input.date),
          transactionId: cash ? transactionId : null,
        },
      });
      const balance = await replay(tx, debt.id);
      const nextState = reconciledDebtState(
        toForecastDebt(debt),
        balance.balancePence,
      );
      const changed = await tx.debt.updateMany({
        where: { id: debt.id, householdId, revision: input.revision },
        data: {
          balancePence: balance.balancePence,
          status: nextState.status,
          settledOn:
            balance.balancePence === 0
              ? new Date(balance.settledOn ?? input.date)
              : null,
          details: json({ ...nextState.details, balanceAsOf: balance.asOf }),
          revision: { increment: 1 },
        },
      });
      if (!changed.count)
        throw new Error("This debt changed. Refresh before recording.");
      return { ok: true };
    },
    { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
  );
}
export async function voidDebtEntry(id: string, revision: number) {
  const householdId = await getHouseholdIdOrThrow();
  return prisma.$transaction(
    async (tx) => {
      const entry = await tx.debtEntry.findFirst({
        where: { id, debt: { householdId } },
        include: { debt: true },
      });
      if (!entry || entry.debt.revision !== revision)
        throw new Error("Entry changed or not found. Refresh first.");
      if (entry.requestId.startsWith("opening-"))
        throw new Error(
          "Reconcile a new balance instead of removing the opening balance.",
        );
      await tx.debtEntry.update({
        where: { id },
        data: { voidedAt: new Date() },
      });
      // Preserve the bank transaction: void only its effect on this debt. It remains linked to prevent reuse.
      const balance = await replay(tx, entry.debtId);
      const nextState = reconciledDebtState(
        toForecastDebt(entry.debt),
        balance.balancePence,
      );
      const changed = await tx.debt.updateMany({
        where: { id: entry.debtId, householdId, revision },
        data: {
          balancePence: balance.balancePence,
          status: nextState.status,
          settledOn: balance.settledOn ? new Date(balance.settledOn) : null,
          details: json({
            ...nextState.details,
            balanceAsOf: balance.asOf,
          }),
          revision: { increment: 1 },
        },
      });
      if (!changed.count) throw new Error("This debt changed. Refresh first.");
    },
    { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
  );
}
export async function saveDebtPlan(raw: unknown, name: string, adopt: boolean) {
  const householdId = await getHouseholdIdOrThrow();
  const plan = planSchema.parse(raw);
  const budget = await fetchDebtBudget(
    plan.startMonth,
    plan.reservePence,
    plan.essentialCategories,
  );
  const title = z.string().trim().min(1).max(200).parse(name);
  return prisma.$transaction(async (tx) => {
    const debts = (await tx.debt.findMany({ where: { householdId } })).map(
      toForecastDebt,
    );
    const existing = await tx.financialProfile.findUnique({
      where: { householdId },
    });
    const current = existing?.repaymentPlan
      ? planSchema.parse(existing.repaymentPlan)
      : null;
    const committed = Math.max(
      plan.committedScheduledPence,
      current?.committedScheduledPence ?? 0,
      debts
        .filter(eligibleDebt)
        .reduce(
          (s, d) => s + Math.max(d.scheduledPence, d.details.requiredPence),
          0,
        ),
    );
    const saved = {
      ...plan,
      committedScheduledPence: committed,
      snowballOrder: plan.snowballOrder.length
        ? plan.snowballOrder
        : orderForecastDebts(debts.filter(eligibleDebt), {
            ...plan,
            strategy: "snowball",
          }).map((d) => d.id),
    };
    const data = adopt
      ? {
          repaymentPlan: json(saved),
          debtStrategy: saved.strategy,
          extraPaymentPence: saved.extraPence,
        }
      : {};
    await tx.financialProfile.upsert({
      where: { householdId },
      update: data,
      create: { householdId, ...data },
    });
    await tx.debtPlanSnapshot.create({
      data: {
        householdId,
        name: title,
        kind: adopt ? "baseline" : "scenario",
        inputs: json({ plan: saved, debts, surplus: budget.surplus }),
      },
    });
    return { ok: true };
  });
}
