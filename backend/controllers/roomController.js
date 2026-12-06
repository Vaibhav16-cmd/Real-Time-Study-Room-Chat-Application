const Room = require("../models/Room");
const { isValidUuid } = require("../config/db");
const { isUserBannedFromRoom } = require("../services/roomModerationService");

const normalizeString = (value) => (typeof value === "string" ? value.trim() : "");

function sanitizeRoom(room) {
  if (!room) {
    return room;
  }
  const copy = { ...room };
  delete copy.password;
  return copy;
}

exports.createRoom = async (req, res) => {
  try {
    const name = normalizeString(req.body.name);
    const description = normalizeString(req.body.description);
    const isPrivate = Boolean(req.body.isPrivate);
    const password = normalizeString(req.body.password);

    if (!name) {
      return res.status(400).json({ message: "Room name required" });
    }

    if (isPrivate && password.length < 4) {
      return res.status(400).json({ message: "Password must be at least 4 characters" });
    }

    const existingRoom = await Room.findByNameInsensitive(name);
    if (existingRoom) {
      return res.status(409).json({ message: "A room with this name already exists" });
    }

    const room = await Room.create({
      name,
      description,
      isPrivate,
      password: isPrivate ? password : "",
      createdBy: req.user.id
    });

    res.status(201).json(sanitizeRoom(room));
  } catch (error) {
    console.error("Create Room Error:", error);
    res.status(500).json({ message: "Server error" });
  }
};

exports.getRooms = async (req, res) => {
  try {
    const rooms = await Room.findAllWithMembers();
    res.json(rooms);
  } catch (error) {
    console.error("Get Rooms Error:", error);
    res.status(500).json({ message: "Server error" });
  }
};

exports.joinRoom = async (req, res) => {
  try {
    if (!isValidUuid(req.params.id)) {
      return res.status(404).json({ message: "Room not found" });
    }

    const room = await Room.findById(req.params.id, { includePassword: true });
    if (!room) {
      return res.status(404).json({ message: "Room not found" });
    }

    if (await isUserBannedFromRoom(room.id, req.user.id)) {
      return res.status(403).json({ message: "You are banned from this room" });
    }

    if (room.isPrivate && !Room.isMemberOrCreator(room, req.user.id)) {
      const password = normalizeString(req.body?.password);
      if (!password || !(await Room.matchPassword(room, password))) {
        return res.status(403).json({ message: "Password required to join private room" });
      }
    }

    await Room.addMember(room.id, req.user.id);
    const updatedRoom = await Room.findById(room.id);
    res.json(sanitizeRoom(updatedRoom));
  } catch (error) {
    console.error("Join Room Error:", error);
    res.status(500).json({ message: "Server error" });
  }
};

exports.getRoomById = async (req, res) => {
  try {
    if (!isValidUuid(req.params.id)) {
      return res.status(404).json({ message: "Room not found" });
    }

    const room = await Room.findById(req.params.id);
    if (!room) {
      return res.status(404).json({ message: "Room not found" });
    }

    if (await isUserBannedFromRoom(room.id, req.user.id)) {
      return res.status(403).json({ message: "You are banned from this room" });
    }

    if (room.isPrivate && !Room.isMemberOrCreator(room, req.user.id)) {
      return res.status(403).json({ message: "Join this private room with its password first" });
    }

    res.json(sanitizeRoom(room));
  } catch (error) {
    console.error("Get Room Error:", error);
    res.status(500).json({ message: "Server error" });
  }
};

exports.leaveRoom = async (req, res) => {
  try {
    if (!isValidUuid(req.params.id)) {
      return res.status(404).json({ message: "Room not found" });
    }

    const room = await Room.findById(req.params.id);
    if (!room) {
      return res.status(404).json({ message: "Room not found" });
    }

    await Room.removeMember(room.id, req.user.id);
    res.json({ message: "Left room successfully" });
  } catch (error) {
    console.error("Leave Room Error:", error);
    res.status(500).json({ message: "Server error" });
  }
};

exports.joinPrivateRoom = async (req, res) => {
  try {
    const roomId = normalizeString(req.body.roomId);
    const password = normalizeString(req.body.password);

    if (!isValidUuid(roomId)) {
      return res.status(404).json({ message: "Room not found" });
    }

    const room = await Room.findById(roomId, { includePassword: true });
    if (!room) {
      return res.status(404).json({ message: "Room not found" });
    }

    if (await isUserBannedFromRoom(room.id, req.user.id)) {
      return res.status(403).json({ message: "You are banned from this room" });
    }

    if (room.isPrivate && !(await Room.matchPassword(room, password))) {
      return res.status(401).json({ message: "Wrong password" });
    }

    await Room.addMember(room.id, req.user.id);
    const updatedRoom = await Room.findById(room.id);
    res.json({ ok: true, room: sanitizeRoom(updatedRoom) });
  } catch (error) {
    console.error("Join Private Room Error:", error);
    res.status(500).json({ message: "Server error" });
  }
};
