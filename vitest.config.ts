import { configDefaults, defineConfig } from "vitest/config";
import { evalEnv } from "./chat/evals/env";

const unit = ["**/*.integration.test.ts"];

export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: "node",
          environment: "node",
          include: ["scripts/ingest/**/*.test.ts", "chat/{agent,shared}/**/__tests__/**/*.test.ts", "chat/evals/**/__tests__/**/*.test.ts"],
          exclude: [...configDefaults.exclude, ...unit],
        },
      },
      {
        test: {
          name: "react",
          environment: "jsdom",
          setupFiles: ["chat/app/test-setup.ts"],
          include: ["chat/app/**/__tests__/**/*.test.{ts,tsx}"],
          exclude: [...configDefaults.exclude, ...unit],
        },
      },
      {
        test: {
          name: "integration",
          environment: "node",
          include: ["scripts/**/*.integration.test.ts"],
          globalSetup: ["scripts/ingest/__tests__/integration-setup.ts"],
        },
      },
      {
        test: {
          name: "evals",
          environment: "node",
          include: ["chat/evals/**/*.eval.ts"],
          env: evalEnv(),
          globalSetup: ["chat/evals/announce.ts"],
          testTimeout: 180_000,
          maxConcurrency: 4,
          sequence: { concurrent: true },
          silent: "passed-only",
        },
      },
    ],
  },
});
