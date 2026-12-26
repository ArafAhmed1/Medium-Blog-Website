import { Component, type ErrorInfo, type ReactNode } from "react";
import { RefreshCw, TriangleAlert } from "lucide-react";
import { buttonClass } from "./ui/buttonStyles";

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  error: Error | null;
}

/**
 * Catches render errors anywhere in the page tree and shows a calm recovery
 * screen instead of a blank tab. Errors are still reported to the console for
 * observability tooling.
 */
export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: unknown): ErrorBoundaryState {
    return { error: error instanceof Error ? error : new Error(String(error)) };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error("Inkwell UI error:", error, info.componentStack);
  }

  private handleRetry = (): void => {
    this.setState({ error: null });
  };

  render(): ReactNode {
    const { error } = this.state;
    if (!error) return this.props.children;

    return (
      <div
        role="alert"
        className="flex min-h-screen flex-col items-center justify-center bg-paper px-6 py-16 text-center"
      >
        <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-accent-soft text-accent-dark">
          <TriangleAlert className="h-6 w-6" aria-hidden="true" />
        </span>
        <span className="eyebrow mt-6 text-accent-dark">Something tore</span>
        <h1 className="mt-2 max-w-lg font-serif text-4xl font-medium tracking-[-0.03em] text-ink sm:text-5xl">
          This page hit a snag.
        </h1>
        <p className="mt-4 max-w-md text-sm leading-relaxed text-ink-soft">
          An unexpected error interrupted the page. Your data is safe — try again, or head back to
          the front page.
        </p>
        <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
          <button type="button" onClick={this.handleRetry} className={buttonClass("primary", "md")}>
            <RefreshCw className="h-4 w-4" aria-hidden="true" />
            Try again
          </button>
          <a href="/" className={buttonClass("secondary", "md")}>
            Back to home
          </a>
        </div>
      </div>
    );
  }
}
