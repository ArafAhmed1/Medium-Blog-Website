import { Link } from "react-router-dom";

interface LogoProps {
  className?: string;
  onClick?: () => void;
  tone?: "light" | "dark";
}

export function Logo({ className = "", onClick, tone = "light" }: LogoProps) {
  const dark = tone === "dark";
  return (
    <Link
      to="/"
      onClick={onClick}
      aria-label="Inkwell home"
      className={`group inline-flex items-center gap-2.5 ${className}`}
    >
      <span
        className={`flex h-8 w-8 items-center justify-center rounded-[10px] transition-transform duration-300 group-hover:-rotate-12 ${
          dark ? "bg-paper" : "bg-ink"
        }`}
      >
        <svg viewBox="0 0 24 24" className="h-[18px] w-[18px]" aria-hidden="true">
          <g stroke="#C94A2B" strokeWidth="2.4" strokeLinecap="round">
            <path d="M12 4.5v15" />
            <path d="M5.5 8.25l13 7.5" />
            <path d="M5.5 15.75l13-7.5" />
          </g>
          <circle cx="12" cy="12" r="2.5" fill={dark ? "#161513" : "#F6F2EA"} />
        </svg>
      </span>
      <span
        className={`font-serif text-[25px] font-semibold leading-none tracking-[-0.035em] ${
          dark ? "text-paper" : "text-ink"
        }`}
      >
        Inkwell<span className="text-accent">.</span>
      </span>
    </Link>
  );
}
