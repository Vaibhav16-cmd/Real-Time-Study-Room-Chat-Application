const Message = require("../models/Message");
const ModerationLog = require("../models/ModerationLog");
const { isValidUuid, withTransaction } = require("../config/db");

exports.getModerationDashboard = async (req, res) => {
  try {
    const dashboard = await Message.getModerationDashboardData();
    res.json(dashboard);
  } catch (error) {
    console.error("Get Moderation Dashboard Error:", error);
    res.status(500).json({ message: "Server error" });
  }
};

async function updateMessageStatus(req, res, nextStatus, actionTaken) {
  if (!isValidUuid(req.params.id)) {
    return res.status(404).json({ message: "Message not found" });
  }

  const updated = await withTransaction(async (client) => {
    const message = await Message.updateModeration(
      req.params.id,
      { status: nextStatus, reviewedAt: new Date() },
      client
    );

    if (!message) {
      return null;
    }

    await ModerationLog.create(
      {
        message: message.id,
        room: message.room?.id || message.room,
        sender: message.sender?.id || message.sender,
        category: message.moderation?.category,
        reason: message.moderation?.reason,
        actionTaken,
        status: nextStatus
      },
      client
    );

    return message;
  });

  if (!updated) {
    return res.status(404).json({ message: "Message not found" });
  }

  return res.json(updated);
}

exports.approveMessage = async (req, res) => {
  try {
    await updateMessageStatus(req, res, "approved", "approved");
  } catch (error) {
    console.error("Approve Message Error:", error);
    res.status(500).json({ message: "Server error" });
  }
};

exports.removeMessage = async (req, res) => {
  try {
    await updateMessageStatus(req, res, "removed", "removed");
  } catch (error) {
    console.error("Remove Message Error:", error);
    res.status(500).json({ message: "Server error" });
  }
};
