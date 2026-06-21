const crypto = require("crypto");
const jwt = require("jsonwebtoken");
const pool = require("../db/pool");

const SECRET = process.env.JWT_SECRET || "dev-secret";
const ACCESS_EXPIRES = process.env.JWT_EXPIRES_IN || "15m";
const REFRESH_DAYS = Number(process.env.REFRESH_TOKEN_DAYS) || 30;

// ── Access token (curta duração) ──
function signAccessToken(user) {
  return jwt.sign(
    { id: user.id, role: user.role },
    SECRET,
    { expiresIn: ACCESS_EXPIRES }
  );
}

// ── Refresh token (longa duração, opaco, salvo no banco) ──
async function createRefreshToken(userId) {
  const token = crypto.randomBytes(64).toString("hex");
  const expiresAt = new Date(Date.now() + REFRESH_DAYS * 24 * 60 * 60 * 1000);
  await pool.query(
    "INSERT INTO refresh_token (user_id, token, expires_at) VALUES ($1, $2, $3)",
    [userId, token, expiresAt]
  );
  return { token, expiresAt };
}

// Valida e retorna o refresh token do banco
async function validateRefreshToken(token) {
  const { rows } = await pool.query(
    "SELECT * FROM refresh_token WHERE token = $1 AND expires_at > now()",
    [token]
  );
  return rows[0] || null;
}

// Remove um refresh token (logout)
async function revokeRefreshToken(token) {
  await pool.query("DELETE FROM refresh_token WHERE token = $1", [token]);
}

// Remove todos os refresh tokens de um usuário (logout total)
async function revokeAllRefreshTokens(userId) {
  await pool.query("DELETE FROM refresh_token WHERE user_id = $1", [userId]);
}

// Limpa tokens expirados (chamar periodicamente)
async function cleanExpiredTokens() {
  const { rowCount } = await pool.query("DELETE FROM refresh_token WHERE expires_at < now()");
  if (rowCount > 0) console.log(`🧹 ${rowCount} refresh tokens expirados removidos.`);
}

// ── Middleware: exige autenticação via access token ──
async function auth(req, res, next) {
  const header = req.headers.authorization;
  if (!header || !header.startsWith("Bearer ")) {
    return res.status(401).json({ error: "Token não fornecido." });
  }
  try {
    const decoded = jwt.verify(header.slice(7), SECRET);
    const { rows } = await pool.query(
      'SELECT id, name, handle, email, role, seed, banned, verified, avatar_url FROM "user" WHERE id = $1',
      [decoded.id]
    );
    if (!rows[0]) return res.status(401).json({ error: "Usuário não encontrado." });
    if (rows[0].banned) return res.status(403).json({ error: "Conta banida." });
    req.user = rows[0];
    next();
  } catch (err) {
    if (err.name === "TokenExpiredError") {
      return res.status(401).json({ error: "Token expirado.", code: "TOKEN_EXPIRED" });
    }
    return res.status(401).json({ error: "Token inválido." });
  }
}

// ── Middleware: exige role admin ──
function adminOnly(req, res, next) {
  if (req.user?.role !== "admin") {
    return res.status(403).json({ error: "Acesso restrito a administradores." });
  }
  next();
}

module.exports = {
  signAccessToken,
  createRefreshToken,
  validateRefreshToken,
  revokeRefreshToken,
  revokeAllRefreshTokens,
  cleanExpiredTokens,
  auth,
  adminOnly,
};
