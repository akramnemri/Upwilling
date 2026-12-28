// Server entry of the `core` module: lookups that read the database through Payload. Kept apart from index.ts,
// which the proxy imports, so the proxy bundle never includes Payload.
export { findTenantId } from "./tenancy/tenant-records";
export { adminUrl } from "./tenancy/site-url";
// Per-site kill switches (Task 3.5c): cached for pages, read directly by server actions.
export { currentSiteFeatures, getSiteFeatures } from "./features/site-features";
// Internal revalidation endpoint of the web containers (Task 3.5b).
export { handleRevalidateRequest } from "./revalidation/endpoint";
// Public accounts (Task 3.4b): pages under /compte on both sites.
export { logOutAction } from "./accounts/actions";
export { ForgotPasswordForm } from "./accounts/components/forgot-password-form";
export { LogInForm } from "./accounts/components/log-in-form";
export { ResetPasswordForm } from "./accounts/components/reset-password-form";
export { SignUpForm } from "./accounts/components/sign-up-form";
export { turnstileKeys } from "./anti-bot";
export { VerifyEmailForm } from "./accounts/components/verify-email-form";
export { requireSite } from "./accounts/current-site";
export { ACCOUNT_PATHS, PASSWORD_CHANGED_PARAM } from "./accounts/paths";
export { currentUser } from "./accounts/session";
