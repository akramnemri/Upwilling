import { describe, expect, it } from "vitest";

import { MAX_MARKDOWN_BYTES, readMarkdown } from "./read-markdown";

const read = (body: BodyInit) => readMarkdown(new Response(body).body);

describe("readMarkdown", () => {
  it("accepts UTF-8 up to the limit", async () => {
    expect(await read("Été")).toEqual({ ok: true, text: "Été" });
    expect((await read("a".repeat(MAX_MARKDOWN_BYTES))).ok).toBe(true);
    expect(await readMarkdown(null)).toEqual({ ok: true, text: "" });
  });

  it("refuses the rest in French, and stops reading at the limit", async () => {
    expect(await read(new Uint8Array([0xe9, 0x74, 0xe9]))).toMatchObject({ ok: false });
    expect(await read("PK\0\0")).toMatchObject({ ok: false });
    let sent = 0;
    const endless = new ReadableStream<Uint8Array>({
      pull(controller) {
        sent += 1;
        controller.enqueue(new Uint8Array(10_000).fill(97));
      },
    });
    expect(await readMarkdown(endless)).toMatchObject({
      ok: false,
      problem: expect.stringContaining("100 Ko") as string,
    });
    expect(sent).toBeLessThan(20);
  });
});
