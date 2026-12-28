// Public interface of the `notifications` module (01_ARCHITECTURE.md §7): email templates and sending jobs.
export {
  queueEmail,
  SEND_EMAIL_TASK,
  sendSiteEmail,
  type SendEmailInput,
} from "./tasks/send-email";
export { EMAIL_TEMPLATES, type EmailContent, type EmailTemplate } from "./templates";
