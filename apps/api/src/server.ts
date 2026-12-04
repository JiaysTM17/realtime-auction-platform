import cookie from "@fastify/cookie";
import cors from "@fastify/cors";
import multipart from "@fastify/multipart";
import rateLimit from "@fastify/rate-limit";
import Fastify, { type FastifyInstance } from "fastify";
import { randomUUID } from "node:crypto";
import { config } from "./config.js";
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
      return typeof incoming === "string" && incoming.length > 0 ? incoming : randomUUID();
    },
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
