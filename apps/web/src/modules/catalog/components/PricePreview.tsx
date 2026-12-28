"use client"; // Reads the form's current values in Payload's admin.

import { useFormFields } from "@payloadcms/ui";

import { formatPrice, toTrainingPrice, validatePrice } from "../price";

/** Under the price in cents (admin): the price as visitors will read it, so a wrong amount shows before saving. */
export function PricePreview() {
  const cents = useFormFields(([fields]) => fields.priceExclTaxCents?.value);
  const onQuote = useFormFields(([fields]) => fields.onQuote?.value) === true;
  if (validatePrice(cents, onQuote) !== true) {
    return null;
  }
  const price = toTrainingPrice({
    onQuote,
    priceExclTaxCents: typeof cents === "number" ? cents : null,
  });
  return (
    <p>
      Affiché sur le site : <strong>{formatPrice(price)}</strong>
    </p>
  );
}
