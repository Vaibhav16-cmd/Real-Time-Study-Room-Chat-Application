const fs = require("fs");
const path = require("path");
const { Pool } = require("pg");

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isValidUuid(value) {
  return typeof value === "string" && UUID_REGEX.test(value.trim());
}

function resolveSslConfig(connectionString) {
  if (process.env.DATABASE_SSL === "false") {
    return false;
  }
  if (process.env.DATABASE_SSL === "true") {
    return { rejectUnauthorized: false };
  }

  const isLocalHost =
    connectionString.includes("localhost") ||
    connectionString.includes("127.0.0.1");

  return isLocalHost ? false : { rejectUnauthorized: false };
}

let pool = null;

function getPool() {
  if (pool) {
    return pool;
  }

  const connectionString = process.env.DATABASE_URL || process.env.POSTGRES_URL;
  if (!connectionString) {
    throw new Error("Missing DATABASE_URL environment variable.");
  }

  pool = new Pool({
    connectionString,
    ssl: resolveSslConfig(connectionString)
  });

  return pool;
}

async function query(text, params = [], client = null) {
  const executor = client || getPool();
  return executor.query(text, params);
}

async function withTransaction(callback) {
  const client = await getPool().connect();
  try {
    await client.query("BEGIN");
    const result = await callback(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

async function connectDB() {
  const connectionString = process.env.DATABASE_URL || process.env.POSTGRES_URL;
  if (!connectionString) {
    console.error("Missing DATABASE_URL environment variable.");
    process.exit(1);
  }

  try {
    const activePool = getPool();
    await activePool.query("SELECT 1");

    const schemaSql = fs.readFileSync(path.join(__dirname, "schema.sql"), "utf8");
    await activePool.query(schemaSql);

    console.log("PostgreSQL connected");
  } catch (error) {
    console.error("PostgreSQL connection error:", error.message || error);
    process.exit(1);
  }
}

module.exports = {
  connectDB,
  getPool,
  query,
  withTransaction,
  isValidUuid
};
