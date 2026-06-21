const { Router } = require("express");
const pool = require("../db/pool");
const { auth } = require("../middleware/auth");
const { createNotification } = require("../middleware/notify");

const r = Router();

// POST /follows/:userId — seguir
r.post("/:userId", auth, async (req, res) => {
  try {
    if (req.params.userId === req.user.id) return res.status(400).json({ error: "Não pode seguir a si mesmo." });
    await pool.query(
      "INSERT INTO follow (follower_id, following_id) VALUES ($1, $2) ON CONFLICT DO NOTHING",
      [req.user.id, req.params.userId]
    );
    createNotification({ userId: req.params.userId, actorId: req.user.id, type: "follow", targetType: "user", targetId: req.user.id });
    res.json({ following: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Erro interno." });
  }
});

// DELETE /follows/:userId — deixar de seguir
r.delete("/:userId", auth, async (req, res) => {
  try {
    await pool.query(
      "DELETE FROM follow WHERE follower_id = $1 AND following_id = $2",
      [req.user.id, req.params.userId]
    );
    res.json({ following: false });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Erro interno." });
  }
});

// GET /follows/:userId/followers
r.get("/:userId/followers", auth, async (req, res) => {
  try {
    const { rows } = await pool.query(`
      SELECT u.id, u.name, u.handle, u.seed, u.verified, f.created_at AS followed_at
      FROM follow f JOIN "user" u ON u.id = f.follower_id
      WHERE f.following_id = $1 ORDER BY f.created_at DESC
    `, [req.params.userId]);
    res.json(rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Erro interno." });
  }
});

// GET /follows/:userId/following
r.get("/:userId/following", auth, async (req, res) => {
  try {
    const { rows } = await pool.query(`
      SELECT u.id, u.name, u.handle, u.seed, u.verified, f.created_at AS followed_at
      FROM follow f JOIN "user" u ON u.id = f.following_id
      WHERE f.follower_id = $1 ORDER BY f.created_at DESC
    `, [req.params.userId]);
    res.json(rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Erro interno." });
  }
});

module.exports = r;
