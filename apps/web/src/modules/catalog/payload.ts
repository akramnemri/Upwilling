// Payload entry of the `catalog` module: its collections, for payload.config.ts only (see content/payload.ts).
export { CompanyOrders } from "./collections/company-orders";
export { PublicSessions } from "./collections/public-sessions";
export { SeatReservations } from "./collections/seat-reservations";
export { TrainerProfiles } from "./collections/trainer-profiles";
export { Trainings } from "./collections/trainings";
export { ownCompanyOrdersOnAnySite, ownReservationsOnAnySite, VISIBLE_SESSIONS } from "./access";
export {
  applyOrderToCompanySeats,
  type ConfirmedSeatsHandler,
} from "./services/company-order-payment";
export { findConfirmedAttendance } from "./services/confirmed-attendance";
export { companyOrderNoticeTask } from "./tasks/company-order-notice";
export { seatNotificationTask } from "./tasks/seat-notification";
