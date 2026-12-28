// Server entry of the `content` module: services that read the database through Payload. Kept apart from
// index.ts, which the proxy imports, so the proxy bundle never includes Payload.
export { findPublishedPage } from "./services/pages";
// What the public pages call (Task 3.5b): the same read, cached in the web container.
export { getPublishedPage, listSitemapPages } from "./services/cached-pages";
// News (Task 5.3), cached the same way.
export {
  getHighlightedNews,
  getNewsArticle,
  getNewsPage,
  listNewsPaths,
} from "./services/cached-news";
export type { NewsArticle, NewsCard, NewsImage } from "./services/news";
export { getHomePage } from "./services/home-page";
// Drafts, for logged-in staff on the admin host only (Task 5.1).
export { findPagePreview, type PagePreview } from "./services/page-preview";
// Header, footer and legal details (Task 5.2): cached for the sites, straight from the database for previews.
export { findSiteFrame, getSiteFrame } from "./services/site-frame";
export { SiteLayout } from "./components/SiteLayout";
export { BreadcrumbLayout } from "./components/BreadcrumbLayout";
export { findRedirects, followRedirect, redirectOrNotFound } from "./services/redirects";
export { requestedSite } from "./services/requested-site";
export { PageContent } from "./components/PageContent";
export { PreviewRefresh } from "./components/PreviewRefresh";
