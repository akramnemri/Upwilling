"use client"; // Watches what Payload loads in the browser.

import { RelationshipField, useTranslation } from "@payloadcms/ui";
import type { RelationshipFieldClientComponent } from "payload";

/**
 * Payload's own field, for a link to a session, whose title is a date. Payload writes that title once, as « Chargement en cours… » when
 * the session arrives before the French names of days and months, and never again. A new `key` draws the field anew when they are there.
 */
export const SessionField: RelationshipFieldClientComponent = (props) => {
  const { i18n } = useTranslation();
  return <RelationshipField key={i18n.dateFNS === undefined ? "waiting" : "ready"} {...props} />;
};
