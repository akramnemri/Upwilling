import { Alert } from "@upwilling/design-system/react";

import { FEATURE_COPY } from "../../core";

/** Shown in place of a form while the site's « Formulaires » switch is off (Task 5.4). */
export function FormClosed() {
  return (
    <Alert tone="info" title="Formulaire fermé">
      {FEATURE_COPY.forms.offMessage}
    </Alert>
  );
}
