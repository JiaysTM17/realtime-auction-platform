import { config } from "./config.js";
import { pool } from "./db.js";
import { buildServer } from "./server.js";

async function main() {
  const app = await buildServer();
  await app.listen({ port: config.PORT, host: "0.0.0.0" });

  const shutdown = async (signal: string) => {
    app.log.info({ signal }, "Shutting down API server");
    await app.close().catch(() => undefined);
    await pool.end().catch(() => undefined);
    process.exit(0);
  };

  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
