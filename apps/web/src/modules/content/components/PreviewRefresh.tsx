"use client";

import { RefreshRouteOnSave } from "@payloadcms/live-preview-react";
import { useRouter } from "next/navigation";
import { useEffect } from "react";

/**
 * Live preview (Task 5.1): the admin tells this page, shown in a frame, that the draft was saved; the page asks the
 * server for itself again. `adminOrigin` is the only origin listened to. The page's links lead to addresses of the
 * site, which do not exist on the admin host: they do nothing here, except links inside the page.
 */
export function PreviewRefresh({ adminOrigin }: Readonly<{ adminOrigin: string }>) {
  const router = useRouter();

  useEffect(() => {
    const keepOnPreview = (event: MouseEvent) => {
      const link = event.target instanceof Element ? event.target.closest("a[href]") : null;
      if (link !== null && !(link.getAttribute("href") ?? "").startsWith("#")) {
        event.preventDefault();
        event.stopPropagation();
      }
    };
    // Capture phase: before next/link starts its own navigation.
    document.addEventListener("click", keepOnPreview, true);
    return () => document.removeEventListener("click", keepOnPreview, true);
  }, []);

  return <RefreshRouteOnSave serverURL={adminOrigin} refresh={() => router.refresh()} />;
}
