const { Router } = require("express");
const pool = require("../db/pool");
const { auth } = require("../middleware/auth");

const r = Router();

// GET /search?q=term&type=all|posts|users|groups&limit=20
r.get("/", auth, async (req, res) => {
  try {
    const { q, type = "all", limit = 20 } = req.query;
    if (!q || q.trim().length < 2) {
      return res.status(400).json({ error: "Busca precisa de no mínimo 2 caracteres." });
    }

    const term = q.trim();
    const pattern = `%${term}%`;
    const lim = Math.min(Number(limit) || 20, 50);
    const results = {};

    // ── Posts ──
    if (type === "all" || type === "posts") {
      const { rows } = await pool.query(`
        SELECT p.id, p.text, p.tags, p.likes_count, p.comments_count, p.created_at,
          u.name AS author_name, u.handle AS author_handle, u.seed AS author_seed, u.verified AS author_verified
        FROM post p JOIN "user" u ON u.id = p.user_id
        WHERE p.text ILIKE $1 OR EXISTS (
          SELECT 1 FROM jsonb_array_elements_text(p.tags) t WHERE t ILIKE $1
        )
        ORDER BY p.likes_count DESC, p.created_at DESC
        LIMIT $2
      `, [pattern, lim]);
      results.posts = rows;
    }

    // ── Users ──
    if (type === "all" || type === "users") {
      const { rows } = await pool.query(`
        SELECT id, name, handle, bio, seed, verified, avatar_url,
          (SELECT COUNT(*) FROM follow WHERE following_id = "user".id) AS followers_count
        FROM "user"
        WHERE banned = FALSE AND (name ILIKE $1 OR handle ILIKE $1 OR bio ILIKE $1)
        ORDER BY followers_count DESC
        LIMIT $2
      `, [pattern, lim]);
      results.users = rows;
    }

    // ── Groups ──
    if (type === "all" || type === "groups") {
      const { rows } = await pool.query(`
        SELECT g.id, g.name, g.description,
          (SELECT COUNT(*) FROM group_member gm WHERE gm.group_id = g.id) AS members_count
        FROM "group" g
        WHERE g.name ILIKE $1 OR g.description ILIKE $1
        ORDER BY members_count DESC
        LIMIT $2
      `, [pattern, lim]);
      results.groups = rows;
    }

    res.json(results);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Erro interno." });
  }
});

module.exports = r;
