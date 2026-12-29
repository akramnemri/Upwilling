import type { DeployEnv } from "../lib/env";

/** What was asked on the command line, or why it is refused. Free of Payload: decided before any connection. */
export type SampleCommand = { action: "add" | "remove" | "check-images" } | { refusal: string };

export const RECETTE_FLAG = "--confirm-recette";

const USAGE = `Usage: sample-content <add | remove | check-images> [${RECETTE_FLAG}]`;

/**
 * Never in production, whatever is typed: the content is invented. On recette, the flag says that the person knows
 * which site they are changing.
 */
export function readSampleCommand(args: readonly string[], deployEnv: DeployEnv): SampleCommand {
  const [action, ...flags] = args;
  if (deployEnv === "production") {
    return { refusal: "The sample content is never added to production." };
  }
  if (
    (action !== "add" && action !== "remove" && action !== "check-images") ||
    flags.some((flag) => flag !== RECETTE_FLAG)
  ) {
    return { refusal: USAGE };
  }
  if (deployEnv === "recette" && action !== "check-images" && !flags.includes(RECETTE_FLAG)) {
    return { refusal: `This changes both recette sites. Add ${RECETTE_FLAG} to confirm.` };
  }
  return { action };
}
