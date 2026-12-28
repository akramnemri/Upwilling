// Payload entry of the `content` module: its collections, for payload.config.ts only. Kept apart from
// index.ts so the Payload CLI (migrations, type generation) never loads React components.
export { safeLinkFeature } from "./blocks/rich-text";
export { Media } from "./collections/media";
export { NavigationMenus } from "./collections/navigation";
export { News } from "./collections/news";
export { Pages } from "./collections/pages";
export { Redirects } from "./collections/redirects";
export { withPublicAddress } from "./collections/public-address";
