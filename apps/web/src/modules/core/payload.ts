// Payload entry of the `core` module: its collections, job tasks and the hooks other modules' collections use, for
// Payload configuration code only (see content/payload.ts).
export { SiteSettings } from "./collections/site-settings";
export { Tenants } from "./collections/tenants";
export { Users } from "./collections/users";
export { refuseSecondDocument } from "./collections/one-per-site";
export {
  rememberLiveBeforeChange,
  rememberLivePageBeforeChange,
  revalidateAfterChange,
  revalidateAfterDelete,
  revalidateMediaAfterChange,
  revalidateMediaAfterDelete,
  revalidateNavigationAfterChange,
  revalidatePageAfterChange,
  revalidatePageAfterDelete,
  revalidateRedirectsAfterChange,
  revalidateRedirectsAfterDelete,
} from "./revalidation/hooks";
export { revalidateTask } from "./revalidation/task";
// For job tasks that write links in emails. Not in index.ts, which the proxy imports: it reads the environment.
export { siteUrl } from "./tenancy/site-url";
export { deleteOldJobs, jobsCollectionOverrides } from "./collections/payload-jobs";
