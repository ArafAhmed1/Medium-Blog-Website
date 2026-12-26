import { describe, expect, it } from "vitest";
import { MAX_IMAGE_UPLOAD_BYTES, validateImageFile } from "./uploads";

function fakeFile(overrides: Partial<{ name: string; size: number; type: string }> = {}) {
  return { name: "cover.png", size: 1024, type: "image/png", ...overrides };
}

describe("validateImageFile", () => {
  it("accepts supported images within the size limit", () => {
    expect(validateImageFile(fakeFile())).toBeNull();
    expect(validateImageFile(fakeFile({ type: "image/jpeg" }))).toBeNull();
    expect(validateImageFile(fakeFile({ type: "image/webp" }))).toBeNull();
    expect(validateImageFile(fakeFile({ type: "image/gif" }))).toBeNull();
    expect(validateImageFile(fakeFile({ size: MAX_IMAGE_UPLOAD_BYTES }))).toBeNull();
  });

  it("rejects empty and oversized files", () => {
    expect(validateImageFile(fakeFile({ size: 0 }))).toBe("That file is empty.");
    expect(validateImageFile(fakeFile({ size: MAX_IMAGE_UPLOAD_BYTES + 1 }))).toBe(
      "Images must be 2 MB or smaller.",
    );
  });

  it("rejects unsupported MIME types but leaves unknown browser types to the server", () => {
    expect(validateImageFile(fakeFile({ type: "image/svg+xml" }))).toBe(
      "Upload a PNG, JPEG, WebP, or GIF image.",
    );
    expect(validateImageFile(fakeFile({ type: "application/pdf" }))).toBe(
      "Upload a PNG, JPEG, WebP, or GIF image.",
    );
    expect(validateImageFile(fakeFile({ type: "" }))).toBeNull();
  });
});
