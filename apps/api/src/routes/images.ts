import { randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import type { FastifyInstance } from "fastify";
import sharp from "sharp";
import { z } from "zod";
import { config } from "../config.js";

const UuidSchema = z.string().uuid();
import { pool } from "../db.js";
import { sendError } from "../lib/errors.js";
import { requireAuth, requireCsrf } from "../middleware/auth.js";

function detectImageMime(buf: Buffer): "image/jpeg" | "image/png" | null {
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return "image/jpeg";
  }
  if (
    buf.length >= 8 &&
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return "image/png";
  }
  return null;
}

export async function imageRoutes(app: FastifyInstance): Promise<void> {
  app.post(
    "/v1/images",
    { preHandler: [requireAuth, requireCsrf] },
    async (req, reply) => {
      const file = await req.file({ limits: { fileSize: config.IMAGE_MAX_BYTES } });
      if (!file) {
        return sendError(req, reply, 422, "INVALID_INPUT", "Vui lòng chọn tệp ảnh JPEG hoặc PNG.");
      }

      const rawBuffer = await file.toBuffer();
      if (rawBuffer.length === 0 || rawBuffer.length > config.IMAGE_MAX_BYTES) {
        return sendError(req, reply, 422, "INVALID_INPUT", "Kích thước ảnh phải từ 1 byte đến 5 MB.");
      }

      const detectedMime = detectImageMime(rawBuffer);
      if (!detectedMime) {
        return sendError(req, reply, 422, "INVALID_INPUT", "Chỉ chấp nhận ảnh JPEG hoặc PNG hợp lệ.");
      }

      // Re-encode qua sharp để xóa toàn bộ EXIF/GPS/metadata và chuẩn hóa kích thước
      const pipeline = sharp(rawBuffer).rotate().resize(2048, 2048, {
        fit: "inside",
        withoutEnlargement: true,
      });

      const cleanBuffer =
        detectedMime === "image/png"
          ? await pipeline.png({ compressionLevel: 8 }).toBuffer()
          : await pipeline.jpeg({ quality: 86, mozjpeg: true }).toBuffer();

      const imageId = randomUUID();
      const ext = detectedMime === "image/png" ? "png" : "jpg";
      const objectKey = `${imageId}.${ext}`;
      const uploadDir = resolve(config.LOCAL_UPLOAD_DIR);
      await mkdir(uploadDir, { recursive: true });
      await writeFile(join(uploadDir, objectKey), cleanBuffer);

      await pool.query(
        `INSERT INTO image (id, owner_id, object_key, mime_type, size_bytes, status)
         VALUES ($1, $2, $3, $4, $5, 'ready')`,
        [imageId, req.actor!.id, objectKey, detectedMime, cleanBuffer.length],
      );

      return reply.status(201).send({
        imageId,
        mimeType: detectedMime,
        sizeBytes: cleanBuffer.length,
        status: "ready",
      });
    },
  );

  app.get("/v1/images/:id", { preHandler: [requireAuth] }, async (req, reply) => {
    const { id } = req.params as { id: string };
    if (!UuidSchema.safeParse(id).success) {
      return sendError(req, reply, 404, "NOT_FOUND", "Không tìm thấy ảnh.");
    }
    const res = await pool.query<{
      owner_id: string;
      object_key: string;
      mime_type: string;
      auction_state: string | null;
    }>(
      `SELECT i.owner_id, i.object_key, i.mime_type, a.state AS auction_state
       FROM image i
       LEFT JOIN auction a ON a.id = i.auction_id
       WHERE i.id = $1 AND i.status = 'ready'`,
      [id],
    );

    const row = res.rows[0];
    if (!row) {
      return sendError(req, reply, 404, "NOT_FOUND", "Không tìm thấy ảnh.");
    }

    // Ảnh chưa gắn phiên hoặc phiên còn ở draft chỉ chủ sở hữu mới được xem
    const isPublic =
      row.auction_state !== null &&
      ["review", "approved", "sold", "expired", "cancelled"].includes(row.auction_state);
    if (!isPublic && row.owner_id !== req.actor!.id && req.actor!.role !== "moderator") {
      return sendError(req, reply, 404, "NOT_FOUND", "Không tìm thấy ảnh.");
    }

    let bytes: Buffer;
    try {
      bytes = await readFile(join(resolve(config.LOCAL_UPLOAD_DIR), row.object_key));
    } catch (err: unknown) {
      const fsErr = err as { code?: string };
      if (fsErr.code === "ENOENT") {
        return sendError(req, reply, 404, "NOT_FOUND", "Không tìm thấy ảnh.");
      }
      throw err;
    }
    return reply.type(row.mime_type).header("Cache-Control", "private, max-age=300").send(bytes);
  });
}
