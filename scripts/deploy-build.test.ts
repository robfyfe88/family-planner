import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { deploymentCommands, runDeployment } from "./deploy-build.mjs";

function runner(failAt = -1) {
  const calls: string[][] = [];
  const run = ((_node: string, args: string[]) => {
    assert.ok(existsSync(args[0]), "Use installed CLI entry points");
    calls.push(args.slice(1));
    return { status: calls.length === failAt ? 1 : 0, signal: null };
  }) as typeof spawnSync;
  return { calls, run };
}

test("Production deployment generates Prisma, migrates, then builds Next", () => {
  const { calls, run } = runner();
  assert.equal(
    runDeployment({
      environment: {
        NODE_ENV: "production",
        VERCEL_ENV: "production",
        DATABASE_URL: "postgresql://test.invalid/example",
      },
      run,
    }),
    0,
  );
  assert.deepEqual(calls, [["generate"], ["migrate", "deploy"], ["build"]]);
});
test("Migration failure prevents building the new deployment", () => {
  const { calls, run } = runner(2);
  assert.equal(
    runDeployment({
      environment: {
        NODE_ENV: "production",
        VERCEL_ENV: "production",
        DATABASE_URL: "postgresql://test.invalid/example",
      },
      run,
    }),
    1,
  );
  assert.deepEqual(calls, [["generate"], ["migrate", "deploy"]]);
});
test("Preview and development deployments never migrate the shared database", () => {
  for (const env of ["preview", "development"]) {
    assert.deepEqual(deploymentCommands(env), [
      ["prisma", "generate"],
      ["next", "build"],
    ]);
  }
});
test("Missing production database configuration fails before running commands", () => {
  const { calls, run } = runner();
  assert.equal(
    runDeployment({
      environment: { NODE_ENV: "production", VERCEL_ENV: "production" },
      run,
    }),
    1,
  );
  assert.deepEqual(calls, []);
});
