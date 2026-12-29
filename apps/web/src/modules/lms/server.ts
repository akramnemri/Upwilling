// Server entry of the `lms` module: what the application's routes use.
export { LessonContent } from "./components/LessonContent";
export { findLessonPreview, type LessonPreview } from "./services/lesson-preview";
// Access of the learners (Task 8.2).
export { ClaimCourseForm } from "./components/claim-course-form";
export { serveCourseFile } from "./server/serve-course-file";
export { anonymizeEnrollments, exportEnrollments } from "./services/enrollment-data";
export { keepPendingLink, pendingLink } from "./server/pending-link";
// The learner space (Task 8.3).
export { CourseOutline, CourseProgress, LessonNavigation } from "./components/learner-course";
export { LessonDoneForm } from "./components/lesson-done-form";
export {
  findCourseMaterials,
  findFollowedCourse,
  findLessonPage,
  findMyCourses,
  type CourseMaterial,
  type MyCourse,
} from "./services/learner-space";
export {
  eraseLessonProgress,
  exportLearningSteps,
  exportLessonProgress,
  recordOpening,
} from "./services/lesson-progress";
export { requireLmsSite } from "./services/lms-site";
