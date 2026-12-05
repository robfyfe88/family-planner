import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

/** Vercel previews may share a connection with production; never migrate them. */
export function deploymentCommands(environment) {
  const commands = [["prisma", "generate"]];
  if (environment !== "preview" && environment !== "development") {
    commands.push(["prisma", "migrate", "deploy"]);
  }
  commands.push(["next", "build"]);
  return commands;
}

export function runDeployment({
  environment = process.env,
  run = spawnSync,
} = {}) {
  const commands = deploymentCommands(environment.VERCEL_ENV);
  if (
    commands.some((command) => command.includes("migrate")) &&
    !environment.DATABASE_URL
  ) {
    console.error(
      "Production deployment requires DATABASE_URL. Configure it in Vercel's Production environment before redeploying.",
    );
    return 1;
  }
  for (const [tool, ...args] of commands) {
    console.log(`Deployment: ${tool} ${args.join(" ")}`);
    const cli =
      tool === "prisma"
        ? "../node_modules/prisma/build/index.js"
        : "../node_modules/next/dist/bin/next";
    const result = run(
      process.execPath,
      [fileURLToPath(new URL(cli, import.meta.url)), ...args],
      {
        stdio: "inherit",
        env: environment,
      },
    );
    if (result.error || result.signal || result.status !== 0) {
      console.error(
        `Deployment stopped: ${tool} ${args.join(" ")} failed. No subsequent build step was run.`,
      );
      return result.status || 1;
    }
  }
  return 0;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  process.exitCode = runDeployment();
}
