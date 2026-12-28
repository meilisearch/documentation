import { readConfig } from "../agent/config.js";
import { evalEnv } from "./env.js";

/** Prints the indexes this run scores. */
export default function announce(): void {
  const config = readConfig(evalEnv());
  process.stderr.write(
    `[chat-eval] meili ${config.meiliUrl ?? "(unset)"} docs ${config.docsIndex} routes ${config.routesIndex} changelog ${config.changelogIndex}\n`,
  );
}
