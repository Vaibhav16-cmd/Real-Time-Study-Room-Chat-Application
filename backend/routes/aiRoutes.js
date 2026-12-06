const express = require("express");
const { askStudyAssistant, getAiHistory } = require("../controllers/aiController");
const { protect } = require("../middleware/authMiddleware");

const router = express.Router();

router.post("/ask", protect, askStudyAssistant);
router.get("/history", protect, getAiHistory);

module.exports = router;
