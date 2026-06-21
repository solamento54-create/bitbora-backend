const { Router } = require("express");
const pool = require("../db/pool");
const { auth, adminOnly } = require("../middleware/auth");

const r = Router();

// GET /groups
r.get("/", auth, async (req, res) => {
  try {
    const { rows } = await pool.query(`
      SELECT g.*,
        (SELECT COUNT(*) FROM group_member gm WHERE gm.group_id = g.id) AS members_count
      FROM "group" g ORDER BY g.created_at DESC
    `);
    res.json(rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Erro interno." });
  }
});

// POST /groups — admin only
r.post("/", auth, adminOnly, async (req, res) => {
  try {
    const { name, description } = req.body;
    if (!name) return res.status(400).json({ error: "Nome obrigatório." });
    const { rows } = await pool.query(
      `INSERT INTO "group" (name, description, created_by) VALUES ($1, $2, $3) RETURNING *`,
      [name, description || "", req.user.id]
    );
    // Criador entra como admin do grupo
    await pool.query(
      "INSERT INTO group_member (group_id, user_id, role) VALUES ($1, $2, 'admin')",
      [rows[0].id, req.user.id]
    );
    res.status(201).json(rows[0]);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Erro interno." });
  }
});

// DELETE /groups/:id — admin only
r.delete("/:id", auth, adminOnly, async (req, res) => {
  try {
    const { rowCount } = await pool.query('DELETE FROM "group" WHERE id = $1', [req.params.id]);
    if (rowCount === 0) return res.status(404).json({ error: "Grupo não encontrado." });
    res.json({ deleted: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Erro interno." });
  }
});

// POST /groups/:id/join
r.post("/:id/join", auth, async (req, res) => {
  try {
    await pool.query(
      "INSERT INTO group_member (group_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING",
      [req.params.id, req.user.id]
    );
    res.json({ joined: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Erro interno." });
  }
});

// DELETE /groups/:id/leave
r.delete("/:id/leave", auth, async (req, res) => {
  try {
    await pool.query(
      "DELETE FROM group_member WHERE group_id = $1 AND user_id = $2",
      [req.params.id, req.user.id]
    );
    res.json({ left: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Erro interno." });
  }
});

// GET /groups/:id/members
r.get("/:id/members", auth, async (req, res) => {
  try {
    const { rows } = await pool.query(`
      SELECT u.id, u.name, u.handle, u.seed, gm.role, gm.joined_at
      FROM group_member gm JOIN "user" u ON u.id = gm.user_id
      WHERE gm.group_id = $1 ORDER BY gm.joined_at
    `, [req.params.id]);
    res.json(rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Erro interno." });
  }
});

module.exports = r;
