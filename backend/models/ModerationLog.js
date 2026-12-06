const { query } = require("../config/db");

async function create({ message, room, sender, category = null, reason = null, actionTaken = null, status = "flagged" }, client = null) {
  const { rows } = await query(
    `INSERT INTO moderation_logs (message_id, room_id, sender_id, category, reason, action_taken, status)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     RETURNING *`,
    [message || null, room || null, sender || null, category, reason, actionTaken, status],
    client
  );

  return rows[0];
}

module.exports = {
  create
};
