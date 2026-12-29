"use client"; // Reads the state of the open document in Payload's admin.
/* eslint-disable better-tailwindcss/no-unknown-classes -- Payload's own classes, and ours from custom.scss: this is the admin. */

import { useConfig, useDocumentInfo } from "@payloadcms/ui";

/** The published version of the course as a ZIP of Markdown files. For managers: they alone may publish. */
export function ExportCourseLink() {
  const { id, hasPublishedDoc, hasPublishPermission } = useDocumentInfo();
  const { config } = useConfig();
  if (id === undefined || !hasPublishPermission) {
    return null;
  }
  return (
    <div className="field-type lesson-markdown">
      <p className="field-label">Export en Markdown</p>
      {hasPublishedDoc ? (
        <a href={`${config.routes.api}/courses/${id}/markdown`} download>
          Télécharger la version en ligne (ZIP)
        </a>
      ) : (
        <p>Disponible une fois le cours publié.</p>
      )}
    </div>
  );
}
