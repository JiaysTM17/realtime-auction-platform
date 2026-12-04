import { describe, expect, it } from "vitest";
import { generateOpaqueToken, hashPassword, sha256Hex, verifyPassword } from "./crypto.js";

describe("@auction/api — Crypto Helpers", () => {
  it("hashes and verifies passwords with scrypt timingSafeEqual", async () => {
    const hash = await hashPassword("MatKhauRatManh123!");
    expect(await verifyPassword("MatKhauRatManh123!", hash)).toBe(true);
    expect(await verifyPassword("SaiMatKhau", hash)).toBe(false);
  });

  it("produces deterministic sha256Hex and unique opaque tokens", () => {
    expect(sha256Hex("abc")).toBe(sha256Hex("abc"));
    expect(sha256Hex("abc")).not.toBe(sha256Hex("abd"));
    expect(generateOpaqueToken(16)).not.toBe(generateOpaqueToken(16));
  });
});
