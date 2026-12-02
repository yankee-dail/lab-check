// Application-level protection: rate limits, body size caps, security headers, concurrency caps.
// Volumetric (network) DDoS has to be stopped in front of the app (Railway edge / Cloudflare).

const buckets = new Map(); // key -> { count, reset }

setInterval(() => {
  const now = Date.now();
  for (const [k, b] of buckets) if (b.reset <= now) buckets.delete(k);
}, 60_000).unref();

/** Fixed-window counter. Returns true when the call is allowed. */
export function hit(key, max, windowMs) {
  const now = Date.now();
  let b = buckets.get(key);
  if (!b || b.reset <= now) {
    b = { count: 0, reset: now + windowMs };
    buckets.set(key, b);
  }
  b.count++;
  return b.count <= max;
}

export function retryAfter(key) {
  const b = buckets.get(key);
  return b ? Math.max(1, Math.ceil((b.reset - Date.now()) / 1000)) : 1;
}

/** Express middleware. keyFn(req) -> string | null (null = skip). */
export function rateLimit({ name, max, windowMs, keyFn = (req) => req.ip, message = "Забагато запитів. Зачекайте хвилину." }) {
  return (req, res, next) => {
    const k = keyFn(req);
    if (k == null) return next();
    const key = `${name}:${k}`;
    if (hit(key, max, windowMs)) return next();
    res.setHeader("Retry-After", String(retryAfter(key)));
    res.status(429).json({ error: message });
  };
}

/** Rejects requests whose declared body is too big before anything is buffered. */
export function maxBody(bytes) {
  return (req, res, next) => {
    const len = Number(req.get("content-length") || 0);
    if (len > bytes) {
      res.setHeader("Connection", "close");
      return res.status(413).json({ error: `Завеликий запит (макс. ${Math.round(bytes / 1024 / 1024)} МБ разом)` });
    }
    next();
  };
}

export function securityHeaders(req, res, next) {
  res.setHeader(
    "Content-Security-Policy",
    [
      "default-src 'self'",
      "script-src 'self'",
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: blob:",
      "connect-src 'self'",
      "font-src 'self'",
      "object-src 'none'",
      "base-uri 'self'",
      "form-action 'self'",
      "frame-ancestors 'none'",
    ].join("; "),
  );
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
  res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=(), payment=()");
  res.setHeader("Cross-Origin-Opener-Policy", "same-origin");
  res.removeHeader("X-Powered-By");
  next();
}

/** Limits how many expensive jobs (question generation) run at once; the rest wait in a queue. */
export class Semaphore {
  constructor(max, maxQueue) {
    this.max = max;
    this.maxQueue = maxQueue;
    this.active = 0;
    this.queue = [];
  }
  get busy() {
    return this.queue.length >= this.maxQueue;
  }
  async run(fn) {
    if (this.active >= this.max) await new Promise((resolve) => this.queue.push(resolve));
    this.active++;
    try {
      return await fn();
    } finally {
      this.active--;
      const next = this.queue.shift();
      if (next) next();
    }
  }
}
