-- Additive: preserve existing balances, rates, preferences and household data.
ALTER TABLE "FinancialProfile" ALTER COLUMN "debtStrategy" SET DEFAULT 'snowball';
ALTER TABLE "FinancialProfile" ADD COLUMN "repaymentPlan" JSONB;
ALTER TABLE "Debt" ADD COLUMN "status" TEXT NOT NULL DEFAULT 'active',
  ADD COLUMN "details" JSONB,
  ADD COLUMN "settledOn" DATE,
  ADD COLUMN "revision" INTEGER NOT NULL DEFAULT 0;
CREATE TABLE "DebtEntry" (
  "id" TEXT NOT NULL,
  "debtId" TEXT NOT NULL,
  "requestId" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "date" DATE NOT NULL,
  "amountPence" INTEGER NOT NULL,
  "interestPence" INTEGER NOT NULL DEFAULT 0,
  "feesPence" INTEGER NOT NULL DEFAULT 0,
  "note" TEXT NOT NULL DEFAULT '',
  "transactionId" TEXT,
  "voidedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "DebtEntry_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "DebtEntry_debtId_fkey" FOREIGN KEY ("debtId") REFERENCES "Debt"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "DebtEntry_transactionId_fkey" FOREIGN KEY ("transactionId") REFERENCES "Transaction"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "DebtEntry_requestId_key" ON "DebtEntry"("requestId");
CREATE UNIQUE INDEX "DebtEntry_transactionId_key" ON "DebtEntry"("transactionId");
CREATE INDEX "DebtEntry_debtId_date_idx" ON "DebtEntry"("debtId", "date");
CREATE TABLE "DebtPlanSnapshot" (
  "id" TEXT NOT NULL,
  "householdId" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "inputs" JSONB NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "DebtPlanSnapshot_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "DebtPlanSnapshot_householdId_fkey" FOREIGN KEY ("householdId") REFERENCES "FinancialProfile"("householdId") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "DebtPlanSnapshot_householdId_createdAt_idx" ON "DebtPlanSnapshot"("householdId", "createdAt");
