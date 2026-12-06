const path = require("path");
require("dotenv").config({ path: path.join(__dirname, ".env") });

const express = require("express");
const jwt = require("jsonwebtoken");
const cors = require("cors");
const http = require("http");
const { Server } = require("socket.io");

const { connectDB, withTransaction, isValidUuid } = require("./config/db");
const authRoutes = require("./routes/authRoutes");
const roomRoutes = require("./routes/roomRoutes");
const messageRoutes = require("./routes/messageRoutes");
const moderationRoutes = require("./routes/moderationRoutes");
const aiRoutes = require("./routes/aiRoutes");

const AiLog = require("../ai/models/AiLog");
const Message = require("./models/Message");
const ModerationLog = require("./models/ModerationLog");
const Room = require("./models/Room");
const User = require("./models/User");
const { analyzeMessageContent } = require("../ai/moderation/moderationService");
const { generateStudyReply } = require("../ai/assistant/studyAssistantService");
const {
  isUserBannedFromRoom,
  applyFlagEscalation
} = require("./services/roomModerationService");

if (!process.env.JWT_SECRET) {
  console.error("Missing JWT_SECRET environment variable.");
  process.exit(1);
}

const app = express();
const frontendDir = path.join(__dirname, "../frontend");

app.use(cors());
app.use(express.json());

app.get("/api/health", (req, res) => {
  res.json({ ok: true });
});

app.use("/api/auth", authRoutes);
app.use("/api/rooms", roomRoutes);
app.use("/api/messages", messageRoutes);
app.use("/api/moderation", moderationRoutes);
app.use("/api/ai", aiRoutes);

const htmlPages = new Map([
  ["/", "index.html"],
  ["/login", "login.html"],
  ["/register", "register.html"],
  ["/rooms", "rooms.html"],
  ["/chat", "chat.html"],
  ["/moderation", "moderation.html"]
]);

for (const [routePath, fileName] of htmlPages.entries()) {
  app.get(routePath, (req, res) => {
    res.sendFile(path.join(frontendDir, fileName));
  });
}

app.use(express.static(frontendDir));

const server = http.createServer(app);

const io = new Server(server, {
  cors: { origin: "*" }
});

io.use(async (socket, next) => {
  try {
    const token = socket.handshake.auth?.token;
    if (!token) {
      return next(new Error("Authentication required"));
    }

    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    const user = await User.findById(decoded.id);
    if (!user) {
      return next(new Error("Authentication failed"));
    }

    socket.user = {
      id: user.id,
      name: user.name
    };
    next();
  } catch (error) {
    next(new Error("Authentication failed"));
  }
});

let roomUsers = {};
let socketToUser = {};
const moderationQueues = new Map();

function removeSocketFromRoomState(socketId, roomId) {
  roomUsers[roomId] = (roomUsers[roomId] || []).filter(
    (participant) => participant.socketId !== socketId
  );
}

function emitRoomPresence(roomId) {
  io.to(roomId).emit("roomUsers", roomUsers[roomId] || []);
}

function enqueueModerationTask(roomId, senderId, task) {
  const key = `${roomId}:${senderId}`;
  const previous = moderationQueues.get(key) || Promise.resolve();
  const current = previous
    .catch(() => {})
    .then(task)
    .finally(() => {
      if (moderationQueues.get(key) === current) {
        moderationQueues.delete(key);
      }
    });

  moderationQueues.set(key, current);
  return current;
}

async function persistMessageAndModeration({ roomId, senderId, messageText }) {
  return withTransaction(async (client) => {
    const room = await Room.findById(roomId, { client });
    if (!room) {
      return { error: "Room not found" };
    }

    if (await isUserBannedFromRoom(roomId, senderId, client)) {
      return { error: "You are banned from this room", banned: true };
    }

    const moderation = analyzeMessageContent(messageText);
    let createdMessage = await Message.create(
      {
        room: roomId,
        sender: senderId,
        content: messageText,
        moderation
      },
      client
    );

    let moderationNotice = null;
    let shouldBan = false;
    let strikeCount = 0;
    let actionTaken = moderation.status;
    let finalStatus = moderation.status;
    let finalReason = moderation.reason;

    if (moderation.status === "flagged") {
      const escalation = await applyFlagEscalation(roomId, senderId, client);
      strikeCount = escalation.strikeCount;
      shouldBan = escalation.shouldBan;
      actionTaken = escalation.actionTaken;
      moderationNotice = escalation.warning;

      if (escalation.nextStatus === "removed") {
        finalStatus = "removed";
        finalReason = escalation.warning
          ? `${moderation.reason} ${escalation.warning}`
          : moderation.reason;

        createdMessage = await Message.updateModeration(
          createdMessage.id,
          {
            status: "removed",
            reason: finalReason,
            reviewedAt: new Date()
          },
          client
        );
      }
    }

    await ModerationLog.create(
      {
        message: createdMessage.id,
        room: roomId,
        sender: senderId,
        category: moderation.category,
        reason: finalReason,
        actionTaken,
        status: finalStatus
      },
      client
    );

    const populated = await Message.findByIdPopulated(createdMessage.id, client);

    return {
      room,
      message: populated,
      moderationNotice,
      strikeCount,
      shouldBan
    };
  });
}

io.on("connection", (socket) => {
  socket.on("joinRoom", async ({ roomId }) => {
    try {
      const userId = socket.user.id;
      const name = socket.user.name;

      if (!roomId || !isValidUuid(roomId)) {
        socket.emit("roomAccessDenied", {
          roomId,
          message: "Could not join this room."
        });
        return;
      }

      const room = await Room.findById(roomId);
      if (!room) {
        socket.emit("roomAccessDenied", {
          roomId,
          message: "This room no longer exists."
        });
        return;
      }

      if (await isUserBannedFromRoom(roomId, userId)) {
        socket.emit("roomAccessDenied", {
          roomId,
          message: "You have been banned from this room."
        });
        return;
      }

      if (room.isPrivate && !Room.isMemberOrCreator(room, userId)) {
        socket.emit("roomAccessDenied", {
          roomId,
          message: "Join this private room with its password first."
        });
        return;
      }

      socket.join(roomId);
      socketToUser[socket.id] = { roomId, name, userId };

      if (!roomUsers[roomId]) {
        roomUsers[roomId] = [];
      }

      const alreadyTracked = roomUsers[roomId].some(
        (participant) => participant.socketId === socket.id
      );

      if (!alreadyTracked) {
        roomUsers[roomId].push({
          socketId: socket.id,
          userId,
          name
        });
      }

      emitRoomPresence(roomId);
      socket.to(roomId).emit("user-connected", socket.id);
      socket.to(roomId).emit("notification", `${name} joined`);
    } catch (error) {
      console.error("Socket joinRoom error:", error);
      socket.emit("roomAccessDenied", {
        roomId,
        message: "Could not join this room right now."
      });
    }
  });

  socket.on("sendMessage", async (data) => {
    const roomMeta = socketToUser[socket.id];
    const senderId = socket.user.id;
    const senderName = socket.user.name;

    if (!data?.roomId || roomMeta?.roomId !== data.roomId || !data?.message?.trim()) {
      return;
    }

    try {
      await enqueueModerationTask(data.roomId, senderId, async () => {
        const result = await persistMessageAndModeration({
          roomId: data.roomId,
          senderId,
          messageText: data.message.trim()
        });

        if (result.error) {
          socket.emit("roomAccessDenied", {
            roomId: data.roomId,
            message: result.error
          });
          return;
        }

        io.to(data.roomId).emit("receiveMessage", result.message);

        if (result.moderationNotice) {
          socket.emit("moderationWarning", {
            roomId: data.roomId,
            message: result.moderationNotice,
            strikeCount: result.strikeCount,
            banned: result.shouldBan
          });
        }

        if (result.message.moderation?.status === "removed") {
          io.to(data.roomId).emit("notification", `AI Guardian automatically removed a message from ${senderName}.`);
        }

        if (result.shouldBan) {
          removeSocketFromRoomState(socket.id, data.roomId);
          emitRoomPresence(data.roomId);
          io.to(data.roomId).emit("user-disconnected", socket.id);
          io.to(data.roomId).emit("notification", `${senderName} was removed by AI Guardian.`);

          socket.emit("roomBanStatus", {
            roomId: data.roomId,
            message: "You were kicked out and banned from this room after repeated violations."
          });

          socket.leave(data.roomId);
          delete socketToUser[socket.id];
          return;
        }

        const rawText = data.message.trim();
        const aiMatch = rawText.match(/^(?:@ai|\/ai|\/ask)\s+([\s\S]+)$/i);
        if (aiMatch && result.message.moderation?.status === "approved") {
          const prompt = aiMatch[1].trim();
          if (prompt) {
            io.to(data.roomId).emit("aiTyping", { roomId: data.roomId, active: true });
            try {
              const recent = await Message.findByRoomPopulated(data.roomId);
              const roomContext = recent
                .filter((msg) => msg.moderation?.status !== "removed")
                .slice(-10)
                .map((msg) => ({
                  senderName: msg.sender?.name || "Student",
                  content: msg.content
                }));

              const aiResult = await generateStudyReply({
                question: prompt,
                mode: "ask",
                roomContext,
                roomName: result.room?.name || ""
              });

              await AiLog.create({
                user: senderId,
                question: prompt,
                response: aiResult.reply
              });

              io.to(data.roomId).emit("aiRoomMessage", {
                roomId: data.roomId,
                askedBy: senderName,
                question: prompt,
                content: aiResult.reply,
                provider: aiResult.provider,
                createdAt: new Date().toISOString()
              });
            } finally {
              io.to(data.roomId).emit("aiTyping", { roomId: data.roomId, active: false });
            }
          }
        }
      });
    } catch (error) {
      console.error("Socket sendMessage error:", error);
    }
  });

  socket.on("studyReaction", ({ roomId, emoji, label }) => {
    const roomMeta = socketToUser[socket.id];
    if (!roomId || roomMeta?.roomId !== roomId || !emoji) {
      return;
    }

    io.to(roomId).emit("studyReaction", {
      roomId,
      senderName: socket.user.name,
      emoji: String(emoji).slice(0, 8),
      label: String(label || "").slice(0, 32)
    });
  });

  socket.on("offer", ({ offer, to }) => {
    io.to(to).emit("offer", { offer, from: socket.id });
  });

  socket.on("answer", ({ answer, to }) => {
    io.to(to).emit("answer", { answer, from: socket.id });
  });

  socket.on("ice-candidate", ({ candidate, to }) => {
    io.to(to).emit("ice-candidate", { candidate, from: socket.id });
  });

  socket.on("disconnect", () => {
    const user = socketToUser[socket.id];
    if (!user) {
      return;
    }

    const { roomId, name } = user;

    removeSocketFromRoomState(socket.id, roomId);
    emitRoomPresence(roomId);
    io.to(roomId).emit("user-disconnected", socket.id);
    io.to(roomId).emit("notification", `${name} left`);

    delete socketToUser[socket.id];
  });
});

const PORT = process.env.PORT || 5000;

connectDB().then(() => {
  server.listen(PORT, () => {
    console.log(`Server running on port ${PORT}`);
  });
});
