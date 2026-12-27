import type { Request, Response, RequestHandler, ErrorRequestHandler } from "express";
import { ZodError } from "zod";
import { logger } from "./logger.js";

export class ApiError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

// Express 4 does not forward rejected route promises to error middleware.
export const route = (handle: (req: Request, res: Response) => Promise<void>): RequestHandler =>
  (req, res, next) => { handle(req, res).catch(next); };

export const handleError: ErrorRequestHandler = (err, _req, res, next) => {
  if (res.headersSent) return next(err);
  if (err instanceof ApiError) {
    res.status(err.status).json({ message: err.message });
  } else if (err instanceof ZodError || err.type === "entity.parse.failed") {
    res.status(400).json({ message: "Invalid request" });
  } else if (err.type === "entity.too.large") {
    res.status(413).json({ message: "Request too large" });
  } else {
    logger.error({ code: err.code }, "API request failed");
    res.status(500).json({ message: "Internal server error" });
  }
};
