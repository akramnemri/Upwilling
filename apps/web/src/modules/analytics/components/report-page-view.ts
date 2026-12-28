import { isCountedArea, PAGE_VIEW_PATH, type PageView } from "../page-views";
import { hasRefused } from "./refusal";

/** Host of the page that led here (with its port, if any: the server then drops it), never the address itself. */
function referrerHost(): string | undefined {
  try {
    const { protocol, host } = new URL(document.referrer);
    return protocol === "https:" || protocol === "http:" ? host : undefined;
  } catch {
    // No referrer, the usual case.
    return undefined;
  }
}

/** Sends the pages a visitor opens during one visit (Task 5.8b). One per loaded document: it remembers the last page. */
export function createPageViewReporter(): (path: string) => void {
  let last: string | null = null;
  return (path) => {
    if (last === path || !isCountedArea(path) || hasRefused()) {
      return;
    }
    // The browser keeps the same referrer during the whole visit: it belongs to the first page only.
    const referrer = last === null ? referrerHost() : undefined;
    last = path;
    const view: PageView = { path, ...(referrer === undefined ? {} : { referrer }) };
    // Without cookies; `keepalive` lets it finish if the visitor leaves at once.
    fetch(PAGE_VIEW_PATH, {
      method: "POST",
      body: JSON.stringify(view),
      credentials: "omit",
      keepalive: true,
      referrerPolicy: "origin",
    }).catch(() => {
      // A view that is not counted is nobody's problem, least of all the visitor's.
    });
  };
}
