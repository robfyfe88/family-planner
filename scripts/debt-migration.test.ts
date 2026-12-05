import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";

test("Additive debt migration preserves records and enforces payment uniqueness", async () => {
  const db = new PGlite();
  try {
    // Minimal pre-migration tables with the production column types/references.
    await db.exec(`
      CREATE TABLE "Household" ("id" TEXT PRIMARY KEY);
      CREATE TABLE "FinancialProfile" ("householdId" TEXT PRIMARY KEY REFERENCES "Household"("id"), "debtStrategy" TEXT NOT NULL DEFAULT 'avalanche');
      CREATE TABLE "Debt" ("id" TEXT PRIMARY KEY,"householdId" TEXT NOT NULL REFERENCES "Household"("id"),"balancePence" INTEGER NOT NULL);
      CREATE TABLE "Transaction" ("id" TEXT PRIMARY KEY);
      INSERT INTO "Household" VALUES ('h1'),('h2');
      INSERT INTO "FinancialProfile" VALUES ('h1','avalanche');
      INSERT INTO "Debt" VALUES ('d1','h1',12345);
      INSERT INTO "Transaction" VALUES ('t1');
    `);
    await db.exec(
      readFileSync(
        new URL(
          "../prisma/migrations/20261205130000_debt_freedom_roadmap/migration.sql",
          import.meta.url,
        ),
        "utf8",
      ),
    );
    assert.equal(
      (
        await db.query<{ balancePence: number }>(
          'SELECT "balancePence" FROM "Debt"',
        )
      ).rows[0].balancePence,
      12345,
    );
    assert.equal(
      (
        await db.query<{ debtStrategy: string }>(
          'SELECT "debtStrategy" FROM "FinancialProfile"',
        )
      ).rows[0].debtStrategy,
      "avalanche",
    );
    await db.exec(
      `INSERT INTO "FinancialProfile" ("householdId") VALUES ('h2');`,
    );
    assert.equal(
      (
        await db.query<{ debtStrategy: string }>(
          `SELECT "debtStrategy" FROM "FinancialProfile" WHERE "householdId"='h2'`,
        )
      ).rows[0].debtStrategy,
      "snowball",
    );
    const insert = `INSERT INTO "DebtEntry" ("id","debtId","requestId","kind","date","amountPence","transactionId") VALUES `;
    await db.exec(
      insert + `('e1','d1','r1','scheduled','2027-01-01',100,'t1')`,
    );
    await assert.rejects(
      () =>
        db.exec(insert + `('e2','d1','r1','scheduled','2027-01-01',100,NULL)`),
      /unique/,
    );
    await assert.rejects(
      () =>
        db.exec(insert + `('e2','d1','r2','scheduled','2027-01-01',100,'t1')`),
      /unique/,
    );
    await assert.rejects(
      () => db.exec(`DELETE FROM "Transaction" WHERE "id"='t1'`),
      /foreign key/,
    );
    await assert.rejects(
      () => db.exec(`DELETE FROM "Debt" WHERE "id"='d1'`),
      /foreign key/,
    );
    await assert.rejects(
      () =>
        db.exec(
          insert + `('e3','missing','r3','scheduled','2027-01-01',100,NULL)`,
        ),
      /foreign key/,
    );
  } finally {
    await db.close();
  }
});
