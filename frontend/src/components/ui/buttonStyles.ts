export type ButtonVariant = "primary" | "secondary" | "ghost" | "accent" | "danger" | "outline";
export type ButtonSize = "sm" | "md" | "lg" | "icon" | "icon-sm";

const base =
  "inline-flex items-center justify-center gap-2 rounded-full font-semibold whitespace-nowrap select-none transition-all duration-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-45 disabled:cursor-not-allowed disabled:pointer-events-none active:scale-[0.98]";

const variants: Record<ButtonVariant, string> = {
  primary:
    "bg-ink text-paper hover:bg-[#2b2824] shadow-[0_10px_24px_-14px_rgba(22,21,19,0.9)]",
  secondary:
    "border border-line-strong bg-paper-light text-ink hover:border-ink/40 hover:bg-paper",
  ghost: "text-ink-soft hover:bg-paper-deep hover:text-ink",
  accent: "bg-accent text-white hover:bg-accent-dark shadow-[0_10px_24px_-14px_rgba(201,74,43,0.9)]",
  danger: "border border-red-200 bg-red-50 text-red-700 hover:bg-red-100",
  outline: "border border-ink/20 text-ink hover:border-ink hover:bg-ink hover:text-paper",
};

const sizes: Record<ButtonSize, string> = {
  sm: "h-9 px-4 text-[13px]",
  md: "h-11 px-5 text-sm",
  lg: "h-12 px-6 text-[15px]",
  icon: "h-10 w-10 p-0",
  "icon-sm": "h-8 w-8 p-0",
};

export function buttonClass(
  variant: ButtonVariant = "primary",
  size: ButtonSize = "md",
  extra = "",
): string {
  return `${base} ${variants[variant]} ${sizes[size]} ${extra}`.trim();
}

export const inputClass =
  "w-full rounded-xl border border-line bg-paper-light px-4 py-3 text-[15px] text-ink placeholder:text-ink-muted/70 transition-colors focus:border-ink/50 focus:outline-none focus:ring-4 focus:ring-ink/5 disabled:opacity-60";

export const labelClass = "mb-2 block text-[13px] font-semibold text-ink-soft";
