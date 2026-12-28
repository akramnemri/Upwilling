import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { hasRefused, saveRefusal } from "./refusal";
import { createPageViewReporter } from "./report-page-view";

// The browser side without a browser: its storage, its referrer and its network are replaced.
const send = vi.fn<(url: string, init: RequestInit) => Promise<Response>>();
let stored: Map<string, string>;
let referrer = "";

beforeEach(() => {
  stored = new Map();
  referrer = "";
  send.mockReset();
  send.mockImplementation(() => Promise.resolve(new Response(null, { status: 204 })));
  vi.stubGlobal("fetch", send);
  vi.stubGlobal("document", {
    get referrer() {
      return referrer;
    },
  });
  vi.stubGlobal("window", {
    localStorage: {
      getItem: (key: string) => stored.get(key) ?? null,
      setItem: (key: string, value: string) => stored.set(key, value),
      removeItem: (key: string) => stored.delete(key),
    },
    dispatchEvent: () => true,
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const bodies = () => send.mock.calls.map(([, init]) => JSON.parse(init.body as string) as unknown);

describe("createPageViewReporter", () => {
  it("sends each page once, and the referrer's host with the first one only", () => {
    referrer = "https://annuaire.exemple.fr/liste?email=personne@example.test";
    const report = createPageViewReporter();
    for (const path of ["/", "/", "/contact", "/"]) {
      report(path);
    }
    expect(bodies()).toEqual([
      { path: "/", referrer: "annuaire.exemple.fr" },
      { path: "/contact" },
      { path: "/" },
    ]);
  });

  it("sends no cookie and writes nothing in the browser", () => {
    createPageViewReporter()("/");
    expect(send).toHaveBeenCalledWith(
      "/mesure",
      expect.objectContaining({ method: "POST", credentials: "omit", keepalive: true }),
    );
    expect(stored.size).toBe(0);
  });

  it("sends nothing from account and developer pages", () => {
    const report = createPageViewReporter();
    for (const path of ["/compte", "/compte/verification", "/dev/demo"]) {
      report(path);
    }
    expect(send).not.toHaveBeenCalled();
  });

  it("sends nothing after a refusal, also on a page already open, until it is taken back", () => {
    const report = createPageViewReporter();
    report("/");
    expect(saveRefusal(true)).toBe(true);
    report("/contact");
    expect(send).toHaveBeenCalledTimes(1);
    expect(saveRefusal(false)).toBe(true);
    expect(stored.size).toBe(0);
    report("/contact");
    expect(send).toHaveBeenCalledTimes(2);
  });

  it("sends nothing when the browser refuses access to its storage, and says the choice was not kept", () => {
    vi.stubGlobal("window", {
      get localStorage(): never {
        throw new Error("storage blocked (synthetic)");
      },
    });
    expect(hasRefused()).toBe(true);
    expect(saveRefusal(true)).toBe(false);
    createPageViewReporter()("/");
    expect(send).not.toHaveBeenCalled();
  });

  it("ignores a failed request", async () => {
    send.mockRejectedValue(new Error("network down (synthetic)"));
    expect(() => {
      createPageViewReporter()("/");
    }).not.toThrow();
    // An unhandled rejection would fail the run.
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
});
