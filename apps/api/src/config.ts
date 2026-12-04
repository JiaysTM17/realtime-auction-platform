import { z } from "zod";

const EnvSchema = z.object({
  NODE_ENV: z.enum(["development", "staging", "production", "test"]).default("development"),
  PORT: z.coerce.number().int().default(3000),
  APP_BASE_URL: z.string().default("http://localhost:5173"),
  LOG_LEVEL: z.string().default("info"),
  DATABASE_URL: z.string().default("postgres://auction:auction_dev_pass@localhost:5432/auction_db"),
  DB_POOL_MAX: z.coerce.number().int().default(20),
  REDIS_URL: z.string().default("redis://localhost:6379"),
  SESSION_COOKIE_NAME: z.string().default("sid"),
  SESSION_TTL_HOURS: z.coerce.number().int().default(24),
  SESSION_SECRET: z.string().default("dev-session-secret-min-32-bytes-long"),
  LOCAL_UPLOAD_DIR: z.string().default("./uploads"),
  IMAGE_MAX_BYTES: z.coerce.number().int().default(5_242_880),
  SSE_HEARTBEAT_MS: z.coerce.number().int().default(10_000),
});

export const config = EnvSchema.parse(process.env);
