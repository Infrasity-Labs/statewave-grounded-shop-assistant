/**
 * Protects /api/ops/* with a static bearer token from OPS_API_KEY.
 * If OPS_API_KEY is unset, ops routes stay open (zero-setup demo default)
 * but a loud warning is logged once on boot — see server/src/index.js.
 */
export function opsAuth() {
  const key = process.env.OPS_API_KEY;

  return function opsAuthMiddleware(req, res, next) {
    if (!key) return next();

    const header = req.get("authorization") || "";
    const token = header.startsWith("Bearer ") ? header.slice(7) : null;

    if (token !== key) {
      return res.status(401).json({ error: "unauthorized" });
    }
    next();
  };
}
