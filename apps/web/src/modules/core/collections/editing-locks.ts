import type { SanitizedConfig } from "payload";

import { canAccessAdmin } from "../access";

const EDITING_LOCKS = "payload-locked-documents";

/**
 * Who is editing what (Payload's `payload-locked-documents`). Payload opens it to every account of the admin's user
 * collection, which here also holds members and donors: only people who may enter the admin get it (Task 5.9). Payload
 * adds this collection itself while building the configuration, so its rules can only be set afterwards.
 */
export function restrictEditingLocks(config: SanitizedConfig): SanitizedConfig {
  const locks = config.collections.find(({ slug }) => slug === EDITING_LOCKS);
  if (locks === undefined) {
    throw new Error(`${EDITING_LOCKS} is missing: check its access rules after a Payload upgrade`);
  }
  Object.assign(locks.access, {
    create: canAccessAdmin,
    read: canAccessAdmin,
    update: canAccessAdmin,
    delete: canAccessAdmin,
  });
  return config;
}
