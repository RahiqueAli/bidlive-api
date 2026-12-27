import { pino } from "pino";

export const logger = pino({
  redact: ["req.headers.authorization", "req.headers.cookie"],
  level: process.env["LOG_LEVEL"] ?? "info",
  transport:
    process.env["NODE_ENV"] !== "production"
      ? { target: "pino-pretty" }
      : undefined,
});
