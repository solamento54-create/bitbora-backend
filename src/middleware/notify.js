const pool = require("../db/pool");

// Referência ao wsManager — será injetada pelo index.js
let wsSendToUser = null;

function setWsSender(fn) {
  wsSendToUser = fn;
}

/**
 * Cria uma notificação e envia via WebSocket em tempo real.
 * @param {Object} opts
 * @param {string} opts.userId - quem recebe
 * @param {string} opts.actorId - quem causou (pode ser null)
 * @param {string} opts.type - like | comment | follow | mention | announcement
 * @param {string} opts.targetType - post | comment | user
 * @param {string} opts.targetId - ID do alvo
 */
async function createNotification({ userId, actorId, type, targetType = "", targetId = null }) {
  // Não notifica a si mesmo
  if (userId === actorId) return null;

  try {
    const { rows } = await pool.query(
      `INSERT INTO notification (user_id, actor_id, type, target_type, target_id)
       VALUES ($1, $2, $3, $4, $5) RETURNING *`,
      [userId, actorId, type, targetType, targetId]
    );
    const notif = rows[0];

    // Busca dados do ator para o payload WS
    let actor = null;
    if (actorId) {
      const { rows: aRows } = await pool.query(
        'SELECT name, handle, seed FROM "user" WHERE id = $1',
        [actorId]
      );
      actor = aRows[0] || null;
    }

    const payload = {
      type: "notification",
      notification: {
        ...notif,
        actor_name: actor?.name,
        actor_handle: actor?.handle,
        actor_seed: actor?.seed,
      },
    };

    // Envia via WebSocket se disponível
    if (wsSendToUser) {
      wsSendToUser(userId, payload);
    }

    return notif;
  } catch (err) {
    console.error("Erro ao criar notificação:", err);
    return null;
  }
}

module.exports = { createNotification, setWsSender };
