import type { TenantSlug } from "../../core";

export type Seller = {
  name: string;
  legalForm: string;
  address: string;
  siren: string;
  registration: string;
  vatNumber: string;
  /** Printed when no VAT is charged. */
  vatMention: string;
  /** Mandatory wording for a training organization. */
  trainingDeclaration?: string;
  iban: string;
};

/**
 * SPIKE ONLY: invented legal entities (the numbers are not valid ones). In M7 these come from the site's settings
 * (Task 5.2), filled in by the PO. The VAT status and wording are to confirm with the accountant.
 */
export const SELLERS: Record<TenantSlug, Seller> = {
  upwilling: {
    name: "Académie Exemple",
    legalForm: "SAS au capital de 1 000,00 €",
    address: "1 rue de l'Exemple\n00000 Ville-Exemple",
    siren: "000 000 001",
    registration: "RCS Ville-Exemple 000 000 001",
    vatNumber: "FR00 000 000 001",
    vatMention: "Exonération de TVA, article 261-4-4° a du CGI",
    trainingDeclaration:
      "Déclaration d'activité enregistrée sous le numéro 00 00 00000 00 auprès du préfet de région. " +
      "Cet enregistrement ne vaut pas agrément de l'État.",
    iban: "FR00 0000 0000 0000 0000 0000 000",
  },
  careerboost: {
    name: "Association Exemple",
    legalForm: "Association loi 1901",
    address: "2 rue de l'Exemple\n00000 Ville-Exemple",
    siren: "000 000 002",
    registration: "RNA W000000002",
    vatNumber: "Sans objet",
    vatMention: "TVA non applicable (régime à confirmer)",
    iban: "FR00 0000 0000 0000 0000 0000 001",
  },
};
