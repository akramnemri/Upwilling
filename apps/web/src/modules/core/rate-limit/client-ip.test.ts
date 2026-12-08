import { describe, expect, it } from "vitest";

import { clientIp, UNKNOWN_CLIENT } from "./client-ip";

describe("clientIp", () => {
  it("reads the address Caddy sets, IPv4 or IPv6", () => {
    expect(clientIp(new Headers({ "x-real-ip": "203.0.113.7" }))).toBe("203.0.113.7");
    expect(clientIp(new Headers({ "x-real-ip": " 2001:db8::1 " }))).toBe("2001:db8::1");
  });

  it("ignores X-Forwarded-For and anything that is not an address", () => {
    expect(clientIp(new Headers({ "x-forwarded-for": "203.0.113.7" }))).toBe(UNKNOWN_CLIENT);
    expect(clientIp(new Headers({ "x-real-ip": "203.0.113.7, 198.51.100.1" }))).toBe(
      UNKNOWN_CLIENT,
    );
    expect(clientIp(new Headers({ "x-real-ip": "<script>" }))).toBe(UNKNOWN_CLIENT);
    expect(clientIp(new Headers())).toBe(UNKNOWN_CLIENT);
  });
});
