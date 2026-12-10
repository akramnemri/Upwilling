import { createServer, type IncomingHttpHeaders, type Server } from "node:http";
import type { AddressInfo } from "node:net";

import { afterEach, describe, expect, it } from "vitest";

import { REVALIDATE_SECRET_HEADER } from "./secret";
import { sendRevalidation } from "./send";

type Received = {
  method: string | undefined;
  url: string | undefined;
  headers: IncomingHttpHeaders;
  body: string;
};

let server: Server | undefined;

/** A stand-in web container answering `status` (or never answering when `status` is null). */
async function stubContainer(
  status: number | null,
): Promise<{ baseUrl: string; received: Received[] }> {
  const received: Received[] = [];
  server = createServer((req, res) => {
    let body = "";
    req.on("data", (chunk: Buffer) => (body += chunk.toString()));
    req.on("end", () => {
      received.push({ method: req.method, url: req.url, headers: req.headers, body });
      if (status !== null) {
        res.writeHead(status).end("{}");
      }
    });
  });
  await new Promise<void>((resolve) => server?.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  return { baseUrl: `http://127.0.0.1:${String(port)}`, received };
}

afterEach(async () => {
  server?.closeAllConnections();
  await new Promise<void>((resolve) => server?.close(() => resolve()) ?? resolve());
  server = undefined;
});

const ARGS = { site: "careerboost", tags: ["careerboost:pages:*"], secret: "s3cret" } as const;

describe("sendRevalidation", () => {
  it("posts the tags under the container's service name, with the secret", async () => {
    const { baseUrl, received } = await stubContainer(200);
    await sendRevalidation({ ...ARGS, baseUrl });
    expect(received).toHaveLength(1);
    expect(received[0]).toMatchObject({
      method: "POST",
      url: "/api/internal/revalidate",
      body: JSON.stringify({ tags: ["careerboost:pages:*"] }),
    });
    expect(received[0]?.headers.host).toBe("web-careerboost:3000");
    expect(received[0]?.headers[REVALIDATE_SECRET_HEADER]).toBe("s3cret");
  });

  it("fails on a refusal, so the job is retried", async () => {
    const { baseUrl } = await stubContainer(401);
    await expect(sendRevalidation({ ...ARGS, baseUrl })).rejects.toThrow("HTTP 401");
  });

  it("fails when the container does not answer in time", async () => {
    const { baseUrl } = await stubContainer(null);
    await expect(sendRevalidation({ ...ARGS, baseUrl, timeoutMs: 100 })).rejects.toThrow(
      "timed out",
    );
  });

  it("fails when the container is down", async () => {
    await expect(sendRevalidation({ ...ARGS, baseUrl: "http://127.0.0.1:1" })).rejects.toThrow();
  });
});
