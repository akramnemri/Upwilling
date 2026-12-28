"use client";

import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";

import { createPageViewReporter } from "./report-page-view";

/**
 * Tells the site that a page was shown (Task 5.8b), on arrival and at each navigation inside the site. Shows nothing,
 * writes nothing in the browser, and waits for the page to be loaded.
 */
export function PageViewCounter() {
  const path = usePathname();
  const [report] = useState(createPageViewReporter);

  useEffect(() => {
    if (document.readyState === "complete") {
      report(path);
      return;
    }
    const onLoad = () => {
      report(path);
    };
    window.addEventListener("load", onLoad, { once: true });
    return () => {
      window.removeEventListener("load", onLoad);
    };
  }, [path, report]);

  return null;
}
