"use client";

import { Alert } from "@upwilling/design-system/react";
import { useEffect, useRef, useState } from "react";

import { TURNSTILE_FIELD, TURNSTILE_SCRIPT_URL } from "./constants";

type TurnstileApi = {
  render: (container: HTMLElement, options: Record<string, unknown>) => string | undefined;
  reset: (widgetId: string) => void;
  remove: (widgetId: string) => void;
};

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

const SCRIPT_ID = "cf-turnstile-script";

/** Loads Cloudflare's script once per page (explicit rendering), only where a widget is shown. */
function loadTurnstile(): Promise<TurnstileApi> {
  if (window.turnstile !== undefined) {
    return Promise.resolve(window.turnstile);
  }
  return new Promise((resolve, reject) => {
    let script = document.getElementById(SCRIPT_ID) as HTMLScriptElement | null;
    if (script === null) {
      script = document.createElement("script");
      script.id = SCRIPT_ID;
      // Cloudflare asks for this exact address: never proxied or bundled.
      script.src = `${TURNSTILE_SCRIPT_URL}?render=explicit`;
      script.async = true;
      document.head.append(script);
    }
    script.addEventListener(
      "load",
      () => {
        if (window.turnstile === undefined) {
          reject(new Error("Turnstile did not start"));
        } else {
          resolve(window.turnstile);
        }
      },
      { once: true },
    );
    script.addEventListener("error", () => reject(new Error("Turnstile did not load")), {
      once: true,
    });
  });
}

interface TurnstileWidgetProps {
  siteKey: string;
  /** Checked again on the server (TURNSTILE_ACTIONS). */
  action: string;
  /**
   * A token works once. Pass the form's state: when it changes (an answer came back), the widget gets a new
   * token for the next try.
   */
  resetSignal: unknown;
}

/**
 * Cloudflare Turnstile inside a form (Task 3.4e). It adds the hidden `cf-turnstile-response` field; the server
 * action checks it. Most visitors see a short automatic check; Cloudflare asks some to click.
 */
export function TurnstileWidget({ siteKey, action, resetSignal }: Readonly<TurnstileWidgetProps>) {
  const container = useRef<HTMLDivElement>(null);
  const widgetId = useRef<string | undefined>(undefined);
  const [unavailable, setUnavailable] = useState(false);

  useEffect(() => {
    let cancelled = false;
    loadTurnstile()
      .then((api) => {
        if (cancelled || container.current === null) {
          return;
        }
        widgetId.current = api.render(container.current, {
          sitekey: siteKey,
          action,
          language: "fr",
          size: "flexible",
          "response-field-name": TURNSTILE_FIELD,
          callback: () => setUnavailable(false),
          "error-callback": () => setUnavailable(true),
        });
      })
      .catch(() => {
        if (!cancelled) {
          setUnavailable(true);
        }
      });
    return () => {
      cancelled = true;
      if (widgetId.current !== undefined) {
        window.turnstile?.remove(widgetId.current);
        widgetId.current = undefined;
      }
    };
  }, [siteKey, action]);

  useEffect(() => {
    if (widgetId.current !== undefined) {
      window.turnstile?.reset(widgetId.current);
    }
  }, [resetSignal]);

  return (
    <div className="w-full">
      <div ref={container} />
      {unavailable && (
        <Alert tone="warning" role="alert">
          La vérification anti-robot n’a pas pu se charger. Vérifiez votre connexion, puis rechargez
          la page.
        </Alert>
      )}
    </div>
  );
}
