/**
 * Videos a lesson may link to (01_ARCHITECTURE.md §12: allowlisted providers). The address is rebuilt from the video's
 * id, so nothing else typed in the field (tracking parameters, another host) reaches the page.
 */
export type VideoLink = { readonly provider: "YouTube" | "Vimeo"; readonly href: string };

export const VIDEO_LINK_ERROR =
  "Collez l’adresse d’une vidéo YouTube ou Vimeo, par exemple https://www.youtube.com/watch?v=…";

const YOUTUBE_HOSTS: ReadonlySet<string> = new Set([
  "www.youtube.com",
  "youtube.com",
  "m.youtube.com",
  "www.youtube-nocookie.com",
]);
const VIMEO_HOSTS: ReadonlySet<string> = new Set(["vimeo.com", "www.vimeo.com"]);

/** The video at this address, or null for anything that is not one video of an accepted provider. */
export function parseVideoLink(value: unknown): VideoLink | null {
  const url = typeof value === "string" ? URL.parse(value.trim()) : null;
  if (url?.protocol !== "https:") {
    return null;
  }
  if (url.host === "youtu.be") {
    return youtube(url.pathname.slice(1));
  }
  if (YOUTUBE_HOSTS.has(url.host)) {
    const inPath = /^\/(?:embed|shorts|live)\/([^/]+)$/.exec(url.pathname)?.[1];
    return youtube(url.pathname === "/watch" ? url.searchParams.get("v") : inPath);
  }
  if (VIMEO_HOSTS.has(url.host)) {
    // The second part is the key of an unlisted video.
    return /^\/\d{1,12}(?:\/[\da-f]{6,20})?$/.test(url.pathname)
      ? { provider: "Vimeo", href: `https://vimeo.com${url.pathname}` }
      : null;
  }
  return null;
}

function youtube(id: string | null | undefined): VideoLink | null {
  return typeof id === "string" && /^[\w-]{11}$/.test(id)
    ? { provider: "YouTube", href: `https://www.youtube.com/watch?v=${id}` }
    : null;
}
