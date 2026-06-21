const { Router } = require("express");
const pool = require("../db/pool");
const { auth, adminOnly } = require("../middleware/auth");

const r = Router();

// GET /ads — todos ativos (usuários), todos (admin)
r.get("/", auth, async (req, res) => {
  try {
    const where = req.user.role === "admin" ? "" : "WHERE active = TRUE";
    const { rows } = await pool.query(`SELECT * FROM ad ${where} ORDER BY created_at DESC`);
    res.json(rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Erro interno." });
  }
});

// POST /ads — admin only
r.post("/", auth, adminOnly, async (req, res) => {
  try {
    const { title, body, image_url } = req.body;
    if (!title) return res.status(400).json({ error: "Título obrigatório." });
    const { rows } = await pool.query(
      "INSERT INTO ad (title, body, image_url, created_by) VALUES ($1, $2, $3, $4) RETURNING *",
      [title, body || "", image_url || "", req.user.id]
    );
    res.status(201).json(rows[0]);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Erro interno." });
  }
});

// PATCH /ads/:id — admin toggle active
r.patch("/:id", auth, adminOnly, async (req, res) => {
  try {
    const { active, title, body, image_url } = req.body;
    const sets = [];
    const vals = [];
    let i = 1;
    for (const [key, val] of [["active", active], ["title", title], ["body", body], ["image_url", image_url]]) {
      if (val !== undefined) { sets.push(`${key} = $${i}`); vals.push(val); i++; }
    }
    if (sets.length === 0) return res.status(400).json({ error: "Nenhum campo." });
    vals.push(req.params.id);
    const { rows } = await pool.query(
      `UPDATE ad SET ${sets.join(", ")} WHERE id = $${i} RETURNING *`, vals
    );
    if (!rows[0]) return res.status(404).json({ error: "Anúncio não encontrado." });
    res.json(rows[0]);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Erro interno." });
  }
});

// DELETE /ads/:id — admin only
r.delete("/:id", auth, adminOnly, async (req, res) => {
  try {
    const { rowCount } = await pool.query("DELETE FROM ad WHERE id = $1", [req.params.id]);
    if (rowCount === 0) return res.status(404).json({ error: "Anúncio não encontrado." });
    res.json({ deleted: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Erro interno." });
  }
});

module.exports = r;
