// Public interface of the `catalog` module: other modules import from here only (01_ARCHITECTURE.md §7).
export {
  CATALOG_PATH,
  catalogHref,
  hasFilters,
  NO_FILTERS,
  parseCatalogQuery,
  TRAINERS_PATH,
  type CatalogFilters,
  type CatalogQuery,
  type SearchParams,
} from "./catalog-query";
export { CATALOG_SITE, FORMATS, labelOf, LEVELS, THEMES, type Choice } from "./definitions";
export { formatDuration } from "./duration";
export { formatPrice, VAT_NOTE, type TrainingPrice } from "./price";
