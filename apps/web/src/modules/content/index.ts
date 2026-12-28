// Public interface of the `content` module: other modules import from here only (01_ARCHITECTURE.md §7).
export { brandForHost } from "./brand";
export { LegalTemplatePage } from "./components/LegalTemplatePage";
export { SiteFrame } from "./components/SiteFrame";
export { UnderConstructionPage } from "./components/UnderConstructionPage";
export { isIndexable, NO_INDEX_VALUE, X_ROBOTS_TAG_HEADER } from "./indexing";
export { isLegalPageSlug, legalPageSlugs, legalTemplate, PRIVACY_PAGE_SLUG } from "./legal-pages";
export { formatNewsDate, NEWS_PATH, newsHref, parseNewsPage } from "./news";
export { buildPageMetadata } from "./page-metadata";
export { HOME_PAGE_SLUG } from "./page-rules";
export { buildSiteChrome, type SiteChromeContent } from "./site-chrome";
export { buildRouteMetadata, buildSiteMetadata, type SiteRequest } from "./site-metadata";
export { UNDER_CONSTRUCTION, type UnderConstructionContent } from "./under-construction";
