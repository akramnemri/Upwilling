// Payload entry of the `catalog` module: its collections, for payload.config.ts only (see content/payload.ts).
export { PublicSessions } from "./collections/public-sessions";
export { SeatReservations } from "./collections/seat-reservations";
export { TrainerProfiles } from "./collections/trainer-profiles";
export { Trainings } from "./collections/trainings";
export { ownReservationsOnAnySite, VISIBLE_SESSIONS } from "./access";
export { seatNotificationTask } from "./tasks/seat-notification";
