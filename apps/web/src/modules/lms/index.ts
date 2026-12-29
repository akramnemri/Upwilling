// Public interface of the `lms` module: other modules import from here only (01_ARCHITECTURE.md §7).
export { LMS_SITE } from "./definitions";
export {
  CLAIM_LINK_PATH,
  CLAIM_PATH,
  courseFileHref,
  courseHref,
  COURSES_PATH,
  lessonHref,
  OPENED_PARAM,
} from "./enrollments/definitions";
export type { AccessState, OutlineLesson, OutlineModule, Progress, Resume } from "./learner/rules";
