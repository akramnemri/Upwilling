"use client"; // Reads the rights of the open document in Payload's admin.

import { JoinField, useDocumentInfo } from "@payloadcms/ui";
import type { JoinFieldClientProps } from "payload";

/** Payload's list, without its « Ajouter » while the course is being reviewed: the save would be refused. */
export function PartsList(props: JoinFieldClientProps) {
  const { hasSavePermission } = useDocumentInfo();
  const { field } = props;
  // Payload types these options as a union, which a copy no longer fits.
  const admin = { ...field.admin, allowCreate: Boolean(hasSavePermission) } as NonNullable<
    typeof field.admin
  >;
  return <JoinField {...props} field={{ ...field, admin }} />;
}
