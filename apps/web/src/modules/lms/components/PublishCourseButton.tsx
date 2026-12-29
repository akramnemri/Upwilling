"use client";

import {
  FormSubmit,
  useConfig,
  useDocumentInfo,
  useForm,
  useFormFields,
  useLocale,
  useOperation,
} from "@payloadcms/ui";

/**
 * « Publier le cours ». Payload's own button is off while the course itself has no change, but publishing also puts
 * the new versions of its modules and lessons online (publish-course.ts): this one stays on.
 */
export function PublishCourseButton() {
  const {
    id,
    hasPublishPermission,
    setHasPublishedDoc,
    setMostRecentVersionIsAutosaved,
    setUnpublishedVersionCount,
  } = useDocumentInfo();
  const { submit } = useForm();
  const { config } = useConfig();
  const { code } = useLocale();
  const operation = useOperation();
  // The submission on this screen: a newer one must be read before it is published (review/hooks.ts).
  const reviewRound = useFormFields(([fields]) => fields.reviewRound?.value);
  // A course is created as a draft first: it has nothing to publish yet.
  if (!hasPublishPermission || operation !== "update" || id === undefined) {
    return null;
  }
  const publish = async () => {
    const result = await submit({
      action: `${config.routes.api}/courses/${id}?depth=0&locale=${code}`,
      method: "PATCH",
      overrides: { _status: "published", reviewRound },
    });
    if (result) {
      setUnpublishedVersionCount(0);
      setMostRecentVersionIsAutosaved(false);
      setHasPublishedDoc(true);
    }
  };
  return (
    <FormSubmit buttonId="action-save" type="button" size="medium" onClick={() => void publish()}>
      Publier le cours
    </FormSubmit>
  );
}
