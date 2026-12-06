const { query, isValidUuid } = require("../config/db");

function mapMessageRow(row) {
  if (!row) {
    return null;
  }

  return {
    _id: row.id,
    id: row.id,
    room: row.room_name
      ? { _id: row.room_id, id: row.room_id, name: row.room_name }
      : row.room_id,
    sender: row.sender_name
      ? { _id: row.sender_id, id: row.sender_id, name: row.sender_name }
      : row.sender_id,
    content: row.content,
    moderation: {
      status: row.moderation_status || "approved",
      category: row.moderation_category || null,
      reason: row.moderation_reason || null,
      score: row.moderation_score ?? 0,
      reviewedAt: row.moderation_reviewed_at || null
    },
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

async function create({ room, sender, content, moderation = {} }, client = null) {
  const { rows } = await query(
    `INSERT INTO messages (
       room_id,
       sender_id,
       content,
       moderation_status,
       moderation_category,
       moderation_reason,
       moderation_score,
       moderation_reviewed_at
     )
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
     RETURNING *`,
    [
      room,
      sender,
      content,
      moderation.status || "approved",
      moderation.category || null,
      moderation.reason || null,
      moderation.score ?? 0,
      moderation.reviewedAt || null
    ],
    client
  );

  return mapMessageRow(rows[0]);
}

async function findByIdPopulated(id, client = null) {
  if (!isValidUuid(id)) {
    return null;
  }

  const { rows } = await query(
    `SELECT m.*, u.name AS sender_name, r.name AS room_name
     FROM messages m
     LEFT JOIN users u ON u.id = m.sender_id
     LEFT JOIN rooms r ON r.id = m.room_id
     WHERE m.id = $1
     LIMIT 1`,
    [id],
    client
  );

  return mapMessageRow(rows[0]);
}

async function findByRoomPopulated(roomId) {
  if (!isValidUuid(roomId)) {
    return [];
  }

  const { rows } = await query(
    `SELECT m.*, u.name AS sender_name
     FROM messages m
     LEFT JOIN users u ON u.id = m.sender_id
     WHERE m.room_id = $1
     ORDER BY m.created_at ASC`,
    [roomId]
  );

  return rows.map(mapMessageRow);
}

async function getModerationDashboardData() {
  const [countsResult, flaggedResult] = await Promise.all([
    query(
      `SELECT moderation_status, COUNT(*)::int AS count
       FROM messages
       GROUP BY moderation_status`
    ),
    query(
      `SELECT m.*, u.name AS sender_name, r.name AS room_name
       FROM messages m
       LEFT JOIN users u ON u.id = m.sender_id
       LEFT JOIN rooms r ON r.id = m.room_id
       WHERE m.moderation_status = 'flagged'
       ORDER BY m.created_at DESC`
    )
  ]);

  const summary = {
    total: 0,
    approved: 0,
    flagged: 0,
    removed: 0,
    categories: {}
  };

  for (const row of countsResult.rows) {
    const status = row.moderation_status || "approved";
    const count = Number(row.count) || 0;
    summary.total += count;
    if (Object.prototype.hasOwnProperty.call(summary, status)) {
      summary[status] = count;
    }
  }

  const flaggedMessages = flaggedResult.rows.map(mapMessageRow);
  for (const message of flaggedMessages) {
    const category = message.moderation?.category;
    if (category) {
      summary.categories[category] = (summary.categories[category] || 0) + 1;
    }
  }

  return { summary, flaggedMessages };
}

async function updateModeration(id, { status, reason = undefined, reviewedAt = new Date() }, client = null) {
  if (!isValidUuid(id)) {
    return null;
  }

  const { rows } = await query(
    `UPDATE messages
     SET moderation_status = $2,
         moderation_reason = COALESCE($3, moderation_reason),
         moderation_reviewed_at = $4,
         updated_at = NOW()
     WHERE id = $1
     RETURNING id`,
    [id, status, reason === undefined ? null : reason, reviewedAt],
    client
  );

  if (!rows[0]) {
    return null;
  }

  return findByIdPopulated(id, client);
}

module.exports = {
  create,
  findByIdPopulated,
  findByRoomPopulated,
  getModerationDashboardData,
  updateModeration
};
