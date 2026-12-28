/**
 * The visitor's refusal to be counted (Task 5.8b): the only thing the measurement ever writes in a browser, and only
 * after a click. Kept by the browser for this site alone, since each site has its own address.
 */
const KEY = "mesure-audience";
const REFUSED = "refusee";
const CHANGED = "mesure-audience-changee";

/** Unreadable storage counts as a refusal: a visitor who may have refused is not counted. */
export function hasRefused(): boolean {
  try {
    return window.localStorage.getItem(KEY) === REFUSED;
  } catch {
    return true;
  }
}

/** Says whether the browser kept the choice. */
export function saveRefusal(refused: boolean): boolean {
  try {
    if (refused) {
      window.localStorage.setItem(KEY, REFUSED);
    } else {
      window.localStorage.removeItem(KEY);
    }
  } catch {
    return false;
  }
  window.dispatchEvent(new Event(CHANGED));
  return hasRefused() === refused;
}

/** Calls `listener` when the choice changes, in this tab or another one. */
export function onRefusalChange(listener: () => void): () => void {
  window.addEventListener(CHANGED, listener);
  window.addEventListener("storage", listener);
  return () => {
    window.removeEventListener(CHANGED, listener);
    window.removeEventListener("storage", listener);
  };
}
