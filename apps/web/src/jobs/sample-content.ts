import { installConsoleScrubbing } from "../lib/console-scrubbing";
import { EnvValidationError, getEnv } from "../lib/env";
import { readSampleCommand } from "../sample-content/command";
import type { SampleReport } from "../sample-content/loader";

/**
 * Sample content for a demonstration of both sites, bundled into `dist/sample-content.mjs` with the real `sharp`
 * (scripts/bundle-entries.mjs). Local and recette only; runbook: docs/runbooks/sample-content.md.
 */
installConsoleScrubbing();

function print(report: SampleReport): void {
  for (const { label, result } of [...report.done, ...report.left]) {
    process.stdout.write(`- ${label} : ${result}\n`);
  }
  process.stdout.write(`\n${report.done.length} fait(s), ${report.left.length} laissé(s).\n`);
}

async function main(): Promise<void> {
  const command = readSampleCommand(process.argv.slice(2), getEnv().DEPLOY_ENV);
  if ("refusal" in command) {
    process.stderr.write(`${command.refusal}\n`);
    process.exitCode = 1;
    return;
  }
  const { drawImage, SAMPLE_IMAGES } = await import("../sample-content/images");
  if (command.action === "check-images") {
    // For CI, in the image itself: no database, only the drawing program.
    for (const name of SAMPLE_IMAGES) {
      const { size } = await drawImage(name);
      process.stdout.write(`${name}: ${size} bytes\n`);
    }
    return;
  }
  const [{ getPayload }, { default: config }, { SAMPLE_ITEMS }, loader] = await Promise.all([
    import("payload"),
    import("../payload.config"),
    import("../sample-content/items"),
    import("../sample-content/loader"),
  ]);
  const payload = await getPayload({ config });
  try {
    print(
      command.action === "add"
        ? await loader.addSampleContent(payload, SAMPLE_ITEMS, new Date())
        : await loader.removeSampleContent(payload, SAMPLE_ITEMS),
    );
  } finally {
    await payload.destroy();
  }
}

try {
  await main();
} catch (error) {
  if (!(error instanceof EnvValidationError)) {
    throw error;
  }
  process.stderr.write(`${error.message}\n`);
  process.exitCode = 1;
}
// Payload keeps timers alive after destroy(); its own CLI ends with process.exit for the same reason.
process.exit();
