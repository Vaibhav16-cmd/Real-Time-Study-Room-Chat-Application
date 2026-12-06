const { query, isValidUuid } = require("../config/db");
const AiLog = require("../../ai/models/AiLog");
const Message = require("../models/Message");
const Room = require("../models/Room");
const { isUserBannedFromRoom } = require("../services/roomModerationService");
const { generateStudyReply } = require("../../ai/assistant/studyAssistantService");

exports.askStudyAssistant = async (req, res) => {
  try {
    const question = String(req.body?.question || "").trim();
    const mode = String(req.body?.mode || "ask").trim().toLowerCase();
    const roomId = req.body?.roomId ? String(req.body.roomId).trim() : null;

    if (!question && mode !== "summarize") {
      return res.status(400).json({ message: "Please enter a study question or topic." });
    }

    if (question.length > 2000) {
      return res.status(400).json({ message: "Question is too long (max 2000 characters)." });
    }

    let roomName = "";
    let roomContext = [];

    if (roomId) {
      if (!isValidUuid(roomId)) {
        return res.status(404).json({ message: "Room not found" });
      }

      const room = await Room.findById(roomId);
      if (!room) {
        return res.status(404).json({ message: "Room not found" });
      }

      if (await isUserBannedFromRoom(room.id, req.user.id)) {
        return res.status(403).json({ message: "You are banned from this room" });
      }

      if (room.isPrivate && !Room.isMemberOrCreator(room, req.user.id)) {
        return res.status(403).json({ message: "Access denied" });
      }

      roomName = room.name;
      const recentMessages = await Message.findByRoomPopulated(room.id);
      roomContext = recentMessages
        .filter((msg) => msg.moderation?.status !== "removed")
        .slice(-12)
        .map((msg) => ({
          senderName: msg.sender?.name || "Student",
          content: msg.content
        }));
    }

    const result = await generateStudyReply({
      question,
      mode,
      roomContext,
      roomName
    });

    const logged = await AiLog.create({
      user: req.user.id,
      question: question || `[${result.mode}]${roomName ? ` (${roomName})` : ""}`,
      response: result.reply
    });

    res.json({
      id: logged.id,
      question: logged.question,
      response: result.reply,
      mode: result.mode,
      provider: result.provider,
      createdAt: logged.created_at
    });
  } catch (error) {
    console.error("AI Ask Error:", error);
    res.status(500).json({ message: "Could not reach AI Study Mentor right now." });
  }
};

exports.getAiHistory = async (req, res) => {
  try {
    const { rows } = await query(
      `SELECT id, question, response, created_at
       FROM ai_logs
       WHERE user_id = $1
       ORDER BY created_at DESC
       LIMIT 15`,
      [req.user.id]
    );

    res.json(
      rows.map((row) => ({
        id: row.id,
        question: row.question,
        response: row.response,
        createdAt: row.created_at
      }))
    );
  } catch (error) {
    console.error("AI History Error:", error);
    res.status(500).json({ message: "Server error" });
  }
};
