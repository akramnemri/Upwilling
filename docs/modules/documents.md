# Official documents (Task 5.7, CB-08)

The `documents` collection (« Documents officiels » in the admin) belongs to the `documents` module and to the
association's site only. Public page: `/documents`, grouped by category, newest first. The academy answers 404.
Storage and security: [ADR-029](../decisions/ADR-029-official-documents-storage.md).

## Add a document

1. In the admin, choose the association in « Site », then « Documents officiels » → « Créer ».
2. Choose a PDF (8 MB at most), a title, a category and the document's date.
3. Leave « Visible sur le site » unticked to keep it private, tick it to publish. Save: the site changes at once.

Before publishing, check that the PDF holds no personal data that should not be public (signatures, home addresses, lists
of members), including in its properties (author name).

To link to a document from a page, use its address on the site: `/documents/<number>`. The number is the one at the end
of the document's address in the admin. It stays the same when the file is replaced. The link stops working when the
document becomes private.

## Who can do what

|                                                    | Visitor, public account, trainer | Association editor | Association manager | Academy staff | Super admin |
| -------------------------------------------------- | -------------------------------- | ------------------ | ------------------- | ------------- | ----------- |
| Public documents, on the site                      | yes                              | yes                | yes                 | yes           | yes         |
| Private documents; add, change, publish, delete    | no                               | no                 | yes                 | no            | yes         |

## Provisional choices, for the PO

- Managers only: an editor may be a volunteer, and does not see private documents.
- Categories: Statuts et règlement, Assemblées générales, Rapports d’activité, Comptes annuels, Autres documents.
- PDF only, 8 MB. Above 10 MB the server cuts the upload and the admin only shows a general error. « Documents » is in the site's default menu.
- Search engines may list the page, not the files.
