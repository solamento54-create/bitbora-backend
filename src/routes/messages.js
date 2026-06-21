const { Router } = require("express");
const pool = require("../db/pool");
const { auth } = require("../middleware/auth");

const r = Router();

// GET /messages/conversations — minhas conversas
r.get("/conversations", auth, async (req, res) => {
  try {
    const { rows } = await pool.query(`
      SELECT c.id, c.updated_at,
        (SELECT json_agg(json_build_object('id', u.id, 'name', u.name, 'handle', u.handle, 'seed', u.seed))
         FROM conversation_participant cp2
         JOIN "user" u ON u.id = cp2.user_id
         WHERE cp2.conversation_id = c.id AND cp2.user_id <> $1
        ) AS participants,
        (SELECT text FROM message m WHERE m.conversation_id = c.id ORDER BY m.created_at DESC LIMIT 1) AS last_message
      FROM conversation c
      JOIN conversation_participant cp ON cp.conversation_id = c.id AND cp.user_id = $1
      ORDER BY c.updated_at DESC
    `, [req.user.id]);
    res.json(rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Erro interno." });
  }
});

// POST /messages/conversations — criar ou obter conversa com outro usuário
r.post("/conversations", auth, async (req, res) => {
  try {
    const { user_id } = req.body;
    if (!user_id) return res.status(400).json({ error: "user_id obrigatório." });
    if (user_id === req.user.id) return res.status(400).json({ error: "Não pode conversar consigo mesmo." });

    // Verifica se já existe conversa entre os dois
    const { rows: existing } = await pool.query(`
      SELECT cp1.conversation_id FROM conversation_participant cp1
      JOIN conversation_participant cp2 ON cp1.conversation_id = cp2.conversation_id
      WHERE cp1.user_id = $1 AND cp2.user_id = $2
      LIMIT 1
    `, [req.user.id, user_id]);

    if (existing[0]) {
      return res.json({ conversation_id: existing[0].conversation_id, created: false });
    }

    // Cria nova conversa
    const { rows: conv } = await pool.query("INSERT INTO conversation DEFAULT VALUES RETURNING id");
    const convId = conv[0].id;
    await pool.query(
      "INSERT INTO conversation_participant (conversation_id, user_id) VALUES ($1, $2), ($1, $3)",
      [convId, req.user.id, user_id]
    );
    res.status(201).json({ conversation_id: convId, created: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Erro interno." });
  }
});

// GET /messages/conversations/:id — mensagens de uma conversa
r.get("/conversations/:id", auth, async (req, res) => {
  try {
    // Verifica se o usuário participa
    const { rows: check } = await pool.query(
      "SELECT 1 FROM conversation_participant WHERE conversation_id = $1 AND user_id = $2",
      [req.params.id, req.user.id]
    );
    if (!check[0]) return res.status(403).json({ error: "Sem acesso a esta conversa." });

    const { rows } = await pool.query(`
      SELECT m.*, u.name AS sender_name, u.handle AS sender_handle, u.seed AS sender_seed
      FROM message m JOIN "user" u ON u.id = m.sender_id
      WHERE m.conversation_id = $1
      ORDER BY m.created_at ASC
    `, [req.params.id]);
    res.json(rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Erro interno." });
  }
});

// POST /messages/conversations/:id — enviar mensagem
r.post("/conversations/:id", auth, async (req, res) => {
  try {
    const { text } = req.body;
    if (!text) return res.status(400).json({ error: "Texto obrigatório." });

    // Verifica participação
    const { rows: check } = await pool.query(
      "SELECT 1 FROM conversation_participant WHERE conversation_id = $1 AND user_id = $2",
      [req.params.id, req.user.id]
    );
    if (!check[0]) return res.status(403).json({ error: "Sem acesso a esta conversa." });

    const { rows } = await pool.query(
      "INSERT INTO message (conversation_id, sender_id, text) VALUES ($1, $2, $3) RETURNING *",
      [req.params.id, req.user.id, text]
    );
    // Atualiza updated_at da conversa
    await pool.query("UPDATE conversation SET updated_at = now() WHERE id = $1", [req.params.id]);
    res.status(201).json(rows[0]);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Erro interno." });
  }
});

module.exports = r;
