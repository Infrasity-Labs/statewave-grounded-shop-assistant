import { timingSafeEqual } from "node:crypto";

/**
 * Protects /api/ops/* with a static bearer token from OPS_API_KEY.
 * If OPS_API_KEY is unset, ops routes stay open (zero-setup demo default)
 * but a loud warning is logged once on boot — see server/src/index.js.
 */
export function opsAuth() {
  const key = process.env.OPS_API_KEY;
  const keyBuffer = key ? Buffer.from(key) : null;

  return function opsAuthMiddleware(req, res, next) {
    if (!key) return next();

    const header = req.get("authorization") || "";
    const token = header.startsWith("Bearer ") ? header.slice(7) : "";
    const tokenBuffer = Buffer.from(token);

    const matches =
      tokenBuffer.length === keyBuffer.length && timingSafeEqual(tokenBuffer, keyBuffer);

    if (!matches) {
      return res.status(401).json({ error: "unauthorized" });
    }
    next();
  };
}
