// Server entry of the `analytics` module (ADR-028): the other modules record their events through it.
export type { AnalyticsEvent, AnalyticsEventName } from "./definitions";
export { recordEvent } from "./services/record-event";
// Page counters (Task 5.8b): what the `/mesure` route calls.
export { receivePageView } from "./services/receive-page-view";
// For the reports of the modules whose events these are (Task 7.5): already rounded where the counters must be.
export { isObviousBot } from "./page-views";
export { formatMonth, reportMonths } from "./report";
export { findViewsOf } from "./services/audience-report";
export { countKeptEvents } from "./services/count-kept-events";
export { countEvents, type CountedEvents } from "./services/count-events";
