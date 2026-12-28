/**
 * Stripe simulator (ADR-011 update, D1): stands in for Stripe until the two real accounts exist, as Mailpit stands in
 * for Brevo. `pnpm stripe:simulator` from apps/web, with the Stripe variables of `.env.example`.
 *
 * It answers the calls the application makes (open, read and close a Checkout session), shows a payment page where the
 * tester chooses what happens, and sends webhooks signed like Stripe's. No money, no real card, no Stripe account.
 * It refuses any parameter it does not simulate rather than ignoring it. Run by Node directly (type stripping), so
 * it imports nothing from src/. It listens on this machine only.
 */
import { randomUUID } from "node:crypto";
import {
  createServer,
  request as httpRequest,
  type IncomingMessage,
  type ServerResponse,
} from "node:http";
import type { AddressInfo } from "node:net";

import Stripe from "stripe";

export type SimulatedAccount = {
  site: string;
  secretKey: string;
  webhookSecret: string;
};

export type SimulatorOptions = {
  accounts: SimulatedAccount[];
  /** 0 = any free port. */
  port: number;
  /** Where webhooks go, and the host name the application expects them on. */
  webhook: { origin: string; host: string };
  /** Time between « payment started » and its result, for a delayed payment. */
  delayMs?: number;
  /** Time before a refused webhook is sent again. */
  retryMs?: number;
  log?: (message: string) => void;
};

type SessionStatus = "open" | "complete" | "expired";
type Session = {
  id: string;
  account: SimulatedAccount;
  status: SessionStatus;
  paymentStatus: "paid" | "unpaid";
  amountTotal: number;
  currency: string;
  lines: { name: string; quantity: number; unitAmount: number }[];
  customerEmail: string | null;
  clientReferenceId: string | null;
  metadata: Record<string, string>;
  successUrl: string;
  cancelUrl: string;
  createdAt: number;
  expiresAt: number;
  cardOnly: boolean;
  message: string | null;
};

const ACTIONS = {
  pay: "Payer",
  "pay-twice": "Payer (événement envoyé deux fois)",
  decline: "Carte refusée",
  "delayed-ok": "Paiement différé, puis accepté",
  "delayed-ko": "Paiement différé, puis refusé",
  abandon: "Abandonner",
} as const;
type Action = keyof typeof ACTIONS;
/** What a page that only takes cards cannot do. */
const DELAYED: ReadonlySet<string> = new Set<Action>(["delayed-ok", "delayed-ko"]);
const isAction = (value: string | null): value is Action =>
  value !== null && Object.hasOwn(ACTIONS, value);

const MAX_BODY_BYTES = 100_000;
const WEBHOOK_ATTEMPTS = 3;
const SESSION_SECONDS = 24 * 60 * 60;
const MIN_SESSION_SECONDS = 30 * 60;

class SimulatorError extends Error {
  readonly status: number;
  readonly type: string;
  constructor(status: number, type: string, message: string) {
    super(message);
    this.status = status;
    this.type = type;
  }
}
const badParameter = (message: string) => new SimulatorError(400, "invalid_request_error", message);

// ---------------------------------------------------------------- reading a « create session » call

const SIMPLE_PARAMETERS = new Set([
  "mode",
  "locale",
  "customer_email",
  "client_reference_id",
  "success_url",
  "cancel_url",
  "expires_at",
  "allowed_payment_method_types[0]",
]);
const METADATA = /^metadata\[([^\]]+)\]$/;
const LINE =
  /^line_items\[(\d+)\]\[(quantity|price_data\]\[(?:currency|unit_amount|product_data\]\[name))\]$/;

function requiredText(params: URLSearchParams, name: string): string {
  const value = params.get(name);
  if (value === null || value === "") {
    throw badParameter(`Missing required param: ${name}.`);
  }
  return value;
}

function requiredInteger(params: URLSearchParams, name: string, minimum: number): number {
  const value = requiredText(params, name);
  if (!/^\d+$/.test(value) || Number(value) < minimum) {
    throw badParameter(`Invalid integer: ${name}`);
  }
  return Number(value);
}

function requiredUrl(params: URLSearchParams, name: string): string {
  const value = requiredText(params, name);
  if (!URL.canParse(value) || !/^https?:$/.test(new URL(value).protocol)) {
    throw badParameter(`Not a valid URL: ${name}`);
  }
  return value;
}

function newSession(account: SimulatedAccount, params: URLSearchParams): Session {
  const metadata: Record<string, string> = {};
  const lineNumbers = new Set<string>();
  for (const [name, value] of params) {
    const metadataKey = METADATA.exec(name)?.[1];
    const lineNumber = LINE.exec(name)?.[1];
    if (metadataKey !== undefined) {
      metadata[metadataKey] = value;
    } else if (lineNumber !== undefined) {
      lineNumbers.add(lineNumber);
    } else if (!SIMPLE_PARAMETERS.has(name) && !name.startsWith("payment_intent_data[metadata][")) {
      throw badParameter(`The simulator does not know this parameter: ${name}`);
    }
  }
  if (params.get("mode") !== "payment") {
    throw badParameter("The simulator only knows mode=payment.");
  }
  const onlyMethod = params.get("allowed_payment_method_types[0]");
  if (onlyMethod !== null && onlyMethod !== "card") {
    throw badParameter("The simulator only knows allowed_payment_method_types=card.");
  }
  if (lineNumbers.size === 0) {
    throw badParameter("Missing required param: line_items.");
  }
  const currencies = new Set<string>();
  const lines = [...lineNumbers].map((number) => {
    const line = `line_items[${number}]`;
    currencies.add(requiredText(params, `${line}[price_data][currency]`));
    return {
      name: requiredText(params, `${line}[price_data][product_data][name]`),
      quantity: requiredInteger(params, `${line}[quantity]`, 1),
      unitAmount: requiredInteger(params, `${line}[price_data][unit_amount]`, 0),
    };
  });
  const [currency = "", ...others] = currencies;
  if (others.length > 0) {
    throw badParameter("All line items must have the same currency.");
  }
  const createdAt = Math.floor(Date.now() / 1000);
  const expiresAt = params.has("expires_at")
    ? requiredInteger(params, "expires_at", 0)
    : createdAt + SESSION_SECONDS;
  if (expiresAt < createdAt + MIN_SESSION_SECONDS || expiresAt > createdAt + SESSION_SECONDS) {
    throw badParameter("expires_at must be between 30 minutes and 24 hours from now.");
  }
  return {
    id: `cs_test_sim${randomUUID().replaceAll("-", "")}`,
    account,
    status: "open",
    paymentStatus: "unpaid",
    amountTotal: lines.reduce((sum, line) => sum + line.quantity * line.unitAmount, 0),
    currency,
    lines,
    customerEmail: params.get("customer_email"),
    clientReferenceId: params.get("client_reference_id"),
    metadata,
    successUrl: requiredUrl(params, "success_url"),
    cancelUrl: requiredUrl(params, "cancel_url"),
    createdAt,
    expiresAt,
    cardOnly: onlyMethod === "card",
    message: null,
  };
}

// ---------------------------------------------------------------- the payment page

const escapeHtml = (text: string) =>
  text.replace(/[&<>"']/g, (character) => `&#${String(character.charCodeAt(0))};`);

function money(cents: number, currency: string): string {
  return new Intl.NumberFormat("fr-FR", { style: "currency", currency }).format(cents / 100);
}

function paymentPage(session: Session): string {
  const lines = session.lines
    .map(
      (line) =>
        `<li>${escapeHtml(line.name)} — ${String(line.quantity)} × ${money(line.unitAmount, session.currency)}</li>`,
    )
    .join("");
  const actions =
    session.status === "open"
      ? Object.entries(ACTIONS)
          .filter(([value]) => !(session.cardOnly && DELAYED.has(value)))
          .map(
            ([value, label]) => `<p><button name="action" value="${value}">${label}</button></p>`,
          )
          .join("")
      : "<p>Cette page de paiement n’est plus utilisable.</p>";
  return `<!doctype html>
<html lang="fr">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Simulateur de paiement</title></head>
<body>
<main>
<h1>Simulateur de paiement</h1>
<p><strong>Aucun argent ne circule.</strong> Choisissez ce que Stripe doit répondre au site « ${escapeHtml(session.account.site)} ».</p>
<ul>${lines}</ul>
<p>Total : <strong>${money(session.amountTotal, session.currency)}</strong></p>
${session.message === null ? "" : `<p role="alert">${escapeHtml(session.message)}</p>`}
<form method="post">${actions}</form>
</main>
</body>
</html>`;
}

// ---------------------------------------------------------------- the server

async function readBody(request: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) {
      throw new SimulatorError(413, "invalid_request_error", "Request too large.");
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString("utf8");
}

function send(response: ServerResponse, status: number, type: string, body: string): void {
  response.writeHead(status, { "content-type": type, "cache-control": "no-store" }).end(body);
}
const sendJson = (response: ServerResponse, status: number, body: unknown) => {
  send(response, status, "application/json", JSON.stringify(body));
};
const sendPage = (response: ServerResponse, session: Session) => {
  send(response, 200, "text/html; charset=utf-8", paymentPage(session));
};

export type StripeSimulator = {
  /** Its own address: the value of STRIPE_API_URL. */
  origin: string;
  /** Resolves once every webhook under way, delayed ones included, has been delivered or given up. */
  settled: () => Promise<void>;
  close: () => Promise<void>;
};

export async function startStripeSimulator(options: SimulatorOptions): Promise<StripeSimulator> {
  const { accounts, webhook, delayMs = 5_000, retryMs = 1_000, log = () => undefined } = options;
  const sessions = new Map<string, Session>();
  const answered = new Map<string, { parameters: string; session: Session }>();
  const underWay = new Set<Promise<void>>();
  let origin = "";

  const sessionObject = (session: Session) => ({
    id: session.id,
    object: "checkout.session",
    livemode: false,
    mode: "payment",
    status: session.status,
    payment_status: session.paymentStatus,
    amount_total: session.amountTotal,
    currency: session.currency,
    customer_email: session.customerEmail,
    client_reference_id: session.clientReferenceId,
    metadata: session.metadata,
    success_url: session.successUrl,
    cancel_url: session.cancelUrl,
    created: session.createdAt,
    expires_at: session.expiresAt,
    url: session.status === "open" ? `${origin}/pay/${session.id}` : null,
  });

  /** Sends one signed request and gives the answer's status. `node:http`, because fetch cannot set Host. */
  function post(account: SimulatedAccount, body: string): Promise<number> {
    const signature = Stripe.webhooks.generateTestHeaderString({
      payload: body,
      secret: account.webhookSecret,
    });
    return new Promise((resolve, reject) => {
      const outgoing = httpRequest(
        new URL(`/api/webhooks/stripe/${account.site}`, webhook.origin),
        {
          method: "POST",
          timeout: 30_000,
          headers: {
            host: webhook.host,
            "content-type": "application/json",
            "content-length": Buffer.byteLength(body),
            "stripe-signature": signature,
          },
        },
        (response) => {
          response.resume();
          response.on("end", () => {
            resolve(response.statusCode ?? 0);
          });
        },
      );
      outgoing.on("timeout", () => outgoing.destroy(new Error("no answer after 30 s")));
      outgoing.on("error", reject);
      outgoing.end(body);
    });
  }

  /** Delivers an event, again if it is refused, like Stripe (which keeps trying for three days). */
  async function deliver(session: Session, name: string, times = 1): Promise<void> {
    const event = {
      id: `evt_sim${randomUUID().replaceAll("-", "")}`,
      object: "event",
      type: `checkout.session.${name}`,
      livemode: false,
      created: Math.floor(Date.now() / 1000),
      data: { object: sessionObject(session) },
    };
    const body = JSON.stringify(event);
    for (let delivery = 0; delivery < times; delivery += 1) {
      for (let attempt = 1; attempt <= WEBHOOK_ATTEMPTS; attempt += 1) {
        const result = await post(session.account, body).catch((error: unknown) =>
          error instanceof Error ? error.message : String(error),
        );
        log(`${event.type} (${event.id}) -> ${session.account.site}: ${String(result)}`);
        if (typeof result === "number" && result >= 200 && result < 300) {
          break;
        }
        if (attempt === WEBHOOK_ATTEMPTS) {
          log(`${event.id} given up after ${String(WEBHOOK_ATTEMPTS)} attempts`);
        } else {
          await new Promise((resolve) => setTimeout(resolve, retryMs));
        }
      }
    }
  }

  /** Webhooks travel on their own, as with Stripe: the customer never waits for them. */
  function inBackground(work: () => Promise<void>): void {
    const running = work().finally(() => underWay.delete(running));
    underWay.add(running);
  }

  /** Reads a session, closing it first if its time is over. Stripe does that by itself; here, when somebody looks. */
  function findSession(id: string): Session | undefined {
    const session = sessions.get(id);
    if (session?.status === "open" && Date.now() / 1000 >= session.expiresAt) {
      session.status = "expired";
      inBackground(() => deliver(session, "expired"));
    }
    return session;
  }

  /** Applies the tester's choice; gives the address to send them to, or null to stay on the page. */
  function apply(session: Session, action: Action): string | null {
    if (action === "decline") {
      // As on Stripe's page: the customer may try again, and the site hears nothing.
      session.message = "Votre carte a été refusée. Essayez un autre moyen de paiement.";
      return null;
    }
    if (action === "abandon") {
      // Stripe sends this when the time of an unpaid page is over; here, at once.
      session.status = "expired";
      inBackground(() => deliver(session, "expired"));
      return session.cancelUrl;
    }
    session.status = "complete";
    if (action === "pay" || action === "pay-twice") {
      session.paymentStatus = "paid";
      inBackground(() => deliver(session, "completed", action === "pay-twice" ? 2 : 1));
    } else {
      inBackground(async () => {
        await deliver(session, "completed");
        await new Promise((resolve) => setTimeout(resolve, delayMs));
        if (action === "delayed-ok") {
          session.paymentStatus = "paid";
        }
        const result = action === "delayed-ok" ? "succeeded" : "failed";
        await deliver(session, `async_payment_${result}`);
      });
    }
    return session.successUrl.replaceAll("{CHECKOUT_SESSION_ID}", session.id);
  }

  function accountOf(request: IncomingMessage): SimulatedAccount {
    const key = /^Bearer (.+)$/.exec(request.headers.authorization ?? "")?.[1];
    const account = accounts.find(({ secretKey }) => secretKey === key);
    if (account === undefined) {
      throw new SimulatorError(401, "invalid_request_error", "Invalid API Key provided.");
    }
    return account;
  }

  function createSession(account: SimulatedAccount, body: string, key: string | undefined) {
    const known = key === undefined ? undefined : answered.get(`${account.site}:${key}`);
    if (known !== undefined) {
      if (known.parameters !== body) {
        throw new SimulatorError(
          400,
          "idempotency_error",
          "Keys for idempotent requests can only be used with the same parameters.",
        );
      }
      return known.session;
    }
    const session = newSession(account, new URLSearchParams(body));
    sessions.set(session.id, session);
    if (key !== undefined) {
      answered.set(`${account.site}:${key}`, { parameters: body, session });
    }
    log(`page opened for ${account.site}: ${origin}/pay/${session.id}`);
    return session;
  }

  async function handle(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const { pathname } = new URL(request.url ?? "/", "http://simulator");
    const route = `${request.method ?? ""} ${pathname}`;
    if (route === "POST /v1/checkout/sessions") {
      const account = accountOf(request);
      const key = request.headers["idempotency-key"];
      const session = createSession(
        account,
        await readBody(request),
        typeof key === "string" ? key : undefined,
      );
      sendJson(response, 200, sessionObject(session));
      return;
    }
    const closeId = /^POST \/v1\/checkout\/sessions\/(\w+)\/expire$/.exec(route)?.[1];
    if (closeId !== undefined) {
      const session = findSession(closeId);
      if (session === undefined || session.account !== accountOf(request)) {
        throw new SimulatorError(404, "invalid_request_error", "No such checkout.session.");
      }
      if (session.status !== "open") {
        throw badParameter(`Only an open session can be expired: this one is ${session.status}.`);
      }
      session.status = "expired";
      inBackground(() => deliver(session, "expired"));
      sendJson(response, 200, sessionObject(session));
      return;
    }
    const readId = /^GET \/v1\/checkout\/sessions\/(\w+)$/.exec(route)?.[1];
    if (readId !== undefined) {
      const session = findSession(readId);
      if (session === undefined || session.account !== accountOf(request)) {
        throw new SimulatorError(404, "invalid_request_error", "No such checkout.session.");
      }
      sendJson(response, 200, sessionObject(session));
      return;
    }
    const [, method, payId = ""] = /^(GET|POST) \/pay\/(\w+)$/.exec(route) ?? [];
    const session = findSession(payId);
    if (method === undefined || session === undefined) {
      throw new SimulatorError(404, "invalid_request_error", `Unknown address: ${route}`);
    }
    if (method === "POST") {
      const action = new URLSearchParams(await readBody(request)).get("action");
      if (!isAction(action) || (session.cardOnly && DELAYED.has(action))) {
        throw badParameter("Unknown action.");
      }
      const next = session.status === "open" ? apply(session, action) : null;
      if (next !== null) {
        response.writeHead(303, { location: next }).end();
        return;
      }
    }
    sendPage(response, session);
  }

  const server = createServer((request, response) => {
    handle(request, response).catch((error: unknown) => {
      const known =
        error instanceof SimulatorError
          ? error
          : new SimulatorError(500, "api_error", error instanceof Error ? error.message : "?");
      log(`${request.method ?? ""} refused (${String(known.status)}): ${known.message}`);
      sendJson(response, known.status, { error: { type: known.type, message: known.message } });
    });
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(options.port, "127.0.0.1", resolve);
  });
  origin = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`;

  return {
    origin,
    settled: async () => {
      while (underWay.size > 0) {
        await Promise.all(underWay);
      }
    },
    close: () =>
      new Promise((resolve, reject) => {
        server.close((error) => {
          if (error === undefined) {
            resolve();
          } else {
            reject(error);
          }
        });
        server.closeAllConnections();
      }),
  };
}

// ---------------------------------------------------------------- started from the command line

if (import.meta.main) {
  const { env } = process;
  if (env.DEPLOY_ENV !== "local") {
    throw new Error("stripe:simulator only runs with DEPLOY_ENV=local.");
  }
  const variable = (name: string): string => {
    const value = env[name];
    if (value === undefined || value === "") {
      throw new Error(`${name} is missing: see the Stripe section of .env.example.`);
    }
    return value;
  };
  const appPort = env.APP_PORT ?? "3000";
  const simulator = await startStripeSimulator({
    accounts: ["upwilling", "careerboost"].map((site) => ({
      site,
      secretKey: variable(`STRIPE_SECRET_KEY__${site.toUpperCase()}`),
      webhookSecret: variable(`STRIPE_WEBHOOK_SECRET__${site.toUpperCase()}`),
    })),
    port: Number(new URL(variable("STRIPE_API_URL")).port),
    webhook: { origin: `http://localhost:${appPort}`, host: `hooks.localhost:${appPort}` },
    log: (message) => process.stdout.write(`[stripe simulator] ${message}\n`),
  });
  process.stdout.write(`[stripe simulator] ready on ${simulator.origin}\n`);
}
