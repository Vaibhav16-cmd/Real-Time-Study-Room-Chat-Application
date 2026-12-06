const { query } = require("../../backend/config/db");

async function create({ user = null, question = null, response = null }, client = null) {
  const { rows } = await query(
    `INSERT INTO ai_logs (user_id, question, response)
     VALUES ($1, $2, $3)
     RETURNING *`,
    [user, question, response],
    client
  );

  return rows[0];
}

module.exports = {
  create
};
