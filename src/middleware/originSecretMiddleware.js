const { createHash, timingSafeEqual } = require("node:crypto");

const ORIGIN_SECRET_HEADER = "x-origin-secret";

function sha256(value) {
  return createHash("sha256").update(value).digest();
}

/**
 * The function's address is public, but only the site's server should call
 * it. The site sends ORIGIN_SECRET (Parameter Store
 * /devlog/lambda/ORIGIN_SECRET) in this header, and anything without it is
 * turned away. Without ORIGIN_SECRET, as when running locally, every request
 * is let through.
 */
function requireOriginSecret(req, res, next) {
  const secret = process.env.ORIGIN_SECRET;
  if (!secret) return next();

  const sent = req.get(ORIGIN_SECRET_HEADER) ?? "";
  // Comparing hashes keeps the check the same length whatever was sent.
  if (timingSafeEqual(sha256(sent), sha256(secret))) return next();

  return res.status(403).json({ message: "Forbidden" });
}

module.exports = { requireOriginSecret, ORIGIN_SECRET_HEADER };
