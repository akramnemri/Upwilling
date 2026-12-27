/** Writes the sample invoice of the Essai 6 report. Synthetic data only: `payload run scripts/sample-invoice.ts`. */
import { writeFile } from "node:fs/promises";

import { buildInvoiceDocument } from "../src/modules/commerce/services/invoice-document";
import { renderInvoicePdf } from "../src/modules/commerce/services/invoice-pdf";
import { SELLERS } from "../src/modules/commerce/services/sellers";
import { sampleOrder } from "../tests/factories/order";

const invoice = buildInvoiceDocument(sampleOrder(), SELLERS.upwilling, {
  number: "F-000001",
  issuedOn: "2027-01-15",
});
await writeFile(
  new URL("../../../docs/phase0/essai-6/facture-exemple.pdf", import.meta.url),
  await renderInvoicePdf(invoice),
);
process.exit(0);
