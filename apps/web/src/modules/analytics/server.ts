// Server entry of the `analytics` module (ADR-028): the other modules record their events through it.
export type { AnalyticsEvent, AnalyticsEventName } from "./definitions";
export { recordEvent } from "./services/record-event";
// Page counters (Task 5.8b): what the `/mesure` route calls.
export { receivePageView } from "./services/receive-page-view";
