// Payload entry of the `content` module: its collections, for payload.config.ts only. Kept apart from
// index.ts so the Payload CLI (migrations, type generation) never loads React components.
export { Media } from "./collections/media";
export { News } from "./collections/news";
export { Pages } from "./collections/pages";
