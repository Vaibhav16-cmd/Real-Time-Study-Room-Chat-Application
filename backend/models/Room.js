const bcrypt = require("bcrypt");
const { query, withTransaction, isValidUuid } = require("../config/db");

function mapRoom(row, members = [], includePassword = false) {
  if (!row) {
    return null;
  }

  const room = {
    _id: row.id,
    id: row.id,
    name: row.name,
    description: row.description,
    isPrivate: row.is_private,
    createdBy: row.created_by,
    members,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };

  if (includePassword) {
    room.password = row.password;
  }

  return room;
}

async function getMembersByRoomIds(roomIds, client = null) {
  if (!roomIds.length) {
    return new Map();
  }

  const { rows } = await query(
    `SELECT rm.room_id, u.id, u.name, u.email
     FROM room_members rm
     JOIN users u ON u.id = rm.user_id
     WHERE rm.room_id = ANY($1::uuid[])
     ORDER BY rm.joined_at ASC`,
    [roomIds],
    client
  );

  const grouped = new Map();
  for (const row of rows) {
    if (!grouped.has(row.room_id)) {
      grouped.set(row.room_id, []);
    }
    grouped.get(row.room_id).push({
      _id: row.id,
      id: row.id,
      name: row.name,
      email: row.email
    });
  }

  return grouped;
}

async function findByNameInsensitive(name) {
  const { rows } = await query(
    `SELECT id, name, description, is_private, created_by, created_at, updated_at
     FROM rooms
     WHERE LOWER(name) = LOWER($1)
     LIMIT 1`,
    [String(name || "").trim()]
  );

  return mapRoom(rows[0]);
}

async function create({ name, description = "", isPrivate = false, password = "", createdBy }) {
  const hashedPassword = isPrivate ? await bcrypt.hash(password, 10) : "";

  return withTransaction(async (client) => {
    const { rows } = await query(
      `INSERT INTO rooms (name, description, is_private, password, created_by)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING id, name, description, is_private, created_by, created_at, updated_at`,
      [name, description, Boolean(isPrivate), hashedPassword, createdBy],
      client
    );

    const roomRow = rows[0];

    await query(
      `INSERT INTO room_members (room_id, user_id)
       VALUES ($1, $2)
       ON CONFLICT (room_id, user_id) DO NOTHING`,
      [roomRow.id, createdBy],
      client
    );

    const membersMap = await getMembersByRoomIds([roomRow.id], client);
    return mapRoom(roomRow, membersMap.get(roomRow.id) || []);
  });
}

async function findAllWithMembers() {
  const { rows } = await query(
    `SELECT id, name, description, is_private, created_by, created_at, updated_at
     FROM rooms
     ORDER BY created_at DESC`
  );

  const membersMap = await getMembersByRoomIds(rows.map((row) => row.id));
  return rows.map((row) => mapRoom(row, membersMap.get(row.id) || []));
}

async function findById(id, { includePassword = false, client = null } = {}) {
  if (!isValidUuid(id)) {
    return null;
  }

  const { rows } = await query(
    `SELECT id, name, description, is_private, password, created_by, created_at, updated_at
     FROM rooms
     WHERE id = $1
     LIMIT 1`,
    [id],
    client
  );

  if (!rows[0]) {
    return null;
  }

  const membersMap = await getMembersByRoomIds([rows[0].id], client);
  return mapRoom(rows[0], membersMap.get(rows[0].id) || [], includePassword);
}

async function addMember(roomId, userId, client = null) {
  await query(
    `INSERT INTO room_members (room_id, user_id)
     VALUES ($1, $2)
     ON CONFLICT (room_id, user_id) DO NOTHING`,
    [roomId, userId],
    client
  );
}

async function removeMember(roomId, userId, client = null) {
  await query(
    "DELETE FROM room_members WHERE room_id = $1 AND user_id = $2",
    [roomId, userId],
    client
  );
}

function isMemberOrCreator(room, userId) {
  if (!room || !userId) {
    return false;
  }

  const idStr = String(userId);
  if (String(room.createdBy) === idStr) {
    return true;
  }

  return Array.isArray(room.members) && room.members.some((member) => {
    const memberId = member?._id || member?.id || member;
    return String(memberId) === idStr;
  });
}

async function matchPassword(room, enteredPassword) {
  if (!room?.password) {
    return false;
  }

  if (!room.password.startsWith("$2")) {
    return enteredPassword === room.password;
  }

  return bcrypt.compare(enteredPassword, room.password);
}

module.exports = {
  findByNameInsensitive,
  create,
  findAllWithMembers,
  findById,
  addMember,
  removeMember,
  isMemberOrCreator,
  matchPassword
};
