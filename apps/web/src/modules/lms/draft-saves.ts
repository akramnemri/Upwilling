import {
  APIError,
  type CollectionBeforeOperationHook,
  type PayloadRequest,
  type RequestContext,
} from "payload";

import { lmsUser } from "./access";

/**
 * In Payload, a save without `draft: true` writes the live document, even with `_status: "draft"`, which also takes it
 * offline. The admin sends the flag; a direct call to the API may not. These hooks make it certain: the live version
 * changes only when a manager publishes the course.
 */

/** Set while a course publishes its modules and lessons (publish-course.ts). */
const PUBLISHING_COURSE = "lmsPublishingCourse";

export const isPublishingCourse = (context: RequestContext): boolean =>
  context[PUBLISHING_COURSE] === true;

export async function whilePublishingCourse(
  req: PayloadRequest,
  publish: () => Promise<void>,
): Promise<void> {
  req.context[PUBLISHING_COURSE] = true;
  try {
    await publish();
  } finally {
    delete req.context[PUBLISHING_COURSE];
  }
}

export const RESTORE_AS_DRAFT_MESSAGE =
  "Cette version ne peut être restaurée qu’en brouillon : choisissez « Restaurer en tant que brouillon ».";

type OperationArgs = Parameters<CollectionBeforeOperationHook>[0];

function forceDraft({
  args,
  operation,
}: Pick<OperationArgs, "args" | "operation">): OperationArgs["args"] {
  if (operation === "create" || operation === "update") {
    return { ...args, draft: true };
  }
  // Restoring reads its own flag before this hook runs: it cannot be corrected, only refused.
  if (operation === "restoreVersion" && (args as { draft?: unknown }).draft !== true) {
    throw new APIError(RESTORE_AS_DRAFT_MESSAGE, 403, undefined, true);
  }
  return args;
}

/**
 * Courses: everyone but managers, who may publish; restoring an old version never does, whoever asks. Seeds and scripts,
 * without a user, act as the system.
 */
export const trainersSaveDrafts: CollectionBeforeOperationHook = async ({
  args,
  operation,
  req,
}) =>
  req.user === null || (operation !== "restoreVersion" && (await lmsUser(req))?.kind === "manager")
    ? args
    : forceDraft({ args, operation });

/** Modules and lessons: everyone, managers included. */
export const partsSaveDrafts: CollectionBeforeOperationHook = ({ args, operation, req }) =>
  req.user === null || isPublishingCourse(req.context) ? args : forceDraft({ args, operation });
