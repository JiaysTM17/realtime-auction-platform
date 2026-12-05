import cookie from "@fastify/cookie";
import cors from "@fastify/cors";
import multipart from "@fastify/multipart";
import rateLimit from "@fastify/rate-limit";
import Fastify, { type FastifyInstance } from "fastify";
import { randomUUID } from "node:crypto";
import { config } from "./config.js";
import { AppError, sendError } from "./lib/errors.js";
import { authRoutes } from "./routes/auth.js";
import { auctionRoutes } from "./routes/auctions.js";
import { bidRoutes } from "./routes/bids.js";
import { eventRoutes } from "./routes/events.js";
import { imageRoutes } from "./routes/images.js";
import { operationRoutes } from "./routes/operations.js";
import { orderRoutes } from "./routes/orders.js";

export async function buildServer(): Promise<FastifyInstance> {
  const app = Fastify({
    logger: {
      level: config.LOG_LEVEL,
      redact: ["req.headers.cookie", "req.headers.authorization", "req.headers['x-csrf-token']"],
    },
    genReqId: (req) => {
      const incoming = req.headers["x-correlation-id"];
      return typeof incoming === "string" &&
        incoming.length > 0 &&
        incoming.length <= 128 &&
        /^[a-zA-Z0-9._-]+$/.test(incoming)
        ? incoming
        : randomUUID();
    },
  });

  app.addHook("onSend", async (req, reply) => {
    reply.header("x-correlation-id", String(req.id));
    reply.header("x-content-type-options", "nosniff");
    reply.header("x-frame-options", "DENY");
    reply.header("referrer-policy", "no-referrer");
  });

  app.setErrorHandler((err, req, reply) => {
    if (err instanceof AppError) {
      return sendError(req, reply, err.httpStatus, err.code, err.message, err.extras);
    }
    const fastifyErr = err as { statusCode?: number; code?: string; message?: string };
    if (fastifyErr.statusCode === 429) {
      return sendError(req, reply, 429, "RATE_LIMITED", "Thao tác quá nhanh, vui lòng thử lại sau.");
    }
    if (fastifyErr.code === "FST_REQ_FILE_TOO_LARGE") {
      return sendError(req, reply, 422, "INVALID_INPUT", "Kích thước ảnh phải từ 1 byte đến 5 MB.");
    }
    req.log.error({ err, correlationId: String(req.id) }, "Unhandled server error");
    return sendError(req, reply, 500, "TEMPORARY_FAILURE", "Lỗi hệ thống tạm thời, vui lòng thử lại sau.");
  });

  await app.register(cookie);
  await app.register(cors, {
    origin: config.APP_BASE_URL,
    credentials: true,
  });
  await app.register(multipart);
  await app.register(rateLimit, {
    global: false,
  });

  app.get("/healthz", async () => ({ status: "ok" }));

  await app.register(authRoutes);
  await app.register(imageRoutes);
  await app.register(auctionRoutes);
  await app.register(bidRoutes);
  await app.register(eventRoutes);
  await app.register(orderRoutes);
  await app.register(operationRoutes);

  return app;
}
