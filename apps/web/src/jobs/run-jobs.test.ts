import { Writable } from "node:stream";

import { describe, expect, it } from "vitest";

import { createLogger } from "../lib/logger";
import { createJobRunner, type JobsRunner } from "./run-jobs";

function capturingLogger() {
  const lines: Record<string, unknown>[] = [];
  const destination = new Writable({
    write(chunk: Buffer, _encoding, done) {
      lines.push(JSON.parse(chunk.toString()) as Record<string, unknown>);
      done();
    },
  });
  return { logger: createLogger({ level: "info", destination }), lines };
}

const QUEUES = [{ name: "default", limit: 5 }];

const payloadRunning = (ran: number): JobsRunner => ({
  jobs: {
    run: () =>
      Promise.resolve({
        jobStatus: Object.fromEntries(Array.from({ length: ran }, (_, i) => [String(i), {}])),
        remainingJobsFromQueried: 0,
      }),
  },
});

describe("createJobRunner", () => {
  it("runs due jobs with the limit and logs a pass that did something", async () => {
    const { logger, lines } = capturingLogger();
    const limits: number[] = [];
    const payload: JobsRunner = {
      jobs: {
        run: async ({ queue, limit }) => {
          limits.push(limit);
          return payloadRunning(2).jobs.run({ queue, limit });
        },
      },
    };
    const run = createJobRunner({
      loadPayload: () => Promise.resolve(payload),
      logger,
      queues: QUEUES,
    });
    await run();
    expect(limits).toEqual([5]);
    expect(lines.map((line) => line.msg)).toEqual(["jobs: pass done"]);
    expect(lines[0]).toMatchObject({ ran: 2 });
  });

  it("stays quiet when there was nothing to do", async () => {
    const { logger, lines } = capturingLogger();
    const run = createJobRunner({
      loadPayload: () => Promise.resolve(payloadRunning(0)),
      logger,
      queues: QUEUES,
    });
    await run();
    expect(lines).toEqual([]);
  });

  it("never throws while the database is down, logs the outage once and its end", async () => {
    const { logger, lines } = capturingLogger();
    let up = false;
    const run = createJobRunner({
      loadPayload: () =>
        up
          ? Promise.resolve(payloadRunning(0))
          : Promise.reject(new Error("Error: cannot connect to Postgres")),
      logger,
      queues: QUEUES,
    });
    await run();
    await run();
    up = true;
    await run();
    expect(lines.map((line) => line.msg)).toEqual([
      "jobs: skipped, Payload or the database is unavailable",
      "jobs: Payload available again",
    ]);
  });

  it("logs the end of an outage only once a pass reaches the database again", async () => {
    // Payload is loaded once and kept, so loading succeeds while the database is down; running jobs fails.
    const { logger, lines } = capturingLogger();
    let up = false;
    const payload: JobsRunner = {
      jobs: {
        run: ({ queue, limit }) =>
          up
            ? payloadRunning(0).jobs.run({ queue, limit })
            : Promise.reject(new Error("connect ECONNREFUSED (synthetic)")),
      },
    };
    const run = createJobRunner({
      loadPayload: () => Promise.resolve(payload),
      logger,
      queues: QUEUES,
    });
    await run();
    await run();
    await run();
    up = true;
    await run();
    expect(lines.map((line) => line.msg)).toEqual([
      "jobs: skipped, Payload or the database is unavailable",
      "jobs: Payload available again",
    ]);
  });

  it("runs the queues in order, each with its own limit", async () => {
    const { logger } = capturingLogger();
    const calls: unknown[] = [];
    const payload: JobsRunner = {
      jobs: {
        run: (args) => {
          calls.push(args);
          return payloadRunning(0).jobs.run(args);
        },
      },
    };
    const queues = [
      { name: "first", limit: 3 },
      { name: "second", limit: 7 },
    ];
    await createJobRunner({ loadPayload: () => Promise.resolve(payload), logger, queues })();
    expect(calls).toEqual([
      { queue: "first", limit: 3 },
      { queue: "second", limit: 7 },
    ]);
  });

  it.each([
    [4, false],
    [5, true],
  ])("after %i jobs out of 5, more work left: %s", async (ran, expected) => {
    const { logger } = capturingLogger();
    const run = createJobRunner({
      loadPayload: () => Promise.resolve(payloadRunning(ran)),
      logger,
      queues: QUEUES,
    });
    expect(await run()).toBe(expected);
  });

  it("asks for no immediate pass while the database is down", async () => {
    const { logger } = capturingLogger();
    const run = createJobRunner({
      loadPayload: () => Promise.reject(new Error("connect ECONNREFUSED (synthetic)")),
      logger,
      queues: QUEUES,
    });
    expect(await run()).toBe(false);
  });
});
