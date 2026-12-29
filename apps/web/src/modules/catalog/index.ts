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
export { type GroupRate } from "./company-orders/amounts";
export {
  COMPANY_ORDER_STATUS_LABELS,
  COMPANY_ORDERS_PATH,
  companyInvoiceHref,
  companyOrderHref,
  newCompanyOrderHref,
  PAYMENT_METHOD_LABELS,
  PAYMENT_PARAM,
  SESSION_PARAM,
} from "./company-orders/definitions";
export { formatEuros, formatPrice, VAT_NOTE, type TrainingPrice } from "./price";
export { RESERVATION_STATUS_LABELS, RESERVATIONS_PATH } from "./sessions/definitions";
export { formatMoment, formatSessionDates } from "./sessions/session-dates";
