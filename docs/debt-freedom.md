# Debt Freedom implementation

## Repository review and plan

Kinfold uses Next.js 15 App Router, React 19, strict TypeScript, Tailwind 4 and custom finance CSS. FinanceHub is mounted inside FamilyToolsClient; its tabs already own Monthly plan, Debt freedom and Emergency savings. State is local React state refreshed through server actions. NextAuth sessions resolve household membership through `getHouseholdIdOrThrow`. PostgreSQL/Prisma stores money as integer pence. Existing budget lines support month overrides, recurring income, activities and a savings-pot rolling buffer. Transactions and savings goals already exist. Recharts is installed; no automated test runner configuration existed. Currency/date helpers are local to the finance components.

Existing debt forecasting was duplicated inside components, used floating-point balances, reordered the snowball monthly and excluded permanent 0% debts. The existing profile default was avalanche. Debt records lacked rate semantics, exclusion status and actual history. Existing emergency saving logic targeted one month of all commitments.

Implementation order: independent validated domain/forecast engine and regression tests; additive persistence and auditable actions; enhance the existing Debt Freedom tab with target, simulator, schedule and roadmap; integrate the shared engine with existing budget views; validate types, tests, migration and build.

## Implemented features

- Enhanced the existing Debt freedom tab, preserving the finance panels, colours, typography and monthly-plan navigation.
- Snowball (default for new profiles), avalanche, minimum-only and custom ordering. Existing strategy preferences are preserved by migration. Saved snowball order survives later balance updates; an explicit simulator action recalculates it.
- Current target, scheduled and additional payment breakdown, growing snowball queue, actual clearance progress, estimated interest, debt-free date and released cash flow.
- Editable debt contracts, rate semantics, promotional expiry, minimum-payment changes, overpayment restrictions/caps, settlement quotes and charges, exclusions, responsible member, notes and lifecycle status.
- Separate simulator drafts, confirmed/hypothetical net cash-flow events, one-off payments, strategy comparison, saved scenarios and explicit plan adoption.
- Dynamic forecast columns for payments, balances, principal or interest; mobile monthly cards; CSV export with spreadsheet-formula protection; accessible chart data table.
- Actual payment/charge/statement/settlement ledger; statement anchoring; correction by voiding; one linked cash transaction per payment; optimistic revision checks and serializable repayment transactions.
- Original adopted snapshot versus revised forecast and actual history. Actual milestone dates are derived from dated ledger records; incomplete histories are labelled rather than interpolated as facts.
- Seven Baby Steps, pausing and manual later-step progress, confirmed completion dates, protected starter fund, essential-category or custom full-fund target, optional Step 3b notes, editable savings goals and explicit future cash-flow redirection.
- Local setup-file review with existing-name/lender matching. Imported proposals do not overwrite records or automatically settle accounts.

## File map and architecture

| Area                                                            | Files                                                                                                                                                 |
| --------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| Domain validation, money/date display                           | `src/lib/debt-domain.ts`                                                                                                                              |
| Pure deterministic forecast and ordering                        | `src/lib/debt-forecast.ts`                                                                                                                            |
| Ledger reconciliation, affordability, Baby Steps and milestones | `src/lib/debt-progress.ts`                                                                                                                            |
| Existing-record conversion and legacy budget adapters           | `src/lib/debt-record.ts`, `src/lib/debt-plan.ts`                                                                                                      |
| Household-scoped persistence                                    | `src/app/app/budget/debt-actions.ts`                                                                                                                  |
| Existing budget integration and import deduplication            | `freedom-actions.ts`, `workspace-actions.ts`, `actions.ts` in the same directory                                                                      |
| Dashboard and focused UI modules                                | `DebtFreedom.tsx`, `DebtPlanControls.tsx`, `DebtCharts.tsx`, `DebtForms.tsx`, `DebtSetupImport.tsx`, `FinancialRoadmap.tsx` in `src/app/family-tools` |
| Existing finance screens                                        | `FinanceHub.tsx`, `ModernMonthlyPlan.tsx`                                                                                                             |
| Presentation                                                    | `src/app/globals.css`                                                                                                                                 |
| Persistence                                                     | `prisma/schema.prisma`, `prisma/migrations/20261205130000_debt_freedom_roadmap/migration.sql`                                                         |
| Tests                                                           | `src/lib/debt-forecast.test.ts`, `scripts/debt-migration.test.ts`                                                                                     |
| Commands/development tooling                                    | `package.json`, `package-lock.json`                                                                                                                   |

No new runtime dependencies were added. Tests use the existing `tsx` runner and Node's test/assert modules. PGlite is a development-only dependency for exercising the real additive SQL and database uniqueness/foreign-key constraints without a production database. The UI reuses Recharts and Radix Dialog. Contract and plan JSON are version-extensible, validated by Zod at server boundaries, and attached to existing household-owned records. Mortgage calculations remain outside the debt engine.

## Financial methodology and integrity

Persisted amounts, ledger entries and forecast allocations use integer pence. Interest is rounded per debt per monthly cycle; nominal rates divide by 12, effective rates use `(1+r)^(1/12)-1`, and APR uses an explicitly labelled effective-rate approximation. Unknown rates use a separately labelled provisional nominal assumption. Promotional rates apply through the expiry month; forecasts are monthly estimates, not lender payoff quotes.

Scheduled/required repayments are allocated before extra payments. Unused final payments move to the next eligible debt in the same month. A saved scheduled commitment remains in the budget after accounts settle. Percentage/all-surplus modes subtract released commitments before allocating the remaining surplus, avoiding counting that money twice. Minimum-only has no rollover or extra allocation. Negative scenario events or minimum increases that make scheduled repayments unaffordable stop the forecast rather than reducing contractual payments. Unsafe numerical growth also stops the forecast.

The budget uses the app's existing pay-cycle convention: the previous month's take-home income funds the selected month's expenses. Existing `Debt repayments` category entries are replaced by eligible recorded debt commitments once, and differences are shown. The rolling buffer replaces its legacy budget line with only the required top-up. Existing monthly pot allocations are treated as other commitments; the buffer pot is not deducted again. Salary sacrifice is excluded from debt forecasts and must already be reflected in take-home income.

A lender balance statement includes all activity through its as-of date. Reconciliation uses the latest non-voided statement and replays later ledger activity. A real settlement uses the actual payment and explicit confirmation; it can differ from the modelled balance. Payment transactions either link an existing same-household cash transaction with matching amount/date or create one cash outflow. Duplicate request IDs and cash-transaction links have database constraints. Importing a named debt payment already linked in the ledger skips another outflow; named transactional-card repayments are transfers. Unrecognised statement descriptions still require categorisation.

Voiding a ledger entry corrects its effect on debt balances and retains the underlying bank transaction and audit link. It does not assume that a real bank payment disappeared. Linked bank transactions cannot be deleted through the ordinary transaction-delete action.

## Migration and setup

1. Use the normal application's configured PostgreSQL connection and authentication settings. No live database connection was supplied in this workspace, and no live records were read, seeded or migrated.
2. Run `npm ci`, `npm run prisma:generate`, then `npx prisma migrate deploy` against the intended database. The migration adds columns/tables/indexes; it does not reset balances or replace existing strategy preferences. Back up production using your normal process.
3. Open the existing family money area → **Debt freedom**. Review existing balances/rates/classifications before adopting a plan. Legacy rates of zero are treated as **unknown**, not retrospectively confirmed interest-free agreements.
4. Optionally load the private setup JSON provided alongside this work using **Review an initial setup file**. That file and the original pasted financial brief are ignored by Git. Review each proposed account, reconcile matches against the newest statement and save explicitly. The imported plan remains an unsaved scenario until adopted.
5. Confirm any separately settled account before adopting the post-settlement baseline. All six reported accounts remain active in the private setup. Its reported monthly repayments therefore differ from the intended five-account baseline until settlement is actually confirmed; the app does not silently change payments.
6. Set confirmed net income, actual emergency savings, required interest/settlement assumptions and the house-moving savings target. Workplace pensions are not automatically stopped. Optional future pay changes remain hypothetical until explicitly classified and enabled.
7. Adopt the initial plan to preserve a historical comparison, and record subsequent lender statements/payments through the dashboard.

## Verification and practical limits

- All 22 automated financial and migration tests pass. They cover the requested baseline and all six repayment-cycle regressions, ordering, rate conversion, rounding, same-month rollover, partial payments, released-payment accumulation, exclusions, hypothetical events, lump sums, negative cash-flow events, promotional expiry, caps, minimum changes, horizon failures, safe numerical limits, statement reconciliation, settlement overrides, actual progress, Baby Steps, protected savings and rolling buffers.
- The baseline reaches debt freedom in 13 cycles with the expected individual clearance months. Interest, repayments, final payment and unused budget match the supplied regression within a few pence under per-account monthly rounding.
- Migration checks use PostgreSQL compiled to WASM (PGlite), starting from minimal pre-migration tables with production column types. They verify preservation of balances/preferences, the new default, duplicate-request/link rejection, and ledger reference protection. They are not a replacement for a deployment against the household's configured PostgreSQL server.
- TypeScript passes. Prisma's bundled WASM parser validates the schema. A native engine download was blocked by the environment's allowlist; the requested host change did not complete. A client was generated without its native engine solely for static/build verification. Run normal `prisma generate` in the deployment environment before serving database-backed requests.
- Desktop and 390px-mobile Playwright checks use the real UI components and CSS with synthetic data and mocked server actions. They cover overflow, scenario isolation/reset/save, validation, visible modal failures, Baby Steps, expandable schedules, adding debts and CSV downloads. They do not establish authenticated end-to-end persistence against a real account.
- The repository's existing `npm run lint` starts an interactive ESLint setup because it has no lint configuration. A focused temporary ESLint check of the changed TypeScript/React modules checks hook correctness and dependencies separately. Prettier checks the new modules; unrelated legacy files retain their formatting.
- A normal production build cannot download the existing Geist Google Fonts under this environment's network policy. A build with Next's test-only mocked font responses completes compilation, type validation, page generation and tracing. Production font source code remains unchanged; this is a conditional build result, not a claim that unrestricted production setup has been verified.

The live repayment-category mismatch cannot be reconciled without the actual database. Account matching on setup import uses normalised names/lenders; review similarly named accounts manually. Foreseen cash flow is an estimate and no transfers are executed. Ledger correction retains bank activity rather than silently rewriting it. Savings-target dates assume constant redirected contributions; detailed mortgage amortisation, payroll tax, property appreciation, LBTT, catchment verification and moving-cost modelling remain future work. Setup assumes a December statement date that must be confirmed; interest and settlement charges marked unknown remain provisional until lender details are supplied.

## Vercel production migration gate

`vercel.json` explicitly sets the build command to `npm run build:deploy`. That command generates Prisma Client, runs `prisma migrate deploy` for production, and only then builds Next.js. A missing production `DATABASE_URL` or failed migration stops the build. Vercel preview/development builds generate the client and compile without applying migrations, so preview deployments must use a database already at the required schema version if database-backed pages are exercised.

For the reported `P2022` / missing `Debt.status` error, deploy this build configuration to the same Vercel project with its existing Production `DATABASE_URL`. The pending `20261205130000_debt_freedom_roadmap` migration will add the column and the related plan/history structures. The build log must show a successful migration before Next.js starts. This configuration does not reset or seed household data. `npm run prisma:deploy` is also available for an explicit release step. The production database has not been accessed directly from this Codex workspace.

### Surplus alongside savings

Your plan now shows a selectable monthly payment breakdown: scheduled repayments,
recycled scheduled money, new surplus, event funding and total cash paid (including
settlement fees). Recycled money is attributed first in the engine's repayment
order, then new surplus, then positive event funding. Unused debt budget remains
unallocated.

The optional `split` mode uses linked debt/savings percentages. It reserves the
configured cash reserve and previously released scheduled payments before dividing
new surplus, with penny-conserving rounding. Existing fixed/percentage/all modes
retain their behaviour. Minimum-only plans can save the available surplus.
Savings are planned contributions, never automatic updates to recorded balances.
The same split calculation feeds the finance overview and monthly plan.

Existing savings commitments are still deducted before surplus is calculated.
To replace a fixed savings commitment, remove it in the monthly budget and then
adopt the split; retaining it makes the new savings additional. No commitments are
automatically removed. Future forecast months repeat the starting budget, with
configured events applied separately to debt payments; they do not fetch future
month budget overrides. These assumptions are stated beside the breakdown.

### Savings growth and family loans

The debt chart also projects savings using the surplus split's monthly contribution.
Set savings at the forecast start and the account's AER in Your plan (also available
in Actual progress). The starting amount defaults to recorded emergency/rainy-day savings;
a manual override is a forecast assumption and never changes actual saved balances.
Adopting the plan persists the starting override and rate in repaymentPlan JSON.
Older plans default to 0% interest. No database migration is needed.

The monthly rate is `(1 + AER / 100)^(1/12) - 1`. Interest on the opening balance is
rounded to pennies before the month-end contribution. The projection ends on the
consumer debt clearance month and shows starting savings, contributions and earned
interest separately. Incomplete debt forecasts are labelled as partial projections.
This assumes a constant rate, no tax or withdrawals, and excludes contributions
already in budget commitments and any unused debt allocation. It does not assume
post-clearance redirection. Extreme balances stop before losing penny precision.

Family loan is a distinct debt category included alongside consumer debt in the
repayment forecast, budget capacity, actual progress, milestones and Baby Steps.
Existing eligibility/status/overpayment controls still apply. Interest terms remain
editable, including explicitly interest-free loans; selecting the category does not
silently change contractual terms.
