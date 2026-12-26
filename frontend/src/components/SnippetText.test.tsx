import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { SnippetText } from "./SnippetText";

describe("SnippetText", () => {
  it("highlights «»-delimited matches without showing the markers", () => {
    const { container } = render(
      <SnippetText text="Postgres «full-text» search beats «LIKE» queries" className="snippet" />,
    );

    const marks = container.querySelectorAll("mark");
    expect(Array.from(marks, (mark) => mark.textContent)).toEqual(["full-text", "LIKE"]);
    expect(screen.getByText(/beats/)).toBeInTheDocument();
    expect(container.textContent).toBe("Postgres full-text search beats LIKE queries");
    expect(container.textContent).not.toContain("«");
    expect(container.querySelector("p")).toHaveClass("snippet");
  });

  it("renders plain text without any marks when nothing matched", () => {
    const { container } = render(<SnippetText text="Just an excerpt." />);
    expect(container.querySelectorAll("mark")).toHaveLength(0);
    expect(container).toHaveTextContent("Just an excerpt.");
  });
});
