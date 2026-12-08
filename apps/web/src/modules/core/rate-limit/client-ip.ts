import { isIP } from "node:net";

/**
 * The header our Caddy sets to the visitor's address (`{client_ip}`, Task 3.4d). Caddy overwrites whatever a client
 * sends under this name, and the app containers publish no port, so the value always comes from Caddy. In
 * production Caddy trusts Cloudflare's ranges only and takes the address from `CF-Connecting-IP`. On recette
 * (Tailscale Funnel) every visitor shares the Funnel's address (plan D4). `X-Forwarded-For` is not used: Caddy
 * appends the peer (Cloudflare's edge) to it, so its last entry is never the visitor.
 */
export const CLIENT_IP_HEADER = "x-real-ip";

/** Subject used when the address is missing or malformed (local runs): one shared bucket. */
export const UNKNOWN_CLIENT = "unknown";

export function clientIp(headers: Pick<Headers, "get">): string {
  const value = headers.get(CLIENT_IP_HEADER)?.trim() ?? "";
  return isIP(value) === 0 ? UNKNOWN_CLIENT : value;
}
