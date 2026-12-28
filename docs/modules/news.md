# News (Task 5.3, CB-05)

The `news` collection (« Actualités » in the admin) belongs to the `content` module and to one site at a time. It will
also serve the academy's blog (Task 6.4). Public pages, on both sites: `/actualites` (nine per page, `?page=2`…) and
`/actualites/<adresse>`. An unknown page number or address answers 404.

- **Order:** articles marked « À la une » first, then the newest « Date affichée ». That date never delays a
  publication: an article is online as soon as it is published.
- **Drafts and versions** work as for pages; visitors only see what is published.
- **Cache:** same mechanism as pages (`cached-news.ts`, tags `<site>:news:<adresse>` and `<site>:news:*`).

## Who can do what

|                                            | Visitor, public account, trainer | Editor of the site | Manager of the site | Super admin |
| ------------------------------------------ | -------------------------------- | ------------------ | ------------------- | ----------- |
| Read what is published                     | yes                              | yes                | yes                 | yes         |
| Read drafts, write, publish, « À la une »  | no                               | yes                | yes                 | every site  |
| « Montrer aussi sur l’autre site », delete | no                               | no                 | yes                 | every site  |

A person who manages one site and only edits the other saves a new article once before ticking « Montrer aussi »: the
creation screen does not know its site yet.

## On the other site

A highlighted article appears under the other site's list (first page, three at most, the newest) as a title, a date
and a summary, linking to the article on its own site: each article keeps one address. Nothing changes in the rights:
the other site's staff can neither open the article in the admin, nor see its drafts, nor withdraw it.

Editing a highlighted article refreshes both sites. The link's address comes from `OTHER_SITE_URL`, set by the compose
files; a deployed container without it shows no such section. It is separate from `SITE_URL_*` on purpose: those also
list the origins trusted with the session cookie.

## Provisional choices, for the PO

- The article's own site decides what the other site shows (managers only). The receiving site has no switch to refuse.
- Nine articles per page, three from the other site, the titles « Nos nouvelles » and « Sur le site … ».
- `/actualites` exists on the academy too, until Task 6.4 decides the blog's name and address.
- No image, category or author yet. Images wait for the site-by-site media library (Task 5.1).
