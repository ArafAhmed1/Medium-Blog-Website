import { Router, type RequestHandler } from "express";
import multer from "multer";
import type { UploadResponse } from "@inkwell/common";
import { ApiError } from "../lib/errors";
import {
  MAX_UPLOAD_BYTES,
  detectImageType,
  newUploadFilename,
} from "../lib/uploads";
import { createOptionalAuth, createRequireAuth } from "../middleware/auth";
import { rateLimit } from "../middleware/rateLimit";
import type { AppDeps } from "../types";

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_UPLOAD_BYTES, files: 1 },
});

function isMulterError(error: unknown): error is Error & { code?: string } {
  return error instanceof Error && error.name === "MulterError";
}

/** Parses the multipart `file` field into memory and maps parser errors to ApiError. */
const singleImageUpload: RequestHandler = (req, res, next) => {
  upload.single("file")(req, res, (error: unknown) => {
    if (!error) {
      next();
      return;
    }
    if (isMulterError(error) && error.code === "LIMIT_FILE_SIZE") {
      next(new ApiError(413, "FILE_TOO_LARGE", "Images must be 2 MB or smaller."));
      return;
    }
    next(ApiError.badRequest("INVALID_UPLOAD", "The upload couldn't be read."));
  });
};

export function createUploadRouter(deps: AppDeps): Router {
  const { config } = deps;
  const router = Router();
  const requireAuth = createRequireAuth(deps);

  router.use(createOptionalAuth(deps));

  router.post(
    "/image",
    requireAuth,
    rateLimit(config, { scope: "upload", windowMs: 60_000, max: 20 }),
    singleImageUpload,
    async (req, res) => {
      const contentType = req.get("content-type") ?? "";
      if (!contentType.toLowerCase().startsWith("multipart/form-data")) {
        throw ApiError.unprocessable(
          "INVALID_UPLOAD",
          "Send the image as multipart/form-data using the \"file\" field.",
        );
      }

      const file = req.file;
      if (!file) {
        throw ApiError.unprocessable("MISSING_FILE", "Attach an image in the \"file\" field.");
      }
      if (file.size === 0) {
        throw ApiError.unprocessable("EMPTY_FILE", "That file is empty.");
      }
      if (file.size > MAX_UPLOAD_BYTES) {
        throw new ApiError(413, "FILE_TOO_LARGE", "Images must be 2 MB or smaller.");
      }

      const buffer = new Uint8Array(file.buffer);
      const detected = detectImageType(buffer);
      if (!detected) {
        throw ApiError.unprocessable(
          "UNSUPPORTED_IMAGE",
          "Upload a PNG, JPEG, WebP, or GIF image.",
        );
      }

      const filename = newUploadFilename(detected);
      await deps.prisma.upload.create({
        data: {
          filename,
          contentType: detected.contentType,
          size: buffer.byteLength,
          data: Buffer.from(buffer),
        },
      });

      const response: UploadResponse = {
        upload: {
          url: `${config.publicApiUrl}/uploads/${filename}`,
          filename,
          contentType: detected.contentType,
          size: buffer.byteLength,
        },
      };
      res.status(201).json(response);
    },
  );

  return router;
}
