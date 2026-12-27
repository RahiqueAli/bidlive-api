import { createServer } from "node:http";
import express from "express";
import path from "node:path";
import { existsSync } from "node:fs";
import app from "./app.js";
import { logger } from "./lib/logger.js";
import { attachRealtime } from "./lib/realtime.js";

const port = Number(process.env.PORT ?? 10000);
const web = path.resolve("web-dist");
if (existsSync(path.join(web, "index.html"))) {
  app.use(express.static(web));
  app.get(/^(?!\/api(?:\/|$)).*/, (_req, res) => res.sendFile(path.join(web, "index.html")));
}
const server = createServer(app);
app.locals.io = attachRealtime(server);
server.listen(port, () => logger.info({ port }, "Server listening"));
