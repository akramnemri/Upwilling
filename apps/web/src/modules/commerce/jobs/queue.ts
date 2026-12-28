/**
 * The queue of payment events (ADR-007, update 2026-12-28). The worker empties it before any other, so a backlog of
 * emails or page refreshes never makes a customer wait for what they paid.
 */
export const PAYMENTS_QUEUE = "payments";
