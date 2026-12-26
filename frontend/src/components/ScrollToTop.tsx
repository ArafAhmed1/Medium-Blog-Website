import { useEffect } from "react";
import { useLocation } from "react-router-dom";

/** Resets scroll position on route changes, mirroring a multi-page site. */
export function ScrollToTop() {
  const { pathname, search, hash } = useLocation();

  useEffect(() => {
    if (hash) return;
    window.scrollTo({ top: 0, left: 0, behavior: "auto" });
  }, [pathname, search, hash]);

  return null;
}

/** Thin vermilion progress bar pinned just below the sticky navbar. */
export function ReadingProgress() {
  useEffect(() => {
    let frame = 0;

    function update() {
      frame = 0;
      const article = document.getElementById("story-body");
      if (!article) return;
      const rect = article.getBoundingClientRect();
      const scrollable = rect.height - window.innerHeight * 0.55;
      const scrolled = Math.min(Math.max(-rect.top + window.innerHeight * 0.28, 0), Math.max(scrollable, 1));
      const progress = scrollable > 0 ? Math.min(1, Math.max(0, scrolled / scrollable)) : 0;
      document.documentElement.style.setProperty("--reading-progress", String(progress));
    }

    function onScroll() {
      if (!frame) frame = window.requestAnimationFrame(update);
    }

    update();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
      if (frame) window.cancelAnimationFrame(frame);
      document.documentElement.style.removeProperty("--reading-progress");
    };
  }, []);

  return (
    <div
      className="pointer-events-none fixed inset-x-0 top-[67px] z-40 h-[2.5px] origin-left bg-accent"
      style={{ transform: "scaleX(var(--reading-progress, 0))" }}
      aria-hidden="true"
    />
  );
}
