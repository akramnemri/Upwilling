import { CLAIM_PATH } from "../../../../../modules/lms";
import { keepPendingLink, requireLmsSite } from "../../../../../modules/lms/server";

/**
 * Where the personal link of an online course leads (Task 8.3): `/compte/cours/lien?token=…`. The secret goes into a cookie and
 * the page that follows has a clean address, so it reaches neither the referrer, nor the history, nor the login. Opens nothing.
 */
export async function GET(request: Request): Promise<Response> {
  await requireLmsSite();
  const tokens = new URL(request.url).searchParams.getAll("token");
  await keepPendingLink(tokens.length === 1 ? (tokens[0] ?? null) : null);
  return new Response(null, {
    status: 303,
    headers: {
      Location: CLAIM_PATH,
      "Cache-Control": "private, no-store",
      "Referrer-Policy": "no-referrer",
    },
  });
}
