const { Router } = require("express");
const pool = require("../db/pool");
const { auth, adminOnly } = require("../middleware/auth");
const { createNotification } = require("../middleware/notify");
const { rateLimit } = require("../middleware/rateLimit");

const r = Router();
const postLimiter = rateLimit({ max: 10, windowMs: 60000, message: "Limite de posts atingido. Espere 1 minuto." });
const likeLimiter = rateLimit({ max: 30, windowMs: 60000, message: "Limite de curtidas atingido." });
const commentLimiter = rateLimit({ max: 15, windowMs: 60000, message: "Limite de comentários atingido." });

// GET /posts — feed (newest first, com autor)
r.get("/", auth, async (req, res) => {
  try {
    const { limit = 20, offset = 0, user_id } = req.query;
    let where = "";
    const params = [req.user.id, limit, offset];
    if (user_id) {
      where = "AND p.user_id = $4";
      params.push(user_id);
    }
    const { rows } = await pool.query(`
      SELECT p.*,
        u.name AS author_name, u.handle AS author_handle, u.seed AS author_seed,
        u.verified AS author_verified, u.avatar_url AS author_avatar,
        EXISTS(SELECT 1 FROM "like" l WHERE l.post_id = p.id AND l.user_id = $1) AS liked
      FROM post p
      JOIN "user" u ON u.id = p.user_id
      WHERE TRUE ${where}
      ORDER BY p.created_at DESC
      LIMIT $2 OFFSET $3
    `, params);
    res.json(rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Erro interno." });
  }
});

// GET /posts/:id
r.get("/:id", auth, async (req, res) => {
  try {
    const { rows } = await pool.query(`
      SELECT p.*,
        u.name AS author_name, u.handle AS author_handle, u.seed AS author_seed,
        u.verified AS author_verified,
        EXISTS(SELECT 1 FROM "like" l WHERE l.post_id = p.id AND l.user_id = $2) AS liked
      FROM post p JOIN "user" u ON u.id = p.user_id
      WHERE p.id = $1
    `, [req.params.id, req.user.id]);
    if (!rows[0]) return res.status(404).json({ error: "Post não encontrado." });
    res.json(rows[0]);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Erro interno." });
  }
});

// POST /posts
r.post("/", auth, postLimiter, async (req, res) => {
  try {
    const { text, image_url, code, tags, announcement } = req.body;
    if (!text && !image_url) return res.status(400).json({ error: "Post precisa de texto ou imagem." });
    // Só admin pode criar anúncios
    const isAnnouncement = announcement && req.user.role === "admin";
    const { rows } = await pool.query(`
      INSERT INTO post (user_id, text, image_url, code, tags, announcement)
      VALUES ($1, $2, $3, $4, $5, $6)
      RETURNING *
    `, [req.user.id, text || "", image_url || "", JSON.stringify(code || []), JSON.stringify(tags || []), isAnnouncement]);
    res.status(201).json(rows[0]);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Erro interno." });
  }
});

// DELETE /posts/:id — autor ou admin
r.delete("/:id", auth, async (req, res) => {
  try {
    const { rows } = await pool.query("SELECT user_id FROM post WHERE id = $1", [req.params.id]);
    if (!rows[0]) return res.status(404).json({ error: "Post não encontrado." });
    if (rows[0].user_id !== req.user.id && req.user.role !== "admin") {
      return res.status(403).json({ error: "Sem permissão." });
    }
    await pool.query("DELETE FROM post WHERE id = $1", [req.params.id]);
    res.json({ deleted: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Erro interno." });
  }
});

// ── LIKES ──

// POST /posts/:id/like
r.post("/:id/like", auth, likeLimiter, async (req, res) => {
  try {
    await pool.query(
      'INSERT INTO "like" (post_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING',
      [req.params.id, req.user.id]
    );
    // Notifica o dono do post
    const { rows: pRows } = await pool.query("SELECT user_id FROM post WHERE id = $1", [req.params.id]);
    if (pRows[0]) createNotification({ userId: pRows[0].user_id, actorId: req.user.id, type: "like", targetType: "post", targetId: req.params.id });
    res.json({ liked: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Erro interno." });
  }
});

// DELETE /posts/:id/like
r.delete("/:id/like", auth, async (req, res) => {
  try {
    await pool.query(
      'DELETE FROM "like" WHERE post_id = $1 AND user_id = $2',
      [req.params.id, req.user.id]
    );
    res.json({ liked: false });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Erro interno." });
  }
});

// ── COMMENTS ──

// GET /posts/:id/comments
r.get("/:id/comments", auth, async (req, res) => {
  try {
    const { rows } = await pool.query(`
      SELECT c.*, u.name AS author_name, u.handle AS author_handle, u.seed AS author_seed
      FROM comment c JOIN "user" u ON u.id = c.user_id
      WHERE c.post_id = $1
      ORDER BY c.created_at ASC
    `, [req.params.id]);
    res.json(rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Erro interno." });
  }
});

// POST /posts/:id/comments
r.post("/:id/comments", auth, commentLimiter, async (req, res) => {
  try {
    const { text, parent_id } = req.body;
    if (!text) return res.status(400).json({ error: "Texto obrigatório." });
    const { rows } = await pool.query(`
      INSERT INTO comment (post_id, user_id, parent_id, text)
      VALUES ($1, $2, $3, $4) RETURNING *
    `, [req.params.id, req.user.id, parent_id || null, text]);
    // Notifica o dono do post
    const { rows: pRows } = await pool.query("SELECT user_id FROM post WHERE id = $1", [req.params.id]);
    if (pRows[0]) createNotification({ userId: pRows[0].user_id, actorId: req.user.id, type: "comment", targetType: "post", targetId: req.params.id });
    res.status(201).json(rows[0]);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Erro interno." });
  }
});

// DELETE /posts/:postId/comments/:commentId
r.delete("/:postId/comments/:commentId", auth, async (req, res) => {
  try {
    const { rows } = await pool.query("SELECT user_id FROM comment WHERE id = $1", [req.params.commentId]);
    if (!rows[0]) return res.status(404).json({ error: "Comentário não encontrado." });
    if (rows[0].user_id !== req.user.id && req.user.role !== "admin") {
      return res.status(403).json({ error: "Sem permissão." });
    }
    await pool.query("DELETE FROM comment WHERE id = $1", [req.params.commentId]);
    res.json({ deleted: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Erro interno." });
  }
});

module.exports = r;
