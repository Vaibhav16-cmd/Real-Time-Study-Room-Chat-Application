const Message = require("../models/Message");
const Room = require("../models/Room");
const { isValidUuid } = require("../config/db");
const { isUserBannedFromRoom } = require("../services/roomModerationService");

// SAVE MESSAGE
exports.saveMessage = async (roomId, sender, content) => {
  return Message.create({
    room: roomId,
    sender,
    content
  });
};

// GET ROOM MESSAGES (CHAT HISTORY)
exports.getRoomMessages = async (req, res) => {
  try {
    if (!isValidUuid(req.params.roomId)) {
      return res.status(404).json({ message: "Room not found" });
    }

    const room = await Room.findById(req.params.roomId);
    if (!room) {
      return res.status(404).json({ message: "Room not found" });
    }

    if (await isUserBannedFromRoom(room.id, req.user.id)) {
      return res.status(403).json({ message: "You are banned from this room" });
    }

    if (room.isPrivate && !Room.isMemberOrCreator(room, req.user.id)) {
      return res.status(403).json({ message: "Access denied" });
    }

    const messages = await Message.findByRoomPopulated(req.params.roomId);
    res.json(messages);
  } catch (error) {
    console.error("Get Room Messages Error:", error);
    res.status(500).json({ message: "Server error" });
  }
};
