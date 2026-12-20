import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

export interface Session { sub: string; exp: number; iat: number }

export class Auth {
  private secret: Buffer;

  constructor(secret = randomBytes(32).toString("hex")) {
    if (secret.length < 32) throw new Error("JWT_SECRET must be at least 32 characters");
    this.secret = Buffer.from(secret);
  }

  issue(userId: string, now = Date.now()): string {
    const payload = Buffer.from(JSON.stringify({ sub: userId, iat: Math.floor(now / 1000), exp: Math.floor(now / 1000) + 3600 })).toString("base64url");
    return `${payload}.${this.signature(payload)}`;
  }

  verify(token: string | undefined, now = Date.now()): Session | undefined {
    if (!token) return undefined;
    const [payload, signature, extra] = token.split(".");
    if (!payload || !signature || extra) return undefined;
    const expected = Buffer.from(this.signature(payload));
    const actual = Buffer.from(signature);
    if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) return undefined;
    try {
      const data = JSON.parse(Buffer.from(payload, "base64url").toString()) as Session;
      return typeof data.sub === "string" && typeof data.exp === "number" && data.exp > Math.floor(now / 1000) ? data : undefined;
    } catch {
      return undefined;
    }
  }

  private signature(payload: string): string {
    return createHmac("sha256", this.secret).update(payload).digest("base64url");
  }
}
