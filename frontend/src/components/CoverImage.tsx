import { useState } from "react";
import { paletteFor } from "../lib/format";

interface CoverImageProps {
  src?: string | null;
  seed: string;
  alt?: string;
  className?: string;
  priority?: boolean;
}

/**
 * Renders cover art with a designed fallback. Covers are stored as URLs, so a
 * missing or unreachable image never leaves an ugly empty box in the layout.
 */
export function CoverImage({ src, seed, alt = "", className = "", priority = false }: CoverImageProps) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const palette = paletteFor(seed);
  const showImage = Boolean(src) && failedSrc !== src;
  const initial = seed.trim().charAt(0).toUpperCase() || "I";

  return (
    <div className={`relative isolate overflow-hidden bg-paper-deep ${className}`}>
      {showImage && src ? (
        <img
          src={src}
          alt={alt}
          loading={priority ? "eager" : "lazy"}
          fetchPriority={priority ? "high" : "auto"}
          className="h-full w-full object-cover transition-transform duration-700 ease-out group-hover:scale-[1.04]"
          onError={() => setFailedSrc(src)}
        />
      ) : (
        <div
          className="absolute inset-0"
          style={{ background: `linear-gradient(135deg, ${palette.from} 0%, ${palette.to} 100%)` }}
          aria-hidden="true"
        >
          <div
            className="absolute -right-10 -top-16 h-48 w-48 rounded-full border"
            style={{ borderColor: `${palette.ink}33` }}
          />
          <div
            className="absolute -right-4 -top-10 h-36 w-36 rounded-full"
            style={{ background: `${palette.ink}14` }}
          />
          <div
            className="absolute -bottom-16 -left-8 h-52 w-52 rounded-full"
            style={{ background: `radial-gradient(circle at 35% 30%, ${palette.ink}2e, transparent 65%)` }}
          />
          <span
            className="absolute bottom-3 left-5 font-serif text-5xl font-medium italic leading-none md:text-6xl"
            style={{ color: palette.ink }}
          >
            {initial}
          </span>
          <span
            className="absolute right-4 top-4 text-[9px] font-bold uppercase tracking-[0.28em] opacity-50"
            style={{ color: palette.ink }}
          >
            Inkwell
          </span>
        </div>
      )}
      {src ? (
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/10 via-transparent to-transparent" />
      ) : null}
    </div>
  );
}
