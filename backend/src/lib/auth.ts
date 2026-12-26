import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";

export const SESSION_COOKIE = "inkwell_session";
export const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7; // 7 days

export const DEFAULT_BCRYPT_ROUNDS = 12;

export function hashPassword(
  password: string,
  rounds: number = DEFAULT_BCRYPT_ROUNDS,
): Promise<string> {
  return bcrypt.hash(password, rounds);
}

export function verifyPassword(password: string, hash: string): Promise<boolean> {
  return bcrypt.compare(password, hash);
}

export interface SessionTokenPayload {
  userId: string;
  sessionId: string;
}

/**
 * Signs a short-lived JWT that references a server-side session row via `sid`.
 * The token alone is not enough to authenticate: the session must still be
 * active in the database, which is what makes sign-out and revocation instant.
 */
export async function createSessionToken(
  userId: string,
  sessionId: string,
  secret: string,
): Promise<string> {
  return jwt.sign({ sid: sessionId }, secret, {
    algorithm: "HS256",
    subject: userId,
    expiresIn: SESSION_TTL_SECONDS,
  });
}

/** Returns the subject and session id for a valid, unexpired token, or null. */
export async function readSessionToken(
  token: string,
  secret: string,
): Promise<SessionTokenPayload | null> {
  try {
    const payload = jwt.verify(token, secret, { algorithms: ["HS256"] });
    if (typeof payload === "string") return null;
    if (typeof payload.sub !== "string" || payload.sub.length === 0) return null;
    if (typeof payload.sid !== "string" || payload.sid.length === 0) return null;
    return { userId: payload.sub, sessionId: payload.sid };
  } catch {
    return null;
  }
}
