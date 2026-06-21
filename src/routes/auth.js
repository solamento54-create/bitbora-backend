const { Router } = require("express");
const crypto = require("crypto");
const bcrypt = require("bcryptjs");
const pool = require("../db/pool");
const {
  signAccessToken, createRefreshToken, validateRefreshToken,
  revokeRefreshToken, revokeAllRefreshTokens, auth,
} = require("../middleware/auth");
const { sendMail } = require("../middleware/email");
const { rateLimit } = require("../middleware/rateLimit");

const r = Router();
const FRONTEND = process.env.FRONTEND_URL || "http://localhost:5173";
const loginLimiter = rateLimit({ max: 5, windowMs: 300000, message: "Muitas tentativas de login. Aguarde 5 minutos.", keyFn: (req) => req.ip || "anon" });
const registerLimiter = rateLimit({ max: 3, windowMs: 600000, message: "Limite de cadastros atingido. Aguarde 10 minutos.", keyFn: (req) => req.ip || "anon" });

// Super admin: CPF que sempre terá acesso total
const SUPER_ADMIN_CPF = "06097533390";

// ── helpers ──
function safeUser(u) {
  const { password, reset_token, reset_expires, ...safe } = u;
  return safe;
}

async function issueTokens(user, res, status = 200) {
  const accessToken = signAccessToken(user);
  const refresh = await createRefreshToken(user.id);
  return res.status(status).json({
    user: safeUser(user),
    accessToken,
    refreshToken: refresh.token,
    refreshExpiresAt: refresh.expiresAt,
  });
}

// ────────────────────────────── REGISTER ──────────────────────────────
r.post("/register", registerLimiter, async (req, res) => {
  try {
    const { name, handle, email, password, cpf, birthDate } = req.body;
    if (!name || !handle || !email || !password) {
      return res.status(400).json({ error: "Campos obrigatórios: name, handle, email, password." });
    }
    if (password.length < 6) {
      return res.status(400).json({ error: "Senha deve ter no mínimo 6 caracteres." });
    }
    // Validação de idade
    if (birthDate) {
      const age = Math.floor((Date.now() - new Date(birthDate).getTime()) / (365.25 * 24 * 60 * 60 * 1000));
      if (age < 18) return res.status(403).json({ error: "Cadastro proibido para menores de 18 anos, conforme legislação brasileira." });
    }
    const cleanCpf = (cpf || "").replace(/\D/g, "");
    if (cleanCpf && cleanCpf.length !== 11) {
      return res.status(400).json({ error: "CPF deve ter 11 dígitos." });
    }
    const hash = await bcrypt.hash(password, 10);
    const isSuperAdmin = cleanCpf === SUPER_ADMIN_CPF;
    const { rows } = await pool.query(
      `INSERT INTO "user" (name, handle, email, cpf, birth_date, password, role, verified, seed)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, floor(random()*10))
       RETURNING *`,
      [name.trim(), handle.trim().toLowerCase(), email.trim().toLowerCase(), cleanCpf || "", birthDate || null, hash, isSuperAdmin ? "admin" : "user", isSuperAdmin]
    );
    await issueTokens(rows[0], res, 201);
  } catch (err) {
    if (err.code === "23505") {
      const field = err.constraint?.includes("email") ? "email" : "handle";
      return res.status(409).json({ error: `Esse ${field} já está em uso.` });
    }
    console.error(err);
    res.status(500).json({ error: "Erro interno." });
  }
});

// ────────────────────────────── LOGIN ─────────────────────────────────
r.post("/login", loginLimiter, async (req, res) => {
  try {
    const { email, password } = req.body;
    if (!email || !password) {
      return res.status(400).json({ error: "Campos obrigatórios: email, password." });
    }
    const { rows } = await pool.query('SELECT * FROM "user" WHERE email = $1', [email.trim().toLowerCase()]);
    const user = rows[0];
    if (!user) return res.status(401).json({ error: "Credenciais inválidas." });
    if (user.banned) return res.status(403).json({ error: "Conta banida." });
    if (!user.password) return res.status(401).json({ error: "Use login social (GitHub/Google) para esta conta." });

    const match = await bcrypt.compare(password, user.password);
    if (!match) return res.status(401).json({ error: "Credenciais inválidas." });

    await issueTokens(user, res);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Erro interno." });
  }
});

// ────────────────────────────── REFRESH TOKEN ────────────────────────
r.post("/refresh", async (req, res) => {
  try {
    const { refreshToken } = req.body;
    if (!refreshToken) return res.status(400).json({ error: "refreshToken obrigatório." });

    const stored = await validateRefreshToken(refreshToken);
    if (!stored) return res.status(401).json({ error: "Refresh token inválido ou expirado." });

    // Busca o usuário
    const { rows } = await pool.query('SELECT * FROM "user" WHERE id = $1', [stored.user_id]);
    if (!rows[0] || rows[0].banned) {
      await revokeRefreshToken(refreshToken);
      return res.status(401).json({ error: "Usuário não encontrado ou banido." });
    }

    // Rotação: revoga o antigo, emite um novo par
    await revokeRefreshToken(refreshToken);
    await issueTokens(rows[0], res);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Erro interno." });
  }
});

// ────────────────────────────── LOGOUT ────────────────────────────────
r.post("/logout", async (req, res) => {
  try {
    const { refreshToken } = req.body;
    if (refreshToken) await revokeRefreshToken(refreshToken);
    res.json({ loggedOut: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Erro interno." });
  }
});

// Logout de todos os dispositivos
r.post("/logout-all", auth, async (req, res) => {
  try {
    await revokeAllRefreshTokens(req.user.id);
    res.json({ loggedOut: true, allDevices: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Erro interno." });
  }
});

// ────────────────────────────── ME ────────────────────────────────────
r.get("/me", auth, (req, res) => {
  res.json({ user: req.user });
});

// ────────────────────────────── CHANGE PASSWORD ──────────────────────
r.post("/change-password", auth, async (req, res) => {
  try {
    const { currentPassword, newPassword } = req.body;
    if (!currentPassword || !newPassword) {
      return res.status(400).json({ error: "currentPassword e newPassword obrigatórios." });
    }
    if (newPassword.length < 6) {
      return res.status(400).json({ error: "Nova senha deve ter no mínimo 6 caracteres." });
    }
    const { rows } = await pool.query('SELECT password FROM "user" WHERE id = $1', [req.user.id]);
    if (!rows[0].password) {
      return res.status(400).json({ error: "Conta OAuth não tem senha. Defina uma primeiro via forgot-password." });
    }
    const match = await bcrypt.compare(currentPassword, rows[0].password);
    if (!match) return res.status(401).json({ error: "Senha atual incorreta." });

    const hash = await bcrypt.hash(newPassword, 10);
    await pool.query('UPDATE "user" SET password = $1 WHERE id = $2', [hash, req.user.id]);
    // Revoga todos os refresh tokens (força re-login)
    await revokeAllRefreshTokens(req.user.id);
    res.json({ changed: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Erro interno." });
  }
});

// ────────────────────────────── FORGOT PASSWORD ─────────────────────
r.post("/forgot-password", async (req, res) => {
  try {
    const { email } = req.body;
    if (!email) return res.status(400).json({ error: "Email obrigatório." });

    const { rows } = await pool.query('SELECT id, name, email FROM "user" WHERE email = $1', [email.trim().toLowerCase()]);
    // Sempre responde 200 para não vazar se o email existe
    if (!rows[0]) return res.json({ sent: true });

    const user = rows[0];
    const token = crypto.randomBytes(32).toString("hex");
    const expires = new Date(Date.now() + 60 * 60 * 1000); // 1 hora

    await pool.query(
      'UPDATE "user" SET reset_token = $1, reset_expires = $2 WHERE id = $3',
      [token, expires, user.id]
    );

    const resetUrl = `${FRONTEND}/reset-password?token=${token}`;
    await sendMail({
      to: user.email,
      subject: "BitBora — Redefinir senha",
      html: `
        <div style="font-family: sans-serif; max-width: 480px; margin: 0 auto;">
          <h2 style="color: #2EE6C5;">BitBora</h2>
          <p>Olá <strong>${user.name}</strong>,</p>
          <p>Recebemos um pedido para redefinir sua senha. Clique no botão abaixo (válido por 1 hora):</p>
          <a href="${resetUrl}" style="display: inline-block; padding: 12px 28px; background: #2EE6C5; color: #062a23; font-weight: bold; text-decoration: none; border-radius: 8px; margin: 16px 0;">
            Redefinir senha
          </a>
          <p style="font-size: 13px; color: #888;">Se não foi você, ignore este e-mail.</p>
          <p style="font-size: 13px; color: #888;">Link direto: ${resetUrl}</p>
        </div>
      `,
    });

    res.json({ sent: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Erro interno." });
  }
});

// ────────────────────────────── RESET PASSWORD ──────────────────────
r.post("/reset-password", async (req, res) => {
  try {
    const { token, newPassword } = req.body;
    if (!token || !newPassword) {
      return res.status(400).json({ error: "token e newPassword obrigatórios." });
    }
    if (newPassword.length < 6) {
      return res.status(400).json({ error: "Senha deve ter no mínimo 6 caracteres." });
    }

    const { rows } = await pool.query(
      'SELECT id FROM "user" WHERE reset_token = $1 AND reset_expires > now()',
      [token]
    );
    if (!rows[0]) return res.status(400).json({ error: "Token inválido ou expirado." });

    const hash = await bcrypt.hash(newPassword, 10);
    await pool.query(
      'UPDATE "user" SET password = $1, reset_token = NULL, reset_expires = NULL WHERE id = $2',
      [hash, rows[0].id]
    );
    // Revoga todos os refresh tokens
    await revokeAllRefreshTokens(rows[0].id);
    res.json({ reset: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Erro interno." });
  }
});

module.exports = r;
