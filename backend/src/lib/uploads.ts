import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";

export const MAX_UPLOAD_BYTES = 2 * 1024 * 1024;

export type ImageExtension = "png" | "jpg" | "webp" | "gif";

export interface DetectedImage {
  ext: ImageExtension;
  contentType: string;
}

export const IMAGE_CONTENT_TYPES: Record<ImageExtension, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  webp: "image/webp",
  gif: "image/gif",
};

export const UPLOAD_FILENAME_REGEX = /^[0-9a-f-]{36}\.(png|jpg|webp|gif)$/;

function ascii(data: Uint8Array, start: number, end: number): string {
  return Buffer.from(data.subarray(start, end)).toString("ascii");
}

/**
 * Identifies an image from its magic bytes. The client-supplied filename and
 * Content-Type are ignored, so an HTML or SVG payload can never be stored and
 * later served back as an image.
 */
export function detectImageType(data: Uint8Array): DetectedImage | null {
  if (
    data.length >= 8 &&
    data[0] === 0x89 &&
    data[1] === 0x50 &&
    data[2] === 0x4e &&
    data[3] === 0x47 &&
    data[4] === 0x0d &&
    data[5] === 0x0a &&
    data[6] === 0x1a &&
    data[7] === 0x0a
  ) {
    return { ext: "png", contentType: IMAGE_CONTENT_TYPES.png };
  }

  if (data.length >= 3 && data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff) {
    return { ext: "jpg", contentType: IMAGE_CONTENT_TYPES.jpg };
  }

  if (data.length >= 6) {
    const signature = ascii(data, 0, 6);
    if (signature === "GIF87a" || signature === "GIF89a") {
      return { ext: "gif", contentType: IMAGE_CONTENT_TYPES.gif };
    }
  }

  if (data.length >= 12 && ascii(data, 0, 4) === "RIFF" && ascii(data, 8, 12) === "WEBP") {
    return { ext: "webp", contentType: IMAGE_CONTENT_TYPES.webp };
  }

  return null;
}

export function newUploadFilename(image: DetectedImage): string {
  return `${randomUUID()}.${image.ext}`;
}

export async function saveUpload(
  uploadDir: string,
  filename: string,
  data: Uint8Array,
): Promise<void> {
  await mkdir(uploadDir, { recursive: true });
  await writeFile(join(uploadDir, filename), data);
}
