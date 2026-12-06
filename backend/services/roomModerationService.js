const { query, isValidUuid } = require("../config/db");

async function isUserBannedFromRoom(roomId, userId, client = null) {
  if (!isValidUuid(roomId) || !isValidUuid(userId)) {
    return false;
  }

  const { rows } = await query(
    "SELECT 1 FROM room_banned_users WHERE room_id = $1 AND user_id = $2 LIMIT 1",
    [roomId, userId],
    client
  );

  return rows.length > 0;
}

async function applyFlagEscalation(roomId, userId, client = null) {
  const { rows } = await query(
    `INSERT INTO room_moderation_states (room_id, user_id, flagged_count, last_flagged_at)
     VALUES ($1, $2, 1, NOW())
     ON CONFLICT (room_id, user_id)
     DO UPDATE SET
       flagged_count = room_moderation_states.flagged_count + 1,
       last_flagged_at = NOW()
     RETURNING flagged_count`,
    [roomId, userId],
    client
  );

  const strikeCount = rows[0].flagged_count;

  if (strikeCount === 3) {
    await query(
      `UPDATE room_moderation_states
       SET warning_issued_at = NOW()
       WHERE room_id = $1 AND user_id = $2`,
      [roomId, userId],
      client
    );

    return {
      strikeCount,
      actionTaken: "warning_auto_removed",
      nextStatus: "removed",
      warning: "AI Guardian warning: one more violation in this room will get you kicked and banned.",
      shouldBan: false
    };
  }

  if (strikeCount >= 4) {
    const banReason = "Repeated AI moderation violations in this room";

    await query(
      `UPDATE room_moderation_states
       SET is_banned = TRUE,
           banned_at = NOW(),
           ban_reason = $3
       WHERE room_id = $1 AND user_id = $2`,
      [roomId, userId, banReason],
      client
    );

    await query(
      `INSERT INTO room_banned_users (room_id, user_id, banned_at, reason)
       VALUES ($1, $2, NOW(), $3)
       ON CONFLICT (room_id, user_id) DO NOTHING`,
      [roomId, userId, banReason],
      client
    );

    await query(
      "DELETE FROM room_members WHERE room_id = $1 AND user_id = $2",
      [roomId, userId],
      client
    );

    return {
      strikeCount,
      actionTaken: "banned_auto_removed",
      nextStatus: "removed",
      warning: "AI Guardian removed you from this room and banned you after repeated violations.",
      shouldBan: true
    };
  }

  return {
    strikeCount,
    actionTaken: "flagged",
    nextStatus: "flagged",
    warning: null,
    shouldBan: false
  };
}

module.exports = {
  isUserBannedFromRoom,
  applyFlagEscalation
};
