const { WebSocketServer } = require("ws");
const jwt = require("jsonwebtoken");
const pool = require("./db/pool");

const SECRET = process.env.JWT_SECRET || "dev-secret";

// userId → Set<ws>
const clients = new Map();
// userId → { name, handle, seed }
const onlineUsers = new Map();

function setupWebSocket(server) {
  const wss = new WebSocketServer({ server, path: "/ws" });

  wss.on("connection", async (ws, req) => {
    // ── Auth via token na query string ──
    const url = new URL(req.url, "http://localhost");
    const token = url.searchParams.get("token");
    if (!token) { ws.close(4001, "Token obrigatório"); return; }

    let user;
    try {
      const decoded = jwt.verify(token, SECRET);
      const { rows } = await pool.query(
        'SELECT id, name, handle, seed, role FROM "user" WHERE id = $1 AND banned = FALSE',
        [decoded.id]
      );
      if (!rows[0]) { ws.close(4002, "Usuário não encontrado"); return; }
      user = rows[0];
    } catch {
      ws.close(4003, "Token inválido"); return;
    }

    // ── Registra cliente ──
    ws.userId = user.id;
    ws.userName = user.name;
    ws.userHandle = user.handle;
    ws.userSeed = user.seed;

    if (!clients.has(user.id)) clients.set(user.id, new Set());
    clients.get(user.id).add(ws);
    onlineUsers.set(user.id, { name: user.name, handle: user.handle, seed: user.seed });

    // Notifica presença online
    broadcast({ type: "presence", userId: user.id, online: true, handle: user.handle }, user.id);
    // Envia lista de quem está online
    send(ws, { type: "online_list", users: [...onlineUsers.keys()] });

    ws.on("message", async (raw) => {
      try {
        const msg = JSON.parse(raw);
        await handleMessage(ws, user, msg);
      } catch (err) {
        send(ws, { type: "error", message: "Mensagem inválida" });
      }
    });

    ws.on("close", () => {
      const userSockets = clients.get(user.id);
      if (userSockets) {
        userSockets.delete(ws);
        if (userSockets.size === 0) {
          clients.delete(user.id);
          onlineUsers.delete(user.id);
          broadcast({ type: "presence", userId: user.id, online: false, handle: user.handle }, user.id);
        }
      }
    });

    ws.on("error", () => {});
  });

  return wss;
}

async function handleMessage(ws, user, msg) {
  switch (msg.type) {
    case "send_message": {
      const { conversationId, text } = msg;
      if (!conversationId || !text) return;

      // Verifica participação
      const { rows: check } = await pool.query(
        "SELECT 1 FROM conversation_participant WHERE conversation_id = $1 AND user_id = $2",
        [conversationId, user.id]
      );
      if (!check[0]) { send(ws, { type: "error", message: "Sem acesso" }); return; }

      // Salva no banco
      const { rows } = await pool.query(
        "INSERT INTO message (conversation_id, sender_id, text) VALUES ($1, $2, $3) RETURNING *",
        [conversationId, user.id, text]
      );
      await pool.query("UPDATE conversation SET updated_at = now() WHERE id = $1", [conversationId]);

      const savedMsg = {
        ...rows[0],
        sender_name: user.name,
        sender_handle: user.handle,
        sender_seed: user.seed,
      };

      // Envia para todos os participantes da conversa
      const { rows: participants } = await pool.query(
        "SELECT user_id FROM conversation_participant WHERE conversation_id = $1",
        [conversationId]
      );
      for (const p of participants) {
        sendToUser(p.user_id, { type: "new_message", message: savedMsg, conversationId });
      }
      break;
    }

    case "typing": {
      const { conversationId, isTyping } = msg;
      if (!conversationId) return;

      const { rows: participants } = await pool.query(
        "SELECT user_id FROM conversation_participant WHERE conversation_id = $1 AND user_id <> $2",
        [conversationId, user.id]
      );
      for (const p of participants) {
        sendToUser(p.user_id, {
          type: "typing",
          conversationId,
          userId: user.id,
          handle: user.handle,
          isTyping: !!isTyping,
        });
      }
      break;
    }

    case "mark_read": {
      // Futuro: marcar mensagens como lidas
      break;
    }
  }
}

function send(ws, data) {
  if (ws.readyState === 1) ws.send(JSON.stringify(data));
}

function sendToUser(userId, data) {
  const sockets = clients.get(userId);
  if (sockets) {
    const payload = JSON.stringify(data);
    for (const ws of sockets) {
      if (ws.readyState === 1) ws.send(payload);
    }
  }
}

function broadcast(data, excludeUserId) {
  const payload = JSON.stringify(data);
  for (const [userId, sockets] of clients) {
    if (userId === excludeUserId) continue;
    for (const ws of sockets) {
      if (ws.readyState === 1) ws.send(payload);
    }
  }
}

module.exports = { setupWebSocket, sendToUser };
