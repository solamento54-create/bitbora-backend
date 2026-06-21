const { Pool } = require("pg");

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
});

// Teste de conexão ao iniciar
pool.query("SELECT 1").catch((err) => {
  console.error("❌ Falha ao conectar no PostgreSQL:", err.message);
  process.exit(1);
});

module.exports = pool;
