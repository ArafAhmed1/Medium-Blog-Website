import { Link } from "react-router-dom";
import { ArrowLeft, Compass, PenLine } from "lucide-react";
import { useAuth } from "../context/auth-context";
import { usePageTitle } from "../hooks/usePageTitle";
import { buttonClass } from "../components/ui/buttonStyles";

export function NotFoundPage() {
  usePageTitle("Page not found");
  const { user } = useAuth();

  return (
    <section className="paper-grain relative overflow-hidden">
      <div className="pointer-events-none absolute left-1/2 top-10 h-72 w-72 -translate-x-1/2 rounded-full bg-accent/10 blur-3xl" aria-hidden="true" />
      <div className="container-ink relative flex min-h-[68vh] flex-col items-center justify-center py-20 text-center">
        <span
          className="font-serif text-[96px] font-medium italic leading-none tracking-[-0.06em] text-accent/25 sm:text-[140px]"
          aria-hidden="true"
        >
          404
        </span>
        <span className="eyebrow mt-3 text-accent-dark">Page not found</span>
        <h1 className="mt-3 max-w-2xl text-balance font-serif text-[40px] font-medium leading-[1.02] tracking-[-0.035em] text-ink sm:text-[54px]">
          This page is still a blank page.
        </h1>
        <p className="mt-4 max-w-md text-[15px] leading-relaxed text-ink-soft">
          The address may have changed, or the link might be mistyped. The journal is still right
          where you left it.
        </p>
        <div className="mt-8 flex flex-wrap justify-center gap-3">
          <Link to="/" className={buttonClass("primary", "md")}>
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            Back to the journal
          </Link>
          <Link to="/?tab=trending" className={buttonClass("secondary", "md")}>
            <Compass className="h-4 w-4" aria-hidden="true" />
            Browse trending stories
          </Link>
        </div>
        <Link
          to={user ? "/write" : "/signup"}
          className="mt-8 inline-flex items-center gap-1.5 text-[13px] font-semibold text-accent-dark transition-colors hover:text-accent"
        >
          <PenLine className="h-3.5 w-3.5" aria-hidden="true" />
          {user ? "Or start writing something new" : "Or create an account and start writing"}
        </Link>
      </div>
    </section>
  );
}
