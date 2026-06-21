const { Router } = require("express");
const pool = require("../db/pool");
const { auth, adminOnly } = require("../middleware/auth");

const r = Router();

// ═══════════════════ REPORTS (denúncias) ═══════════════════

// POST /moderation/report — criar denúncia
r.post("/report", auth, async (req, res) => {
  try {
    const { target_type, target_id, reason, details } = req.body;
    if (!target_type || !target_id || !reason) {
      return res.status(400).json({ error: "target_type, target_id e reason obrigatórios." });
    }
    const valid = ["post", "comment", "user"];
    if (!valid.includes(target_type)) {
      return res.status(400).json({ error: `target_type deve ser: ${valid.join(", ")}` });
    }
    // Verifica duplicata
    const { rows: dup } = await pool.query(
      "SELECT id FROM report WHERE reporter_id = $1 AND target_type = $2 AND target_id = $3 AND status = 'pending'",
      [req.user.id, target_type, target_id]
    );
    if (dup[0]) return res.status(409).json({ error: "Você já denunciou este conteúdo." });

    const { rows } = await pool.query(
      "INSERT INTO report (reporter_id, target_type, target_id, reason, details) VALUES ($1, $2, $3, $4, $5) RETURNING *",
      [req.user.id, target_type, target_id, reason, details || ""]
    );
    res.status(201).json(rows[0]);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Erro interno." });
  }
});

// GET /moderation/reports — fila de moderação (admin)
r.get("/reports", auth, adminOnly, async (req, res) => {
  try {
    const { status = "pending", limit = 30, offset = 0 } = req.query;
    const { rows } = await pool.query(`
      SELECT r.*,
        u.name AS reporter_name, u.handle AS reporter_handle,
        rv.name AS reviewer_name
      FROM report r
      JOIN "user" u ON u.id = r.reporter_id
      LEFT JOIN "user" rv ON rv.id = r.reviewed_by
      WHERE r.status = $1
      ORDER BY r.created_at DESC
      LIMIT $2 OFFSET $3
    `, [status, limit, offset]);

    // Enriquecer com dados do alvo
    for (const rep of rows) {
      if (rep.target_type === "post") {
        const { rows: t } = await pool.query(
          "SELECT p.text, u.handle AS author_handle FROM post p JOIN \"user\" u ON u.id = p.user_id WHERE p.id = $1",
          [rep.target_id]
        );
        rep.target_preview = t[0] || null;
      } else if (rep.target_type === "user") {
        const { rows: t } = await pool.query(
          'SELECT name, handle FROM "user" WHERE id = $1', [rep.target_id]
        );
        rep.target_preview = t[0] || null;
      } else if (rep.target_type === "comment") {
        const { rows: t } = await pool.query("SELECT text FROM comment WHERE id = $1", [rep.target_id]);
        rep.target_preview = t[0] || null;
      }
    }
    res.json(rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Erro interno." });
  }
});

// GET /moderation/reports/counts — contagem por status
r.get("/reports/counts", auth, adminOnly, async (req, res) => {
  try {
    const { rows } = await pool.query(
      "SELECT status, COUNT(*)::int AS count FROM report GROUP BY status"
    );
    const counts = { pending: 0, reviewed: 0, dismissed: 0, actioned: 0 };
    rows.forEach((r) => { counts[r.status] = r.count; });
    res.json(counts);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Erro interno." });
  }
});

// PATCH /moderation/reports/:id — ação do admin (dismiss, action)
r.patch("/reports/:id", auth, adminOnly, async (req, res) => {
  try {
    const { status, action } = req.body;
    if (!["reviewed", "dismissed", "actioned"].includes(status)) {
      return res.status(400).json({ error: "Status deve ser: reviewed, dismissed ou actioned." });
    }

    const { rows: report } = await pool.query("SELECT * FROM report WHERE id = $1", [req.params.id]);
    if (!report[0]) return res.status(404).json({ error: "Denúncia não encontrada." });

    // Se actioned, aplica a ação
    if (status === "actioned" && action) {
      const rep = report[0];
      if (action === "delete" && rep.target_type === "post") {
        await pool.query("DELETE FROM post WHERE id = $1", [rep.target_id]);
      } else if (action === "delete" && rep.target_type === "comment") {
        await pool.query("DELETE FROM comment WHERE id = $1", [rep.target_id]);
      } else if (action === "ban" && rep.target_type === "user") {
        await pool.query('UPDATE "user" SET banned = TRUE WHERE id = $1', [rep.target_id]);
      } else if (action === "warn") {
        // Futuro: enviar warning ao usuário
      }
    }

    const { rows } = await pool.query(
      "UPDATE report SET status = $1, reviewed_by = $2 WHERE id = $3 RETURNING *",
      [status, req.user.id, req.params.id]
    );
    res.json(rows[0]);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Erro interno." });
  }
});

// ═══════════════════ BLOCKS ═══════════════════

// POST /moderation/block/:userId
r.post("/block/:userId", auth, async (req, res) => {
  try {
    if (req.params.userId === req.user.id) return res.status(400).json({ error: "Não pode bloquear a si mesmo." });
    await pool.query(
      "INSERT INTO block (blocker_id, blocked_id) VALUES ($1, $2) ON CONFLICT DO NOTHING",
      [req.user.id, req.params.userId]
    );
    // Remove follow mútuo
    await pool.query("DELETE FROM follow WHERE (follower_id = $1 AND following_id = $2) OR (follower_id = $2 AND following_id = $1)", [req.user.id, req.params.userId]);
    res.json({ blocked: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Erro interno." });
  }
});

// DELETE /moderation/block/:userId
r.delete("/block/:userId", auth, async (req, res) => {
  try {
    await pool.query("DELETE FROM block WHERE blocker_id = $1 AND blocked_id = $2", [req.user.id, req.params.userId]);
    res.json({ blocked: false });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Erro interno." });
  }
});

// GET /moderation/blocked — meus bloqueios
r.get("/blocked", auth, async (req, res) => {
  try {
    const { rows } = await pool.query(`
      SELECT b.blocked_id AS id, u.name, u.handle, u.seed, b.created_at
      FROM block b JOIN "user" u ON u.id = b.blocked_id
      WHERE b.blocker_id = $1 ORDER BY b.created_at DESC
    `, [req.user.id]);
    res.json(rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Erro interno." });
  }
});

module.exports = r;
