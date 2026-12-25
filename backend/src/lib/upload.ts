import type { RequestHandler } from "express";
import multer from "multer";
import { keepActor } from "./actor";
import { badRequest } from "./errors";

const MB = 1024 * 1024;

const one = (limits: multer.Options["limits"]): RequestHandler => {
  const read = multer({ storage: multer.memoryStorage(), limits: { files: 1, fields: 5, ...limits } }).single("file");
  return (req, res, next) => read(req, res, keepActor(next));
};
/** One PDF, kept in memory until it has been looked at. */
export const pdfUpload = one({ fileSize: 8 * MB, fieldSize: 200_000 });
export const csvUpload = one({ fileSize: 12 * MB });

/** The name and type of an upload are whatever the sender says; the first bytes aren't. */
export function assertPdf(file: Buffer) {
  if (!file.subarray(0, 1024).includes("%PDF-")) throw badRequest("Only PDF resumes are supported");
}
