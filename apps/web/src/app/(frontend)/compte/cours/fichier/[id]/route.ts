import { getPayloadClient } from "../../../../../../lib/payload-client";
import { currentUser } from "../../../../../../modules/core/server";
import { requireLmsSite, serveCourseFile } from "../../../../../../modules/lms/server";

type Context = Readonly<{ params: Promise<{ id: string }> }>;

async function serve({ params }: Context, method: "GET" | "HEAD"): Promise<Response> {
  await requireLmsSite();
  const payload = await getPayloadClient();
  return serveCourseFile(payload, await currentUser(payload), (await params).id, method);
}

/** A file of a course, for the person who follows it (Task 8.2). Anybody else, or no such file: 404. */
export const GET = (_request: Request, context: Context): Promise<Response> =>
  serve(context, "GET");
export const HEAD = (_request: Request, context: Context): Promise<Response> =>
  serve(context, "HEAD");
