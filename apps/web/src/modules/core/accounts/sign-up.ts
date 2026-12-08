import {
  commitTransaction,
  createLocalReq,
  initTransaction,
  killTransaction,
  type Payload,
  type PayloadRequest,
} from "payload";
import { z } from "zod";

import { queueEmail } from "../../notifications";
import type { TenantSlug } from "../tenancy/hosts";
import { ACCOUNT_PATHS } from "./paths";
import { passwordProblem } from "./password";

export type SignUpInput = { email: string; password: string };

/** Where the sign-up happened: the emails come from that site and link back to it. */
export type SignUpSite = { tenant: TenantSlug; url: string };

export type SignUpResult =
  { ok: true } | { ok: false; field: "email" | "password"; message: string };

const emailSchema = z.email().max(254);

/** Lower case, no surrounding spaces: one address, one account, however it is typed. */
export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

/**
 * Public sign-up (TR-02, Task 3.4b). One account serves both sites. The answer is the same whether the address
 * is new or already has an account (plan D2): only the mailbox owner learns which, from the email they receive.
 * - new address: the account is created unverified and a verification email is queued;
 * - unverified account: the verification email is queued again (the first one may have been lost);
 * - verified account: an « account exists » email is queued, with a link to log in.
 *
 * This runs as the system, not as the visitor: the users collection lets only super admins create accounts, and
 * sign-up is the one public way in. It writes only the email and password it was given, never roles or sites.
 * The account and its email are saved in one transaction: there is never an account without its email.
 */
export async function signUp(
  payload: Payload,
  input: SignUpInput,
  site: SignUpSite,
): Promise<SignUpResult> {
  const email = normalizeEmail(input.email);
  if (!emailSchema.safeParse(email).success) {
    return { ok: false, field: "email", message: "Saisissez une adresse e-mail valide." };
  }
  const problem = passwordProblem(input.password);
  if (problem !== null) {
    return { ok: false, field: "password", message: problem };
  }

  const req = await createLocalReq({}, payload);
  const shouldCommit = await initTransaction(req);
  try {
    await registerOrRemind(payload, req, email, input.password, site);
    if (shouldCommit) {
      await commitTransaction(req);
    }
    return { ok: true };
  } catch (error) {
    await killTransaction(req);
    throw error;
  }
}

async function registerOrRemind(
  payload: Payload,
  req: PayloadRequest,
  email: string,
  password: string,
  site: SignUpSite,
): Promise<void> {
  const existing = await findAccount(payload, req, email);
  if (existing === null) {
    // Two sign-ups with one address at the same moment: the second fails on the unique email and gets the
    // generic error (PostgreSQL aborts the transaction, so nothing else can be done in it).
    const token = await createAccount(payload, req, email, password);
    await queueVerification(payload, req, email, token, site);
    return;
  }
  if (existing.verified || existing.token === null) {
    await remind(payload, req, email, site);
    return;
  }
  await queueVerification(payload, req, email, existing.token, site);
}

type Account = { verified: boolean; token: string | null };

async function findAccount(
  payload: Payload,
  req: PayloadRequest,
  email: string,
): Promise<Account | null> {
  // System lookup (see signUp): the visitor may not read accounts. The token is a hidden field.
  const { docs } = await payload.find({
    collection: "users",
    where: { email: { equals: email } },
    depth: 0,
    limit: 1,
    overrideAccess: true,
    showHiddenFields: true,
    req,
  });
  const user = docs[0];
  if (user === undefined) {
    return null;
  }
  return { verified: user._verified === true, token: user._verificationToken ?? null };
}

/** Creates the unverified account and returns its verification token. */
async function createAccount(
  payload: Payload,
  req: PayloadRequest,
  email: string,
  password: string,
): Promise<string> {
  // System write (see signUp): exactly these two fields, so no role, site or verified flag can slip in.
  const user = await payload.create({
    collection: "users",
    data: { email, password },
    overrideAccess: true,
    disableVerificationEmail: true,
    depth: 0,
    req,
  });
  const created = await findAccount(payload, req, email);
  if (created === null || created.token === null) {
    throw new Error(`account ${user.id} was created without a verification token`);
  }
  return created.token;
}

async function queueVerification(
  payload: Payload,
  req: PayloadRequest,
  email: string,
  token: string,
  site: SignUpSite,
): Promise<void> {
  await queueEmail(
    payload,
    {
      to: email,
      template: "verifyEmail",
      site: site.tenant,
      url: `${site.url}${ACCOUNT_PATHS.verification}?token=${encodeURIComponent(token)}`,
    },
    { req },
  );
}

async function remind(
  payload: Payload,
  req: PayloadRequest,
  email: string,
  site: SignUpSite,
): Promise<void> {
  await queueEmail(
    payload,
    {
      to: email,
      template: "accountExists",
      site: site.tenant,
      url: `${site.url}${ACCOUNT_PATHS.login}`,
    },
    { req },
  );
}
