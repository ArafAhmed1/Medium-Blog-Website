import { useEffect } from "react";

/** Sets the document title for the active page. */
export function usePageTitle(title?: string): void {
  useEffect(() => {
    document.title = title ? `${title} — Inkwell` : "Inkwell — Ideas worth sitting with";
    return () => {
      document.title = "Inkwell — Ideas worth sitting with";
    };
  }, [title]);
}
