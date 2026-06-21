require("dotenv").config();

const http = require("http");
const express = require("express");
const cors = require("cors");
const path = require("path");
const { cleanExpiredTokens } = require("./middleware/auth");
const { setupWebSocket, sendToUser } = require("./ws");
const { setWsSender } = require("./middleware/notify");

const app = express();
const server = http.createServer(app);
const PORT = process.env.PORT || 3001;
const UPLOAD_DIR = process.env.UPLOAD_DIR || path.join(__dirname, "../uploads");

// ── Middlewares globais ──
app.use(cors({ origin: true, credentials: true }));
app.use(express.json({ limit: "10mb" }));

// ── Servir uploads como estáticos ──
app.use("/uploads", express.static(UPLOAD_DIR, { maxAge: "7d" }));

// ── Servir PWA assets (icons, manifest, service worker) ──
app.use(express.static(path.join(__dirname, "../public"), { maxAge: "7d" }));
// Service worker precisa ser servido sem cache para atualizar
app.get("/sw.js", (req, res) => {
  res.setHeader("Cache-Control", "no-cache");
  res.sendFile(path.join(__dirname, "../public/sw.js"));
});

// ── Health check ──
app.get("/health", (_, res) => res.json({ status: "ok", service: "bitbora-api", ws: true }));

// ── Rotas ──
app.use("/auth",     require("./routes/auth"));
app.use("/oauth",    require("./routes/oauth"));
app.use("/users",    require("./routes/users"));
app.use("/posts",    require("./routes/posts"));
app.use("/follows",  require("./routes/follows"));
app.use("/groups",   require("./routes/groups"));
app.use("/ads",      require("./routes/ads"));
app.use("/messages", require("./routes/messages"));
app.use("/upload",   require("./routes/upload"));
app.use("/notifications", require("./routes/notifications"));
app.use("/search",        require("./routes/search"));
app.use("/moderation",   require("./routes/moderation"));

// ── 404 ──
app.use((req, res) => {
  res.status(404).json({ error: `Rota não encontrada: ${req.method} ${req.path}` });
});

// ── Error handler global (inclui Multer) ──
app.use((err, req, res, _next) => {
  if (err.code === "LIMIT_FILE_SIZE") {
    return res.status(413).json({ error: "Arquivo muito grande. Máximo: 5MB." });
  }
  if (err.message?.includes("Tipo não permitido")) {
    return res.status(415).json({ error: err.message });
  }
  console.error("Erro não tratado:", err);
  res.status(500).json({ error: "Erro interno do servidor." });
});

// ── WebSocket ──
setupWebSocket(server);
setWsSender(sendToUser);

// ── Limpeza periódica de refresh tokens expirados (a cada 6h) ──
setInterval(cleanExpiredTokens, 6 * 60 * 60 * 1000);

// ── Start ──
server.listen(PORT, () => {
  console.log(`
  ╔══════════════════════════════════════╗
  ║   🚀 BitBora API + WebSocket        ║
  ║   http://localhost:${PORT}             ║
  ║   ws://localhost:${PORT}/ws            ║
  ╠══════════════════════════════════════╣
  ║   REST: /auth /users /posts /groups  ║
  ║   WS:   /ws?token=<jwt>             ║
  ╚══════════════════════════════════════╝
  `);
});
