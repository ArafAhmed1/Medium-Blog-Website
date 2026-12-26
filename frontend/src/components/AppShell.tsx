import { useCallback, useEffect, useState } from "react";
import { Link, Outlet, useLocation } from "react-router-dom";
import { Navbar } from "./Navbar";
import { Logo } from "./Logo";
import { CommandPalette } from "./CommandPalette";

const footerColumns = [
  {
    heading: "Read",
    links: [
      { label: "Latest stories", to: "/" },
      { label: "Trending", to: "/?tab=trending" },
      { label: "Following", to: "/?tab=following" },
    ],
  },
  {
    heading: "Write",
    links: [
      { label: "New story", to: "/write" },
      { label: "Your stories", to: "/dashboard" },
      { label: "Reading list", to: "/bookmarks" },
    ],
  },
  {
    heading: "Account",
    links: [
      { label: "Sign in", to: "/signin" },
      { label: "Create account", to: "/signup" },
      { label: "Settings", to: "/settings" },
    ],
  },
];

function Footer() {
  return (
    <footer className="mt-24 bg-ink text-paper">
      <div className="container-ink py-14 md:py-16">
        <div className="grid gap-12 border-b border-white/10 pb-12 lg:grid-cols-[1.25fr_1fr]">
          <div>
            <Logo tone="dark" />
            <p className="mt-6 max-w-md font-serif text-3xl font-medium leading-[1.18] tracking-[-0.02em] text-paper md:text-[38px]">
              Good writing deserves a quiet place to land.
            </p>
            <p className="mt-4 max-w-md text-sm leading-relaxed text-paper/55">
              Essays on software, design, product, and the craft of building things — from people
              who care about the details.
            </p>
          </div>

          <div className="grid grid-cols-2 gap-8 sm:grid-cols-3">
            {footerColumns.map((column) => (
              <div key={column.heading}>
                <h3 className="eyebrow text-paper/40">{column.heading}</h3>
                <ul className="mt-4 space-y-2.5">
                  {column.links.map((link) => (
                    <li key={link.to}>
                      <Link
                        to={link.to}
                        className="text-sm text-paper/70 transition-colors hover:text-paper"
                      >
                        {link.label}
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </div>

        <div className="flex flex-col gap-2 pt-6 text-xs text-paper/40 sm:flex-row sm:items-center sm:justify-between">
          <p>© {new Date().getFullYear()} Inkwell. A full-stack publishing project.</p>
          <p className="font-mono text-[11px] tracking-wide">Express · Prisma · PostgreSQL · React</p>
        </div>
      </div>
    </footer>
  );
}

export function AppShell() {
  const location = useLocation();
  const isEditor = location.pathname.startsWith("/write");
  const [searchOpen, setSearchOpen] = useState(false);
  const openSearch = useCallback(() => setSearchOpen(true), []);
  const closeSearch = useCallback(() => setSearchOpen(false), []);

  // A palette selection navigates, so close the overlay whenever the route
  // changes (including browser back/forward while it is open).
  useEffect(() => {
    setSearchOpen(false);
  }, [location.pathname, location.search]);

  return (
    <div className="flex min-h-screen flex-col">
      <a href="#main-content" className="skip-link">
        Skip to content
      </a>
      <Navbar onOpenSearch={openSearch} />
      <main id="main-content" tabIndex={-1} className="flex-1 focus:outline-none">
        <Outlet />
      </main>
      {isEditor ? null : <Footer />}
      <CommandPalette open={searchOpen} onOpen={openSearch} onClose={closeSearch} />
    </div>
  );
}
