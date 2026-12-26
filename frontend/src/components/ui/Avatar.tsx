import { useState } from "react";
import { paletteFor, initials } from "../../lib/format";

type AvatarSize = "xs" | "sm" | "md" | "lg" | "xl";

const sizeClasses: Record<AvatarSize, string> = {
  xs: "h-6 w-6 text-[9px]",
  sm: "h-8 w-8 text-[11px]",
  md: "h-10 w-10 text-xs",
  lg: "h-14 w-14 text-base",
  xl: "h-24 w-24 text-2xl md:h-32 md:w-32 md:text-4xl",
};

interface AvatarProps {
  name: string;
  src?: string | null;
  size?: AvatarSize;
  className?: string;
}

/**
 * Initials-first avatar with an optional image. If the image fails to load,
 * the initials fall back gracefully — no broken-image icons.
 */
export function Avatar({ name, src, size = "md", className = "" }: AvatarProps) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const palette = paletteFor(name || "Anonymous");
  const showImage = Boolean(src) && failedSrc !== src;

  return (
    <span
      className={`relative inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full font-bold tracking-wide select-none ${sizeClasses[size]} ${className}`}
      style={
        showImage
          ? undefined
          : {
              background: `linear-gradient(135deg, ${palette.from}, ${palette.to})`,
              color: palette.ink,
            }
      }
      aria-hidden="true"
    >
      {showImage && src ? (
        <img
          src={src}
          alt=""
          loading="lazy"
          className="h-full w-full object-cover"
          onError={() => setFailedSrc(src)}
        />
      ) : (
        initials(name || "Anonymous")
      )}
    </span>
  );
}
