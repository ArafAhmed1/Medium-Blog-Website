import { describe, expect, it } from "vitest";
import jwt from "jsonwebtoken";
import {
  SESSION_TTL_SECONDS,
  createSessionToken,
  hashPassword,
  readSessionToken,
  verifyPassword,
} from "../../src/lib/auth";

const SECRET = "unit-test-secret-that-is-long-enough-for-hs256";
const OTHER_SECRET = "a-different-unit-test-secret-that-is-also-long";

describe("password hashing", () => {
  it("produces a salted bcrypt hash that verifies the original password", async () => {
    const hash = await hashPassword("correct horse battery staple");
    expect(hash).not.toContain("correct horse");
    expect(hash).toMatch(/^\$2[aby]\$12\$/);
    await expect(verifyPassword("correct horse battery staple", hash)).resolves.toBe(true);
  });

  it("rejects an incorrect password", async () => {
    const hash = await hashPassword("password123");
    await expect(verifyPassword("password124", hash)).resolves.toBe(false);
  });

  it("salts every hash differently", async () => {
    const [first, second] = await Promise.all([hashPassword("password123"), hashPassword("password123")]);
    expect(first).not.toBe(second);
    await expect(verifyPassword("password123", first)).resolves.toBe(true);
    await expect(verifyPassword("password123", second)).resolves.toBe(true);
  });
});

describe("session tokens", () => {
  const SESSION_ID = "0b8e3a8e-6a5f-4f0e-9f3e-1e6a5f4f0e9f";

  it("round-trips the user id and session id for a valid token", async () => {
    const token = await createSessionToken("user-123", SESSION_ID, SECRET);
    expect(token.split(".")).toHaveLength(3);
    await expect(readSessionToken(token, SECRET)).resolves.toEqual({
      userId: "user-123",
      sessionId: SESSION_ID,
    });
  });

  it("rejects a token signed with a different secret", async () => {
    const token = await createSessionToken("user-123", SESSION_ID, SECRET);
    await expect(readSessionToken(token, OTHER_SECRET)).resolves.toBeNull();
  });

  it("rejects a tampered token", async () => {
    const token = await createSessionToken("user-123", SESSION_ID, SECRET);
    const [header, payload, signature] = token.split(".");
    const forgedPayload = Buffer.from(
      JSON.stringify({ sub: "admin", sid: SESSION_ID, iat: 0, exp: 9_999_999_999 }),
    ).toString("base64url");
    await expect(
      readSessionToken(`${header}.${forgedPayload}.${signature}`, SECRET),
    ).resolves.toBeNull();
    await expect(readSessionToken(`${token}x`, SECRET)).resolves.toBeNull();
    expect(payload).toBeTruthy();
  });

  it("rejects malformed tokens without throwing", async () => {
    await expect(readSessionToken("not-a-token", SECRET)).resolves.toBeNull();
    await expect(readSessionToken("", SECRET)).resolves.toBeNull();
  });

  it("rejects expired tokens", async () => {
    const now = Math.floor(Date.now() / 1000);
    const expired = jwt.sign(
      { sub: "user-123", sid: SESSION_ID, iat: now - SESSION_TTL_SECONDS - 60, exp: now - 60 },
      SECRET,
      { algorithm: "HS256" },
    );
    await expect(readSessionToken(expired, SECRET)).resolves.toBeNull();
  });

  it("rejects tokens without a subject or session id", async () => {
    const now = Math.floor(Date.now() / 1000);
    const noSubject = jwt.sign({ sid: SESSION_ID, exp: now + 600 }, SECRET, {
      algorithm: "HS256",
    });
    await expect(readSessionToken(noSubject, SECRET)).resolves.toBeNull();

    const noSession = jwt.sign({ exp: now + 600 }, SECRET, {
      algorithm: "HS256",
      subject: "user-123",
    });
    await expect(readSessionToken(noSession, SECRET)).resolves.toBeNull();
  });

  it("issues tokens that expire after the configured session lifetime", async () => {
    const token = await createSessionToken("user-123", SESSION_ID, SECRET);
    const [, payload] = token.split(".");
    const decoded = JSON.parse(Buffer.from(payload ?? "", "base64url").toString("utf8")) as {
      sub: string;
      sid: string;
      iat: number;
      exp: number;
    };
    expect(decoded.sub).toBe("user-123");
    expect(decoded.sid).toBe(SESSION_ID);
    expect(decoded.exp - decoded.iat).toBe(SESSION_TTL_SECONDS);
    expect(SESSION_TTL_SECONDS).toBe(7 * 24 * 60 * 60);
  });
});
