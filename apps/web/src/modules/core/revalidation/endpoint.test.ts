import { describe, expect, it, vi } from "vitest";

import type { AppError } from "../../../lib/errors";
import type { AppRole } from "../routing/route-rules";
import { handleRevalidateRequest } from "./endpoint";
import { REVALIDATE_SECRET_HEADER, revalidationSecret } from "./secret";

const PAYLOAD_SECRET = "unit-tests-only-not-a-real-secret-0000";
const WEB_UPWILLING: AppRole = { kind: "web", site: "upwilling" };

function call(
  body: unknown,
  options: { secret?: string | null; role?: AppRole; rawBody?: string } = {},
) {
  const secret = options.secret === undefined ? revalidationSecret(PAYLOAD_SECRET) : options.secret;
  const revalidate = vi.fn();
  const request = new Request("http://web-upwilling:3000/api/internal/revalidate", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...(secret === null ? {} : { [REVALIDATE_SECRET_HEADER]: secret }),
    },
    body: options.rawBody ?? JSON.stringify(body),
  });
  const response = handleRevalidateRequest(request, {
    role: options.role ?? WEB_UPWILLING,
    payloadSecret: PAYLOAD_SECRET,
    revalidate,
  });
  return { response, revalidate };
}

async function expectRefused(
  result: ReturnType<typeof call>,
  code: AppError["code"],
  status: number,
): Promise<void> {
  await expect(result.response).rejects.toMatchObject({ code, status });
  expect(result.revalidate).not.toHaveBeenCalled();
}

describe("internal revalidation endpoint", () => {
  it("marks the site's tags stale", async () => {
    const result = call({ tags: ["upwilling:pages:a-propos", "upwilling:pages:*"] });
    const response = await result.response;
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ revalidated: 2 });
    expect(result.revalidate.mock.calls).toEqual([
      ["upwilling:pages:a-propos"],
      ["upwilling:pages:*"],
    ]);
  });

  it("refuses a call without the shared secret, or with another one", async () => {
    await expectRefused(
      call({ tags: ["upwilling:pages:*"] }, { secret: null }),
      "UNAUTHORIZED",
      401,
    );
    await expectRefused(
      call({ tags: ["upwilling:pages:*"] }, { secret: PAYLOAD_SECRET }),
      "UNAUTHORIZED",
      401,
    );
  });

  it("refuses the other site's tags (nothing is revalidated, even the valid ones)", async () => {
    await expectRefused(
      call({ tags: ["upwilling:pages:*", "careerboost:pages:*"] }),
      "BAD_REQUEST",
      400,
    );
  });

  it.each([
    ["no body", undefined, "not json"],
    ["no tags", {}, undefined],
    ["an empty list", { tags: [] }, undefined],
    ["a tag that is not ours", { tags: ["_N_T_/"] }, undefined],
    ["a list that is not a list", { tags: "upwilling:pages:*" }, undefined],
    ["too many tags", { tags: Array.from({ length: 51 }, () => "upwilling:pages:*") }, undefined],
  ])("refuses %s", async (_label, body, rawBody) => {
    await expectRefused(call(body, rawBody === undefined ? {} : { rawBody }), "BAD_REQUEST", 400);
  });

  it("accepts either site's tags in the local all-roles process", async () => {
    const result = call(
      { tags: ["upwilling:pages:*", "careerboost:site-settings:settings"] },
      { role: { kind: "all" } },
    );
    expect((await result.response).status).toBe(200);
    expect(result.revalidate).toHaveBeenCalledTimes(2);
  });
});
