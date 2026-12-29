# Glossary

French domain terms map to **one** English name used in code, database fields, commits and docs.
UI copy stays in French. Add a term here before using a new domain name in code.

| French (UI / business) | English (code) | Notes |
|---|---|---|
| formation | `training` | An item of the academy catalogue (AC-01, AC-02). |
| session inter (inter-entreprises) | `publicSession` | Dated session open to individuals from several companies (AC-05, AC-06). |
| demande intra (intra-entreprise) | `inCompanyRequest` | Training request for one company's staff (AC-07). |
| devis | `quote` | |
| adhésion | `membership` | Association membership (CB-02, CB-03). |
| formule / catégorie d'adhésion | `membershipPlan` | Category, amount and period of a membership. |
| don | `donation` | CB-04. |
| reçu (adhésion / don) | `receipt` | Not an invoice. Tax receipts only if the PO confirms eligibility. |
| facture | `invoice` | Academy only. |
| avoir | `creditNote` | Issued for refunds. |
| commande | `order` | |
| formateur / formatrice | `trainer` | Admin role; contracted trainers (AC-18…AC-22). |
| profil public de formateur | `trainerProfile` | Public presentation (AC-22), apart from the login account. |
| cours (en ligne) | `course` | Online content of a `training`, made of `module`s and `lesson`s (AC-13). |
| leçon | `lesson` | |
| fichier de cours | `courseFile` | Private image or download of a course. |
| apprenant / apprenante | `learner` | A relationship (enrollment), not an admin role. |
| inscription (à une formation) | `enrollment` | In the code: the access of one person to one online course (« Accès aux cours »). |
| place (dans une session) | `seat` | Capacity of a `publicSession`. |
| réservation (d'une place) | `seatReservation` | One person's seat or waitlist place in one session (AC-05, AC-06). |
| commande d'entreprise | `companyOrder` | Seats of one session ordered and paid by a company (AC-03). |
| code promo | `promoCode` | A reduction the buyer types, with limits (AC-10). |
| tarifs réduits | `reducedRates` | The member and group percentages of the academy (AC-10). |
| liste d'attente | `waitlist` | First come, first served; a freed seat is `offered` to the next person. |
| bénévole | `volunteer` | Career Boost (CB-07). |
| candidature bénévole | `volunteerApplication` | A `formSubmission` of kind `volunteer` (Task 5.4). |
| message reçu | `formSubmission` | Anything sent through a public form: contact, volunteer application or company request. |
| bureau (de l'association) | `board` | The association's elected officers (CB-01). |
| actualité | `news` | Shared `news` collection, tenant-scoped (CB-05, AC-14). |
| mentions légales | `legalNotice` | |
| recette | `recette` / `staging` | Pre-production environment (ADR-017). |
| site / univers | `tenant` | `upwilling` (academy) or `careerboost` (association). |
| organisme de formation | `trainingOrganization` | Regulatory status of the academy (AC-15). |
| interrupteur de fonctionnalité | `featureFlag` / kill switch | Per-tenant, editable in the admin. |
