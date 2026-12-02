// Server entry of the `core` module: lookups that read the database through Payload. Kept apart from index.ts,
// which the proxy imports, so the proxy bundle never includes Payload.
export { findTenantId } from "./tenancy/tenant-records";
