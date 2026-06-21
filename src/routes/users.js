const { Router } = require("express");
const pool = require("../db/pool");
const { auth, adminOnly } = require("../middleware/auth");

const r = Router();

const SAFE_FIELDS = "id, name, handle, email, role, bio, avatar_url, seed, banned, verified, oauth_provider, created_at";

// GET /users — lista todos (admin) ou busca pública
r.get("/", auth, async (req, res) => {
  try {
    const { q, limit = 20, offset = 0 } = req.query;
    let query, params;
    if (q) {
      query = `SELECT ${SAFE_FIELDS} FROM "user" WHERE name ILIKE $1 OR handle ILIKE $1 ORDER BY created_at DESC LIMIT $2 OFFSET $3`;
      params = [`%${q}%`, limit, offset];
    } else {
      query = `SELECT ${SAFE_FIELDS} FROM "user" ORDER BY created_at DESC LIMIT $1 OFFSET $2`;
      params = [limit, offset];
    }
    const { rows } = await pool.query(query, params);
    res.json(rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Erro interno." });
  }
});

// GET /users/:id
r.get("/:id", auth, async (req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT ${SAFE_FIELDS},
        (SELECT COUNT(*) FROM follow WHERE following_id = "user".id) AS followers_count,
        (SELECT COUNT(*) FROM follow WHERE follower_id = "user".id) AS following_count,
        (SELECT COUNT(*) FROM post WHERE user_id = "user".id) AS posts_count
       FROM "user" WHERE id = $1`,
      [req.params.id]
    );
    if (!rows[0]) return res.status(404).json({ error: "Usuário não encontrado." });
    res.json(rows[0]);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Erro interno." });
  }
});

// PATCH /users/:id — próprio usuário edita perfil, ou admin edita qualquer um
r.patch("/:id", auth, async (req, res) => {
  try {
    const isOwn = req.user.id === req.params.id;
    const isAdmin = req.user.role === "admin";
    if (!isOwn && !isAdmin) return res.status(403).json({ error: "Sem permissão." });

    const allowed = isAdmin
      ? ["name", "handle", "email", "bio", "avatar_url", "role", "banned", "verified"]
      : ["name", "bio", "avatar_url"];

    const sets = [];
    const vals = [];
    let i = 1;
    for (const key of allowed) {
      if (req.body[key] !== undefined) {
        sets.push(`${key} = $${i}`);
        vals.push(req.body[key]);
        i++;
      }
    }
    if (sets.length === 0) return res.status(400).json({ error: "Nenhum campo para atualizar." });
    vals.push(req.params.id);

    const { rows } = await pool.query(
      `UPDATE "user" SET ${sets.join(", ")} WHERE id = $${i} RETURNING ${SAFE_FIELDS}`,
      vals
    );
    if (!rows[0]) return res.status(404).json({ error: "Usuário não encontrado." });
    res.json(rows[0]);
  } catch (err) {
    if (err.code === "23505") return res.status(409).json({ error: "Handle ou email já em uso." });
    console.error(err);
    res.status(500).json({ error: "Erro interno." });
  }
});

// DELETE /users/:id — admin only
r.delete("/:id", auth, adminOnly, async (req, res) => {
  try {
    const { rowCount } = await pool.query('DELETE FROM "user" WHERE id = $1', [req.params.id]);
    if (rowCount === 0) return res.status(404).json({ error: "Usuário não encontrado." });
    res.json({ deleted: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Erro interno." });
  }
});

module.exports = r;
