const { Router } = require("express");
const path = require("path");
const fs = require("fs");
const sharp = require("sharp");
const pool = require("../db/pool");
const { auth } = require("../middleware/auth");
const { upload, UPLOAD_DIR } = require("../middleware/upload");

const r = Router();

// ── Helpers ──
function fileUrl(req, category, filename) {
  return `${req.protocol}://${req.get("host")}/uploads/${category}/${filename}`;
}

async function processImage(inputPath, outputPath, opts = {}) {
  const { width = 1200, height, quality = 80 } = opts;
  let pipeline = sharp(inputPath).resize(width, height, { fit: "inside", withoutEnlargement: true });
  const ext = path.extname(outputPath).toLowerCase();
  if (ext === ".png") pipeline = pipeline.png({ quality });
  else if (ext === ".webp") pipeline = pipeline.webp({ quality });
  else if (ext === ".gif") pipeline = pipeline.gif();
  else pipeline = pipeline.jpeg({ quality });
  await pipeline.toFile(outputPath);
}

async function processAndReplace(filePath, opts) {
  const ext = path.extname(filePath);
  const tmpPath = filePath.replace(ext, `_tmp${ext}`);
  await processImage(filePath, tmpPath, opts);
  fs.renameSync(tmpPath, filePath);
}

// ── POST /upload/avatar — foto de perfil (redimensiona para 400x400) ──
r.post("/avatar", auth, (req, res, next) => { req.uploadCategory = "avatars"; next(); }, upload.single("file"), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: "Nenhum arquivo enviado." });

    // Processa: redimensiona para 400x400 crop quadrado
    const filePath = req.file.path;
    const ext = path.extname(filePath);
    const tmpPath = filePath.replace(ext, `_tmp${ext}`);
    await sharp(filePath)
      .resize(400, 400, { fit: "cover", position: "centre" })
      .jpeg({ quality: 85 })
      .toFile(tmpPath);
    fs.renameSync(tmpPath, filePath);

    const url = fileUrl(req, "avatars", req.file.filename);

    // Atualiza avatar_url no banco
    await pool.query('UPDATE "user" SET avatar_url = $1 WHERE id = $2', [url, req.user.id]);

    res.json({ url, filename: req.file.filename });
  } catch (err) {
    console.error("Avatar upload error:", err);
    res.status(500).json({ error: "Erro ao processar imagem." });
  }
});

// ── POST /upload/post — imagem de post (max 1200px wide) ──
r.post("/post", auth, (req, res, next) => { req.uploadCategory = "posts"; next(); }, upload.single("file"), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: "Nenhum arquivo enviado." });

    await processAndReplace(req.file.path, { width: 1200, quality: 85 });

    const url = fileUrl(req, "posts", req.file.filename);
    res.json({ url, filename: req.file.filename });
  } catch (err) {
    console.error("Post image upload error:", err);
    res.status(500).json({ error: "Erro ao processar imagem." });
  }
});

// ── POST /upload/ad — imagem de anúncio (max 800px wide) ──
r.post("/ad", auth, (req, res, next) => { req.uploadCategory = "ads"; next(); }, upload.single("file"), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: "Nenhum arquivo enviado." });

    await processAndReplace(req.file.path, { width: 800, quality: 80 });

    const url = fileUrl(req, "ads", req.file.filename);
    res.json({ url, filename: req.file.filename });
  } catch (err) {
    console.error("Ad image upload error:", err);
    res.status(500).json({ error: "Erro ao processar imagem." });
  }
});

// ── DELETE /upload/:category/:filename — remove arquivo (admin ou dono) ──
r.delete("/:category/:filename", auth, async (req, res) => {
  try {
    const { category, filename } = req.params;
    if (!["avatars", "posts", "ads"].includes(category)) {
      return res.status(400).json({ error: "Categoria inválida." });
    }
    // Só admin pode deletar qualquer arquivo
    if (req.user.role !== "admin") {
      return res.status(403).json({ error: "Sem permissão." });
    }
    const filePath = path.join(UPLOAD_DIR, category, filename);
    if (fs.existsSync(filePath)) {
      fs.unlinkSync(filePath);
      res.json({ deleted: true });
    } else {
      res.status(404).json({ error: "Arquivo não encontrado." });
    }
  } catch (err) {
    console.error("Delete file error:", err);
    res.status(500).json({ error: "Erro ao remover arquivo." });
  }
});

module.exports = r;
