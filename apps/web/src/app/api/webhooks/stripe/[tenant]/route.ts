import { AppError } from "../../../../../lib/errors";
import { withErrorHandling } from "../../../../../lib/http/route-handler";
import { getPayloadClient } from "../../../../../lib/payload-client";
import { handleStripeWebhook, webhookSecretFor } from "../../../../../modules/commerce/server";
import { TENANT_SLUGS } from "../../../../../modules/core";
import { findTenantId } from "../../../../../modules/core/server";

/** Stripe's webhook, one address per Stripe account (ADR-011), answered on the hooks host only (route rules). */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ tenant: string }> },
): Promise<Response> {
  const { tenant: slug } = await params;
  return withErrorHandling("commerce.stripeWebhook", async () => {
    const tenant = TENANT_SLUGS.find((known) => known === slug);
    if (tenant === undefined) {
      throw new AppError("NOT_FOUND", "Introuvable.", { status: 404 });
    }
    const webhookSecret = webhookSecretFor(tenant);
    return handleStripeWebhook(request, {
      payload: await getPayloadClient(),
      site: { tenant, tenantId: await findTenantId(tenant) },
      webhookSecret,
    });
  })(request);
}
