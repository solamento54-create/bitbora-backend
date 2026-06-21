const { Router } = require("express");
const pool = require("../db/pool");
const { signAccessToken, createRefreshToken } = require("../middleware/auth");

const r = Router();
const FRONTEND = process.env.FRONTEND_URL || "http://localhost:5173";

// ── helpers ──
function safeUser(u) {
  const { password, reset_token, reset_expires, ...safe } = u;
  return safe;
}

/**
 * Encontra ou cria usuário OAuth.
 * Se o email já existe (cadastro anterior por senha), vincula a conta.
 */
async function findOrCreateOAuthUser({ provider, oauthId, email, name, avatarUrl }) {
  // 1. Tenta achar pelo oauth_id
  let { rows } = await pool.query(
    'SELECT * FROM "user" WHERE oauth_provider = $1 AND oauth_id = $2',
    [provider, oauthId]
  );
  if (rows[0]) return rows[0];

  // 2. Tenta achar pelo email (vincular conta existente)
  ({ rows } = await pool.query('SELECT * FROM "user" WHERE email = $1', [email.toLowerCase()]));
  if (rows[0]) {
    await pool.query(
      'UPDATE "user" SET oauth_provider = $1, oauth_id = $2, avatar_url = COALESCE(NULLIF(avatar_url, \'\'), $3) WHERE id = $4',
      [provider, oauthId, avatarUrl || "", rows[0].id]
    );
    return { ...rows[0], oauth_provider: provider, oauth_id: oauthId };
  }

  // 3. Cria novo usuário
  const handle = email.split("@")[0].toLowerCase().replace(/[^a-z0-9_]/g, "_").slice(0, 30)
    + "_" + Math.random().toString(36).slice(2, 6);
  ({ rows } = await pool.query(
    `INSERT INTO "user" (name, handle, email, password, oauth_provider, oauth_id, avatar_url, seed)
     VALUES ($1, $2, $3, '', $4, $5, $6, floor(random()*10))
     RETURNING *`,
    [name, handle, email.toLowerCase(), provider, oauthId, avatarUrl || ""]
  ));
  return rows[0];
}

async function issueAndRedirect(user, res) {
  const accessToken = signAccessToken(user);
  const refresh = await createRefreshToken(user.id);
  // Redireciona para o frontend com os tokens na URL (o frontend pega e salva)
  const params = new URLSearchParams({
    accessToken,
    refreshToken: refresh.token,
  });
  res.redirect(`${FRONTEND}/oauth/callback?${params}`);
}

// ═══════════════════════════ GITHUB ═══════════════════════════════════

// Passo 1: redireciona o usuário para o GitHub
r.get("/github", (req, res) => {
  const clientId = process.env.GITHUB_CLIENT_ID;
  if (!clientId) return res.status(501).json({ error: "GitHub OAuth não configurado." });
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: `${req.protocol}://${req.get("host")}/oauth/github/callback`,
    scope: "user:email",
  });
  res.redirect(`https://github.com/login/oauth/authorize?${params}`);
});

// Passo 2: callback do GitHub
r.get("/github/callback", async (req, res) => {
  try {
    const { code } = req.query;
    if (!code) return res.status(400).json({ error: "Código não recebido." });

    // Troca code por access token
    const tokenRes = await fetch("https://github.com/login/oauth/access_token", {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({
        client_id: process.env.GITHUB_CLIENT_ID,
        client_secret: process.env.GITHUB_CLIENT_SECRET,
        code,
      }),
    });
    const tokenData = await tokenRes.json();
    if (!tokenData.access_token) {
      return res.status(401).json({ error: "Falha ao obter token do GitHub." });
    }

    // Busca dados do usuário
    const userRes = await fetch("https://api.github.com/user", {
      headers: { Authorization: `Bearer ${tokenData.access_token}` },
    });
    const ghUser = await userRes.json();

    // Busca email (pode estar privado)
    let email = ghUser.email;
    if (!email) {
      const emailRes = await fetch("https://api.github.com/user/emails", {
        headers: { Authorization: `Bearer ${tokenData.access_token}` },
      });
      const emails = await emailRes.json();
      const primary = emails.find((e) => e.primary && e.verified);
      email = primary?.email || emails[0]?.email;
    }
    if (!email) return res.status(400).json({ error: "Não foi possível obter seu e-mail do GitHub." });

    const user = await findOrCreateOAuthUser({
      provider: "github",
      oauthId: String(ghUser.id),
      email,
      name: ghUser.name || ghUser.login,
      avatarUrl: ghUser.avatar_url,
    });

    if (user.banned) return res.status(403).json({ error: "Conta banida." });
    await issueAndRedirect(user, res);
  } catch (err) {
    console.error("GitHub OAuth error:", err);
    res.redirect(`${FRONTEND}/login?error=oauth_failed`);
  }
});

// ═══════════════════════════ GOOGLE ═══════════════════════════════════

// Passo 1: redireciona para o Google
r.get("/google", (req, res) => {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  if (!clientId) return res.status(501).json({ error: "Google OAuth não configurado." });
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: `${req.protocol}://${req.get("host")}/oauth/google/callback`,
    response_type: "code",
    scope: "openid email profile",
    access_type: "offline",
  });
  res.redirect(`https://accounts.google.com/o/oauth2/v2/auth?${params}`);
});

// Passo 2: callback do Google
r.get("/google/callback", async (req, res) => {
  try {
    const { code } = req.query;
    if (!code) return res.status(400).json({ error: "Código não recebido." });

    // Troca code por tokens
    const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        client_id: process.env.GOOGLE_CLIENT_ID,
        client_secret: process.env.GOOGLE_CLIENT_SECRET,
        code,
        grant_type: "authorization_code",
        redirect_uri: `${req.protocol}://${req.get("host")}/oauth/google/callback`,
      }),
    });
    const tokenData = await tokenRes.json();
    if (!tokenData.access_token) {
      return res.status(401).json({ error: "Falha ao obter token do Google." });
    }

    // Busca dados do usuário
    const userRes = await fetch("https://www.googleapis.com/oauth2/v2/userinfo", {
      headers: { Authorization: `Bearer ${tokenData.access_token}` },
    });
    const gUser = await userRes.json();
    if (!gUser.email) return res.status(400).json({ error: "Não foi possível obter seu e-mail do Google." });

    const user = await findOrCreateOAuthUser({
      provider: "google",
      oauthId: gUser.id,
      email: gUser.email,
      name: gUser.name || gUser.email.split("@")[0],
      avatarUrl: gUser.picture,
    });

    if (user.banned) return res.status(403).json({ error: "Conta banida." });
    await issueAndRedirect(user, res);
  } catch (err) {
    console.error("Google OAuth error:", err);
    res.redirect(`${FRONTEND}/login?error=oauth_failed`);
  }
});

module.exports = r;
