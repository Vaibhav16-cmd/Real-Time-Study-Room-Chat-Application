const bcrypt = require("bcrypt");
const { query, isValidUuid } = require("../config/db");

function mapUser(row, includePassword = false) {
  if (!row) {
    return null;
  }

  const user = {
    _id: row.id,
    id: row.id,
    name: row.name,
    email: row.email,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };

  if (includePassword) {
    user.password = row.password;
  }

  return user;
}

async function findByEmail(email, { includePassword = false } = {}) {
  const normalized = String(email || "").trim().toLowerCase();
  if (!normalized) {
    return null;
  }

  const { rows } = await query(
    "SELECT id, name, email, password, created_at, updated_at FROM users WHERE LOWER(email) = $1 LIMIT 1",
    [normalized]
  );

  return mapUser(rows[0], includePassword);
}

async function findById(id, { includePassword = false } = {}) {
  if (!isValidUuid(id)) {
    return null;
  }

  const { rows } = await query(
    "SELECT id, name, email, password, created_at, updated_at FROM users WHERE id = $1 LIMIT 1",
    [id]
  );

  return mapUser(rows[0], includePassword);
}

async function create({ name, email, password }) {
  const hashedPassword = await bcrypt.hash(password, 10);
  const { rows } = await query(
    `INSERT INTO users (name, email, password)
     VALUES ($1, $2, $3)
     RETURNING id, name, email, created_at, updated_at`,
    [String(name).trim(), String(email).trim().toLowerCase(), hashedPassword]
  );

  return mapUser(rows[0]);
}

async function matchPassword(enteredPassword, hashedPassword) {
  if (!hashedPassword) {
    return false;
  }
  return bcrypt.compare(enteredPassword, hashedPassword);
}

module.exports = {
  findByEmail,
  findById,
  create,
  matchPassword
};
