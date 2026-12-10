import { sql } from "@payloadcms/db-postgres";
import { createLocalReq, getPayload, logoutOperation, type Payload } from "payload";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { SEED_ADMIN, seed } from "../../scripts/seed-data";
import { LOGIN_MESSAGES, logIn } from "../../src/modules/core/accounts/login";
import {
  requestPasswordReset,
  resetPassword,
} from "../../src/modules/core/accounts/password-reset";
import { RATE_LIMITS } from "../../src/modules/core/rate-limit";
import { signUp } from "../../src/modules/core/accounts/sign-up";
import { verifyEmail } from "../../src/modules/core/accounts/verify-email";
import config from "../../src/payload.config";

// Public accounts (TR-02, Task 3.4b): the account services against a real database. The pages and the session
// cookie (next/headers) are covered by the e2e journey; here the token Payload issues stands in for the cookie.
let payload: Payload;

const SITE = { tenant: "careerboost", url: "http://careerboost.localhost:3000" } as const;
const PASSWORD = "une phrase de passe synthétique";
let counter = 0;
/** A fresh synthetic address per test. */
const newEmail = () => `compte-${(counter += 1)}@example.test`;

beforeAll(async () => {
  payload = await getPayload({ config });
  await payload.db.migrateFresh({ forceAcceptWarning: true });
  await seed(payload);
  // The seed's pages and settings queue cache revalidations (Task 3.5b): start from an empty queue.
  await payload.delete({ collection: "payload-jobs", where: {}, overrideAccess: true });
}, 120_000);

afterEach(async () => {
  vi.restoreAllMocks();
  await payload.delete({ collection: "payload-jobs", where: {}, overrideAccess: true });
  await clearRateLimits();
});

async function clearRateLimits(): Promise<void> {
  await (
    payload.db as unknown as { drizzle: { execute: (query: unknown) => Promise<unknown> } }
  ).drizzle.execute(sql`DELETE FROM "rate_limits"`);
}

afterAll(async () => {
  await payload.destroy();
});

type QueuedEmail = { to: string; template: string; site: string; url: string | null };

async function queuedEmails(): Promise<QueuedEmail[]> {
  const { docs } = await payload.find({
    collection: "payload-jobs",
    depth: 0,
    overrideAccess: true,
    limit: 20,
    // Oldest first, so `.at(-1)` is the latest email.
    sort: "createdAt",
  });
  return docs.map((job) => job.input as QueuedEmail);
}

async function account(email: string) {
  const { docs } = await payload.find({
    collection: "users",
    where: { email: { equals: email } },
    depth: 0,
    overrideAccess: true,
    showHiddenFields: true,
  });
  return docs[0];
}

/** The token from the verification link of the last email queued for this address. */
async function verificationToken(email: string): Promise<string> {
  const queued = (await queuedEmails()).filter(
    (item) => item.to === email && item.template === "verifyEmail",
  );
  const url = new URL(queued.at(-1)?.url ?? "");
  expect(url.origin + url.pathname).toBe(`${SITE.url}/compte/verification`);
  return url.searchParams.get("token") ?? "";
}

async function signedUpAndVerified(email: string): Promise<void> {
  await signUp(payload, { email, password: PASSWORD }, SITE);
  expect(await verifyEmail(payload, await verificationToken(email))).toBe(true);
}

describe("sign-up", () => {
  it("creates an unverified public account and queues its verification email, sending nothing inline", async () => {
    const send = vi.spyOn(payload, "sendEmail");
    const email = newEmail();

    expect(
      await signUp(payload, { email: ` ${email.toUpperCase()} `, password: PASSWORD }, SITE),
    ).toEqual({
      ok: true,
    });

    expect(send).not.toHaveBeenCalled();
    const user = await account(email);
    expect(user).toMatchObject({ email, _verified: false });
    expect(user?.roles ?? []).toEqual([]);
    expect(user?.tenants ?? []).toEqual([]);
    expect(await queuedEmails()).toEqual([
      expect.objectContaining({ to: email, template: "verifyEmail", site: "careerboost" }),
    ]);
    expect(await verificationToken(email)).toMatch(/^[0-9a-f]{40}$/);
  });

  it("refuses an invalid address or a short password, and creates nothing", async () => {
    const email = newEmail();
    expect(
      await signUp(payload, { email: "pas-une-adresse", password: PASSWORD }, SITE),
    ).toMatchObject({
      ok: false,
      field: "email",
    });
    expect(await signUp(payload, { email, password: "court123" }, SITE)).toEqual({
      ok: false,
      field: "password",
      message: "Le mot de passe doit contenir au moins 12 caractères.",
    });
    expect(await account(email)).toBeUndefined();
    expect(await queuedEmails()).toEqual([]);
  });

  it("answers the same for an existing account, emails its owner and changes nothing", async () => {
    const email = newEmail();
    await signedUpAndVerified(email);
    await payload.delete({ collection: "payload-jobs", where: {}, overrideAccess: true });

    expect(await signUp(payload, { email, password: "un autre mot de passe" }, SITE)).toEqual({
      ok: true,
    });

    expect(await queuedEmails()).toEqual([
      expect.objectContaining({
        to: email,
        template: "accountExists",
        url: `${SITE.url}/compte/connexion`,
      }),
    ]);
    // The original password still works; the one typed at the second sign-up does not.
    expect(await logIn(payload, { email, password: PASSWORD })).toMatchObject({ ok: true });
    expect(await logIn(payload, { email, password: "un autre mot de passe" })).toMatchObject({
      ok: false,
    });
  });

  it("sends the verification link again to an account that is not verified yet", async () => {
    const email = newEmail();
    await signUp(payload, { email, password: PASSWORD }, SITE);
    const first = await verificationToken(email);
    await signUp(
      payload,
      { email, password: PASSWORD },
      { tenant: "upwilling", url: "http://upwilling.localhost:3000" },
    );

    const again = (await queuedEmails()).at(-1);
    expect(again).toMatchObject({ to: email, template: "verifyEmail", site: "upwilling" });
    expect(again?.url).toBe(`http://upwilling.localhost:3000/compte/verification?token=${first}`);
  });

  it("refuses a short password from any path, the admin included", async () => {
    await expect(
      payload.create({
        collection: "users",
        data: { email: newEmail(), password: "court123" },
        overrideAccess: true,
      }),
    ).rejects.toMatchObject({
      data: {
        errors: [
          { path: "password", message: "Le mot de passe doit contenir au moins 12 caractères." },
        ],
      },
    });
  });
});

describe("verification", () => {
  it("refuses login before verification, then accepts it once the link is used", async () => {
    const email = newEmail();
    await signUp(payload, { email, password: PASSWORD }, SITE);

    expect(await logIn(payload, { email, password: PASSWORD })).toEqual({
      ok: false,
      message: LOGIN_MESSAGES.unverified,
    });
    // A wrong password gets the generic answer, not « unverified »: no hint that the account exists.
    expect(await logIn(payload, { email, password: "pas le bon mot de passe" })).toEqual({
      ok: false,
      message: LOGIN_MESSAGES.invalid,
    });

    expect(await verifyEmail(payload, await verificationToken(email))).toBe(true);
    expect(await logIn(payload, { email, password: PASSWORD })).toMatchObject({ ok: true });
  });

  it("accepts a token once only, and never a malformed one", async () => {
    const email = newEmail();
    await signUp(payload, { email, password: PASSWORD }, SITE);
    const token = await verificationToken(email);

    expect(await verifyEmail(payload, token)).toBe(true);
    expect(await verifyEmail(payload, token)).toBe(false);
    expect(await verifyEmail(payload, "0".repeat(40))).toBe(false);
    expect(await verifyEmail(payload, "' OR 1=1 --")).toBe(false);
  });

  it("starts a super admin's new account verified, with no email", async () => {
    const [admin] = (
      await payload.find({
        collection: "users",
        where: { email: { equals: SEED_ADMIN.email } },
        depth: 0,
        overrideAccess: true,
      })
    ).docs;
    const send = vi.spyOn(payload, "sendEmail");
    const email = newEmail();

    await payload.create({
      collection: "users",
      data: { email, password: PASSWORD },
      user: admin,
      overrideAccess: false,
    });

    expect(await account(email)).toMatchObject({ _verified: true });
    expect(send).not.toHaveBeenCalled();
    expect(await queuedEmails()).toEqual([]);
  });
});

describe("login and session", () => {
  // A browser request from the site itself: Payload's CSRF allowlist (Task 3.4d) accepts its Origin.
  const authAs = (token: string, host: string) =>
    payload.auth({
      headers: new Headers({ cookie: `payload-token=${token}`, host, origin: `http://${host}` }),
    });

  it("gives a session valid on both sites, which logout ends everywhere", async () => {
    const email = newEmail();
    await signedUpAndVerified(email);
    const login = await logIn(payload, { email: email.toUpperCase(), password: PASSWORD });
    if (!login.ok) {
      throw new Error(login.message);
    }

    // One account, two sites: the same token authenticates a request on either host.
    expect((await authAs(login.token, "careerboost.localhost:3000")).user?.email).toBe(email);
    expect((await authAs(login.token, "upwilling.localhost:3000")).user?.email).toBe(email);

    const { user } = await authAs(login.token, "upwilling.localhost:3000");
    if (user === null) {
      throw new Error("the session token did not authenticate");
    }
    const req = await createLocalReq({ user }, payload);
    await logoutOperation({ collection: payload.collections.users, req });

    // Payload forgets the session: the same token no longer works, even a copy of it.
    expect((await authAs(login.token, "careerboost.localhost:3000")).user).toBeNull();
  });

  it("refuses a wrong password and an unknown address with the same message", async () => {
    const email = newEmail();
    await signedUpAndVerified(email);
    expect(await logIn(payload, { email, password: "pas le bon mot de passe" })).toEqual({
      ok: false,
      message: LOGIN_MESSAGES.invalid,
    });
    expect(await logIn(payload, { email: newEmail(), password: PASSWORD })).toEqual({
      ok: false,
      message: LOGIN_MESSAGES.invalid,
    });
  });

  it("locks the account after 5 failed attempts, even for the right password", async () => {
    const email = newEmail();
    await signedUpAndVerified(email);
    for (let attempt = 0; attempt < 5; attempt += 1) {
      await logIn(payload, { email, password: "pas le bon mot de passe" });
    }
    expect(await logIn(payload, { email, password: PASSWORD })).toEqual({
      ok: false,
      message: LOGIN_MESSAGES.locked,
    });
  });
});

describe("password reset", () => {
  const NEW_PASSWORD = "une autre phrase de passe synthétique";
  const authAs = (token: string) =>
    payload.auth({
      headers: new Headers({
        cookie: `payload-token=${token}`,
        origin: "http://upwilling.localhost:3000",
      }),
    });

  /** The link of the last reset email queued for this address. */
  async function resetLink(email: string): Promise<URL> {
    const queued = (await queuedEmails()).filter(
      (item) => item.to === email && item.template === "resetPassword",
    );
    return new URL(queued.at(-1)?.url ?? "");
  }

  async function resetToken(email: string): Promise<string> {
    const url = await resetLink(email);
    expect(url.origin + url.pathname).toBe(`${SITE.url}/compte/nouveau-mot-de-passe`);
    return url.searchParams.get("token") ?? "";
  }

  it("queues a reset email linking to the site it was asked on, sending nothing inline", async () => {
    const send = vi.spyOn(payload, "sendEmail");
    const email = newEmail();
    await signedUpAndVerified(email);

    expect(
      await requestPasswordReset(payload, { email: ` ${email.toUpperCase()} ` }, SITE),
    ).toEqual({
      ok: true,
    });

    expect(send).not.toHaveBeenCalled();
    const queued = (await queuedEmails()).filter((item) => item.template === "resetPassword");
    expect(queued).toEqual([expect.objectContaining({ to: email, site: SITE.tenant })]);
    expect(await resetToken(email)).toMatch(/^[0-9a-f]{40}$/);
  });

  it("answers the same for an unknown address and queues nothing; refuses a malformed one", async () => {
    expect(await requestPasswordReset(payload, { email: newEmail() }, SITE)).toEqual({ ok: true });
    expect(await queuedEmails()).toEqual([]);
    expect(await requestPasswordReset(payload, { email: "pas-une-adresse" }, SITE)).toEqual({
      ok: false,
      message: "Saisissez une adresse e-mail valide.",
    });
  });

  it("sets the new password with a link that works once", async () => {
    const email = newEmail();
    await signedUpAndVerified(email);
    await requestPasswordReset(payload, { email }, SITE);
    const token = await resetToken(email);

    expect(await resetPassword(payload, { token, password: NEW_PASSWORD })).toEqual({ ok: true });
    expect((await logIn(payload, { email, password: NEW_PASSWORD })).ok).toBe(true);
    expect(await logIn(payload, { email, password: PASSWORD })).toEqual({
      ok: false,
      message: LOGIN_MESSAGES.invalid,
    });
    expect(await resetPassword(payload, { token, password: "encore une autre phrase" })).toEqual({
      ok: false,
      reason: "invalidLink",
    });
    expect(await resetPassword(payload, { token: "../admin", password: NEW_PASSWORD })).toEqual({
      ok: false,
      reason: "invalidLink",
    });
  });

  it("refuses a short password, from the service and from Payload's own reset, and keeps the link valid", async () => {
    const email = newEmail();
    await signedUpAndVerified(email);
    await requestPasswordReset(payload, { email }, SITE);
    const token = await resetToken(email);

    expect(await resetPassword(payload, { token, password: "court" })).toMatchObject({
      ok: false,
      reason: "password",
    });
    // Payload's endpoint (the admin's reset page) goes through the same rule.
    await expect(
      payload.resetPassword({
        collection: "users",
        data: { token, password: "court" },
        overrideAccess: true,
      }),
    ).rejects.toMatchObject({ data: { errors: [expect.objectContaining({ path: "password" })] } });

    expect(await resetPassword(payload, { token, password: NEW_PASSWORD })).toEqual({ ok: true });
  });

  it("refuses an expired link", async () => {
    const email = newEmail();
    await signedUpAndVerified(email);
    await requestPasswordReset(payload, { email }, SITE);
    const token = await resetToken(email);
    const user = await account(email);
    expect(user).toBeDefined();
    // The link was issued for one hour.
    const expiresIn = new Date(user?.resetPasswordExpiration ?? 0).getTime() - Date.now();
    expect(expiresIn).toBeGreaterThan(59 * 60 * 1000);
    expect(expiresIn).toBeLessThanOrEqual(60 * 60 * 1000);

    await payload.update({
      collection: "users",
      id: user?.id ?? 0,
      data: { resetPasswordExpiration: new Date(Date.now() - 1000).toISOString() },
      overrideAccess: true,
    });
    expect(await resetPassword(payload, { token, password: NEW_PASSWORD })).toEqual({
      ok: false,
      reason: "invalidLink",
    });
  });

  it("ends every session and unlocks a locked account", async () => {
    const email = newEmail();
    await signedUpAndVerified(email);
    const login = await logIn(payload, { email, password: PASSWORD });
    if (!login.ok) {
      throw new Error(login.message);
    }
    expect((await authAs(login.token)).user?.email).toBe(email);
    for (let attempt = 0; attempt < 5; attempt += 1) {
      await logIn(payload, { email, password: "pas le bon mot de passe" });
    }
    expect(await logIn(payload, { email, password: PASSWORD })).toMatchObject({ ok: false });

    await requestPasswordReset(payload, { email }, SITE);
    await resetPassword(payload, { token: await resetToken(email), password: NEW_PASSWORD });

    expect((await authAs(login.token)).user).toBeNull();
    expect((await logIn(payload, { email, password: NEW_PASSWORD })).ok).toBe(true);
  });

  it("confirms the address of an account that was not verified yet (D1)", async () => {
    const email = newEmail();
    await signUp(payload, { email, password: PASSWORD }, SITE);
    expect(await account(email)).toMatchObject({ _verified: false });

    await requestPasswordReset(payload, { email }, SITE);
    await resetPassword(payload, { token: await resetToken(email), password: NEW_PASSWORD });

    expect(await account(email)).toMatchObject({ _verified: true });
    expect((await logIn(payload, { email, password: NEW_PASSWORD })).ok).toBe(true);
  });

  it("queues the admin's own reset email with a link to the admin, sending nothing inline", async () => {
    const send = vi.spyOn(payload, "sendEmail");
    // What the admin's « forgot password » page calls: Payload's operation, without a site in the context.
    await payload.forgotPassword({
      collection: "users",
      data: { email: SEED_ADMIN.email },
      overrideAccess: true,
    });

    expect(send).not.toHaveBeenCalled();
    const url = await resetLink(SEED_ADMIN.email);
    expect(url.origin + url.pathname).toMatch(
      /^http:\/\/admin\.localhost:3000\/admin\/reset\/[0-9a-f]{40}$/,
    );
    const queued = (await queuedEmails()).filter((item) => item.template === "resetPassword");
    expect(queued).toEqual([expect.objectContaining({ to: SEED_ADMIN.email, site: "upwilling" })]);
  });
});

describe("session cookie from another origin (CSRF allowlist, Task 3.4d)", () => {
  it("accepts the sites' and the admin's own origins and same-site navigations, nothing else", async () => {
    const email = newEmail();
    await signedUpAndVerified(email);
    const login = await logIn(payload, { email, password: PASSWORD });
    if (!login.ok) {
      throw new Error(login.message);
    }
    const authWith = (extra: Record<string, string>) =>
      payload.auth({ headers: new Headers({ cookie: `payload-token=${login.token}`, ...extra }) });

    for (const origin of [
      "http://upwilling.localhost:3000",
      "http://careerboost.localhost:3000",
      "http://admin.localhost:3000",
    ]) {
      expect((await authWith({ origin })).user?.email).toBe(email);
    }
    // A page load from the site itself carries no Origin.
    expect((await authWith({ "sec-fetch-site": "same-origin" })).user?.email).toBe(email);

    expect((await authWith({ origin: "https://evil.example.test" })).user).toBeNull();
    expect((await authWith({ "sec-fetch-site": "cross-site" })).user).toBeNull();
    // No browser headers at all (a script replaying a stolen cookie elsewhere): refused too.
    expect((await authWith({})).user).toBeNull();
  });
});

describe("reset request limits per address (Task 3.4d)", () => {
  it("sends one reset email per address per minute, with the same answer every time", async () => {
    const email = newEmail();
    await signedUpAndVerified(email);
    for (let attempt = 0; attempt < 3; attempt += 1) {
      expect(await requestPasswordReset(payload, { email }, SITE)).toEqual({ ok: true });
    }
    const queued = (await queuedEmails()).filter((item) => item.template === "resetPassword");
    expect(queued).toHaveLength(1);
  });

  it("refuses Payload's own endpoint (the admin page) past the limit, for unknown addresses too", async () => {
    const email = newEmail();
    await payload.forgotPassword({ collection: "users", data: { email }, overrideAccess: true });
    await expect(
      payload.forgotPassword({ collection: "users", data: { email }, overrideAccess: true }),
    ).rejects.toMatchObject({ status: 429 });
    expect(RATE_LIMITS.resetRequestPerMinute.limit).toBe(1);
  });
});
