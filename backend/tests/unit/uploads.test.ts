import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  IMAGE_CONTENT_TYPES,
  MAX_UPLOAD_BYTES,
  UPLOAD_FILENAME_REGEX,
  detectImageType,
  newUploadFilename,
  saveUpload,
} from "../../src/lib/uploads";

const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00]);
const JPEG = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
const GIF = Uint8Array.from([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 0x01, 0x00, 0x01, 0x00]);
const WEBP = Uint8Array.from([
  0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x20,
]);

describe("detectImageType", () => {
  it("detects PNG, JPEG, GIF and WebP from magic bytes", () => {
    expect(detectImageType(PNG)).toEqual({ ext: "png", contentType: "image/png" });
    expect(detectImageType(JPEG)).toEqual({ ext: "jpg", contentType: "image/jpeg" });
    expect(detectImageType(GIF)).toEqual({ ext: "gif", contentType: "image/gif" });
    expect(detectImageType(WEBP)).toEqual({ ext: "webp", contentType: "image/webp" });
  });

  it("rejects markup, script and SVG payloads regardless of claimed type", () => {
    const encoder = new TextEncoder();
    expect(detectImageType(encoder.encode("<svg xmlns=\"http://www.w3.org/2000/svg\">"))).toBeNull();
    expect(detectImageType(encoder.encode("<html><script>alert(1)</script>"))).toBeNull();
    expect(detectImageType(encoder.encode("<script>alert(1)</script>"))).toBeNull();
    expect(detectImageType(encoder.encode("plain text"))).toBeNull();
  });

  it("rejects truncated or empty buffers", () => {
    expect(detectImageType(new Uint8Array())).toBeNull();
    expect(detectImageType(PNG.subarray(0, 7))).toBeNull();
    expect(detectImageType(JPEG.subarray(0, 2))).toBeNull();
    expect(detectImageType(new TextEncoder().encode("GIF88a"))).toBeNull();
    expect(detectImageType(new TextEncoder().encode("RIFF\u0000\u0000\u0000\u0000WAVE"))).toBeNull();
  });
});

describe("upload filenames", () => {
  it("generates random UUID names that match the serving allow-list", () => {
    const first = newUploadFilename({ ext: "png", contentType: "image/png" });
    const second = newUploadFilename({ ext: "png", contentType: "image/png" });
    expect(first).not.toBe(second);
    expect(first).toMatch(UPLOAD_FILENAME_REGEX);
    expect(first.endsWith(".png")).toBe(true);
  });

  it("only treats safe generated names as servable", () => {
    expect(UPLOAD_FILENAME_REGEX.test("123e4567-e89b-12d3-a456-426614174000.webp")).toBe(true);
    expect(UPLOAD_FILENAME_REGEX.test("../../etc/passwd")).toBe(false);
    expect(UPLOAD_FILENAME_REGEX.test("123e4567-e89b-12d3-a456-426614174000.svg")).toBe(false);
    expect(UPLOAD_FILENAME_REGEX.test("not-a-uuid.png")).toBe(false);
  });

  it("exposes a content type for every supported extension", () => {
    expect(Object.keys(IMAGE_CONTENT_TYPES).sort()).toEqual(["gif", "jpg", "png", "webp"]);
    expect(MAX_UPLOAD_BYTES).toBe(2 * 1024 * 1024);
  });
});

describe("saveUpload", () => {
  it("creates the upload directory and writes the exact bytes", async () => {
    const dir = await mkdtemp(join(tmpdir(), "inkwell-upload-unit-"));
    try {
      const target = join(dir, "nested");
      const filename = newUploadFilename({ ext: "png", contentType: "image/png" });
      await saveUpload(target, filename, PNG);
      const written = await readFile(join(target, filename));
      expect(new Uint8Array(written)).toEqual(PNG);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
