const { Router } = require("express");
const pool = require("../db/pool");
const { auth } = require("../middleware/auth");

const r = Router();

// GET /notifications — lista notificações do usuário
r.get("/", auth, async (req, res) => {
  try {
    const { limit = 30, offset = 0 } = req.query;
    const { rows } = await pool.query(`
      SELECT n.*,
        a.name AS actor_name, a.handle AS actor_handle, a.seed AS actor_seed
      FROM notification n
      LEFT JOIN "user" a ON a.id = n.actor_id
      WHERE n.user_id = $1
      ORDER BY n.created_at DESC
      LIMIT $2 OFFSET $3
    `, [req.user.id, limit, offset]);
    res.json(rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Erro interno." });
  }
});

// GET /notifications/unread-count
r.get("/unread-count", auth, async (req, res) => {
  try {
    const { rows } = await pool.query(
      "SELECT COUNT(*) AS count FROM notification WHERE user_id = $1 AND read = FALSE",
      [req.user.id]
    );
    res.json({ count: parseInt(rows[0].count, 10) });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Erro interno." });
  }
});

// PATCH /notifications/:id/read — marca uma como lida
r.patch("/:id/read", auth, async (req, res) => {
  try {
    await pool.query(
      "UPDATE notification SET read = TRUE WHERE id = $1 AND user_id = $2",
      [req.params.id, req.user.id]
    );
    res.json({ read: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Erro interno." });
  }
});

// PATCH /notifications/read-all — marca todas como lidas
r.patch("/read-all", auth, async (req, res) => {
  try {
    await pool.query(
      "UPDATE notification SET read = TRUE WHERE user_id = $1 AND read = FALSE",
      [req.user.id]
    );
    res.json({ read: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Erro interno." });
  }
});

module.exports = r;
