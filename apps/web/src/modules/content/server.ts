// Server entry of the `content` module: services that read the database through Payload. Kept apart from
// index.ts, which the proxy imports, so the proxy bundle never includes Payload.
export { findPublishedPage } from "./services/pages";
// What the public pages call (Task 3.5b): the same read, cached in the web container.
export { getPublishedPage } from "./services/cached-pages";
// News (Task 5.3), cached the same way.
export { getHighlightedNews, getNewsArticle, getNewsPage } from "./services/cached-news";
export type { NewsArticle, NewsCard } from "./services/news";
