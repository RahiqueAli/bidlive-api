import type { Server as HttpServer } from "node:http";
import { Server } from "socket.io";
import { session } from "./session.js";
import { settleAuctions } from "./market.js";
import { logger } from "./logger.js";

export function attachRealtime(server: HttpServer) {
  const io = new Server(server, { path: "/api/socket.io", transports: ["websocket"] });
  io.use((socket, next) => {
    session(socket.handshake.auth?.token).then(user => {
      socket.data.user = user;
      next();
    }).catch(() => next(new Error("Not authenticated")));
  });
  io.on("connection", socket => {
    const { id, expires } = socket.data.user;
    socket.join("user:" + id);
    const checkExpiry = setInterval(() => {
      if (Date.now() >= expires * 1000) socket.disconnect(true);
    }, 10000);
    socket.once("disconnect", () => clearInterval(checkExpiry));
  });

  let busy = false;
  let retryAfter = 0;
  async function tick() {
    if (busy || Date.now() < retryAfter) return;
    busy = true;
    try {
      await settleAuctions(io);
    } catch (error) {
      retryAfter = Date.now() + 30000;
      logger.error({ err: error }, "Could not process auction deadlines. Check PostgreSQL and db:migrate.");
    } finally {
      busy = false;
    }
  }
  const timer = setInterval(tick, 3000);
  timer.unref();
  server.once("close", () => clearInterval(timer));
  void tick();
  return io;
}
