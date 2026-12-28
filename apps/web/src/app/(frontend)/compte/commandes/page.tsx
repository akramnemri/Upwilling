import { Badge, Card, CardBody, Heading, Link, Stack, Text } from "@upwilling/design-system/react";
import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { getPayloadClient } from "../../../../lib/payload-client";
import {
  CATALOG_PATH,
  COMPANY_ORDER_STATUS_LABELS,
  companyOrderHref,
  formatEuros,
  formatSessionDates,
} from "../../../../modules/catalog";
import { findOwnCompanyOrders, requireCatalogSite } from "../../../../modules/catalog/server";
import { ACCOUNT_PATHS, currentUser, findTenantId } from "../../../../modules/core/server";
import { ACCOUNT_ROBOTS, AccountShell } from "../account-shell";

// Personal: rendered per request, for the logged-in account only.
export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Mes commandes", robots: ACCOUNT_ROBOTS };

/** The orders a person made for their company (Task 7.1). Academy only, like the sessions. */
export default async function CompanyOrdersPage() {
  const tenant = await requireCatalogSite();
  const payload = await getPayloadClient();
  const user = await currentUser(payload);
  if (user === null) {
    redirect(ACCOUNT_PATHS.login);
  }
  const orders = await findOwnCompanyOrders(
    payload,
    { tenant, tenantId: await findTenantId(tenant) },
    user,
  );
  return (
    <AccountShell tenant={tenant} title="Mes commandes">
      {orders.length === 0 ? (
        <Text>Vous n’avez aucune commande.</Text>
      ) : (
        <ul className="flex flex-col gap-4">
          {orders.map((order) => (
            <li key={order.id}>
              <Card as="div">
                <CardBody>
                  <Stack gap="3" align="start">
                    <Heading level={2} size="xl">
                      <Link href={companyOrderHref(order.id)}>
                        Commande {order.id} : {order.trainingTitle}
                      </Link>
                    </Heading>
                    {order.session !== null && (
                      <Text>
                        Session {formatSessionDates(order.session.startsAt, order.session.endsAt)}
                      </Text>
                    )}
                    <Badge>{COMPANY_ORDER_STATUS_LABELS[order.status]}</Badge>
                    <Text>
                      {order.seats === 1 ? "1 place" : `${String(order.seats)} places`},{" "}
                      {formatEuros(order.totalCents)}
                    </Text>
                  </Stack>
                </CardBody>
              </Card>
            </li>
          ))}
        </ul>
      )}
      <Text>
        <Link href={CATALOG_PATH}>Voir les formations</Link>
      </Text>
    </AccountShell>
  );
}
