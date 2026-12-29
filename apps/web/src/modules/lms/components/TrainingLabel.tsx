"use client"; // Reads the rights of the open document in Payload's admin.

import { FieldLabel, useDocumentInfo } from "@payloadcms/ui";
import type { RelationshipFieldLabelClientComponent } from "payload";

/** Marked as required for the academy only: a trainer cannot choose the training. The publication asks for it all the same. */
export const TrainingLabel: RelationshipFieldLabelClientComponent = ({ field, path }) => {
  const { hasPublishPermission } = useDocumentInfo();
  return (
    <FieldLabel
      {...(field?.label === undefined ? {} : { label: field.label })}
      {...(path === undefined ? {} : { path })}
      required={Boolean(hasPublishPermission)}
    />
  );
};
