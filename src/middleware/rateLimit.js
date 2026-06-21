/**
 * Rate limiter simples em memória.
 * Em produção, trocar por Redis.
 */
const buckets = new Map();

// Limpa buckets expirados a cada 5min
setInterval(() => {
  const now = Date.now();
  for (const [key, bucket] of buckets) {
    if (now - bucket.start > bucket.window) buckets.delete(key);
  }
}, 5 * 60 * 1000);

/**
 * Cria middleware de rate limiting.
 * @param {Object} opts
 * @param {number} opts.max - Número máximo de requests
 * @param {number} opts.windowMs - Janela em ms (padrão: 60s)
 * @param {string} opts.message - Mensagem de erro
 * @param {Function} opts.keyFn - Função para extrair a chave (padrão: req.user.id ou IP)
 */
function rateLimit({ max = 10, windowMs = 60000, message = "Muitas requisições. Tente novamente em breve.", keyFn } = {}) {
  return (req, res, next) => {
    const key = keyFn ? keyFn(req) : (req.user?.id || req.ip || "anon");
    const prefixedKey = `${req.path}:${key}`;
    const now = Date.now();

    let bucket = buckets.get(prefixedKey);
    if (!bucket || now - bucket.start > windowMs) {
      bucket = { count: 0, start: now, window: windowMs };
      buckets.set(prefixedKey, bucket);
    }

    bucket.count++;

    if (bucket.count > max) {
      const retryAfter = Math.ceil((bucket.start + windowMs - now) / 1000);
      res.set("Retry-After", String(retryAfter));
      return res.status(429).json({ error: message, retryAfter });
    }

    next();
  };
}

module.exports = { rateLimit };
