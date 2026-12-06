const { analyzeMessageContent } = require("../moderation/moderationService");

const KNOWLEDGE_BASE = [
  {
    keywords: ["big o", "time complexity", "space complexity", "asymptotic"],
    title: "Big-O Complexity",
    summary: "Big-O describes how an algorithm's runtime or memory grows as input size (n) grows.",
    points: [
      "O(1): Constant time — hash map lookup or array index access.",
      "O(log n): Logarithmic — binary search (halving the search space each step).",
      "O(n): Linear — single pass through a list.",
      "O(n log n): Efficient sorting — Merge Sort, Heap Sort, Timsort.",
      "O(n^2): Quadratic — nested loops comparing pairs."
    ],
    example: "Binary search on 1,000,000 sorted items takes ~20 comparisons (log2(10^6) ≈ 20), whereas linear search takes up to 1,000,000."
  },
  {
    keywords: ["recursion", "base case", "call stack"],
    title: "Recursion",
    summary: "Recursion solves a problem by breaking it into smaller subproblems of the same shape until reaching a base case.",
    points: [
      "Always define a base case first so the function stops.",
      "Ensure every recursive call moves closer to the base case.",
      "Each call uses stack memory; deep recursion can cause a stack overflow without tail-call optimization or iteration."
    ],
    example: "factorial(n): if n <= 1 return 1; else return n * factorial(n - 1)."
  },
  {
    keywords: ["sql", "postgres", "postgresql", "nosql", "mongodb", "database"],
    title: "Relational (PostgreSQL) vs Document (MongoDB)",
    summary: "PostgreSQL stores structured rows with strict schemas, foreign keys, and ACID transactions; MongoDB stores flexible JSON-like documents.",
    points: [
      "Use PostgreSQL when data has clear relationships (users, rooms, messages, logs) and needs joins or transactions.",
      "Use indexes (e.g. B-tree on foreign keys and timestamps) to keep queries fast as tables grow.",
      "Parameterize queries ($1, $2) to prevent SQL injection."
    ],
    example: "SELECT m.*, u.name FROM messages m JOIN users u ON u.id = m.sender_id WHERE m.room_id = $1;"
  },
  {
    keywords: ["webrtc", "stun", "turn", "ice", "peer connection", "video call"],
    title: "How WebRTC Calls Work",
    summary: "WebRTC streams audio/video directly peer-to-peer after exchanging session descriptions (SDP) and network paths (ICE candidates) over a signaling server like Socket.IO.",
    points: [
      "Signaling: Peers exchange SDP offers/answers and ICE candidates through Socket.IO.",
      "STUN discovers your public IP/port; TURN relays media if a strict firewall blocks direct P2P.",
      "getUserMedia() requires HTTPS in production (localhost is an exception)."
    ],
    example: "Caller creates offer -> sends via Socket.IO -> Callee sets remote description & sends answer -> ICE candidates establish media flow."
  },
  {
    keywords: ["socket", "websocket", "socket.io", "real-time", "realtime"],
    title: "WebSockets & Socket.IO",
    summary: "Socket.IO maintains a persistent bidirectional connection between browser and server so updates push immediately without polling.",
    points: [
      "Rooms (socket.join(roomId)) group connections so broadcasts only reach participants in that room.",
      "Always authenticate the socket handshake (e.g. JWT in socket.handshake.auth.token) instead of trusting client-sent user IDs."
    ],
    example: "io.to(roomId).emit('receiveMessage', message);"
  },
  {
    keywords: ["pomodoro", "focus", "procrastinat", "study technique", "memorize", "memory", "active recall"],
    title: "Evidence-Based Study Methods",
    summary: "Combine Active Recall, Spaced Repetition, and Pomodoro sprints for maximum retention in less time.",
    points: [
      "Active Recall: Close your notes and test yourself—struggling to retrieve builds stronger memory than re-reading.",
      "Pomodoro: Work deeply for 25 minutes, then take a 5-minute break away from screens.",
      "Feynman Technique: Explain the concept in simple words; wherever you get stuck, review that exact gap."
    ],
    example: "Try 25m problem solving -> 5m recall summary in the AI Mentor tab -> 5m break."
  }
];

function evaluateMathExpression(input) {
  const cleaned = String(input || "")
    .replace(/^(what is|calculate|solve|compute|evaluate|=)\s+/i, "")
    .replace(/\?/g, "")
    .trim();

  if (!cleaned || cleaned.length > 80) {
    return null;
  }

  // Only allow safe arithmetic characters and Math-like identifiers
  const normalized = cleaned
    .replace(/\^/g, "**")
    .replace(/\bsqrt\(/gi, "Math.sqrt(")
    .replace(/\babs\(/gi, "Math.abs(")
    .replace(/\bround\(/gi, "Math.round(")
    .replace(/\bpow\(/gi, "Math.pow(")
    .replace(/\bpi\b/gi, "Math.PI");

  const stripped = normalized
    .replace(/Math\.(sqrt|abs|round|pow|PI)/g, "")
    .replace(/[0-9+\-*/%().,\s]/g, "");

  if (stripped.length > 0 || !/[0-9]/.test(normalized) || !/[+\-*/%]|Math\./.test(normalized)) {
    return null;
  }

  try {
    const fn = new Function(`"use strict"; return (${normalized});`);
    const result = fn();
    if (typeof result === "number" && Number.isFinite(result)) {
      const formatted = Number.isInteger(result) ? result : Number(result.toFixed(6));
      return { expression: cleaned, result: formatted };
    }
  } catch (error) {
    return null;
  }

  return null;
}

function formatContextSnippet(roomContext = []) {
  if (!Array.isArray(roomContext) || !roomContext.length) {
    return "";
  }

  return roomContext
    .slice(-10)
    .map((item) => `- ${item.senderName || "Student"}: ${item.content}`)
    .join("\n");
}

function buildFallbackStudyReply({ question, mode = "ask", roomContext = [], roomName = "" }) {
  const cleanQuestion = String(question || "").trim();
  const lower = cleanQuestion.toLowerCase();

  if (mode === "summarize") {
    if (!roomContext.length) {
      return [
        "**Room Summary**",
        roomName ? `Room **${roomName}** doesn't have enough chat messages yet to summarize.` : "There aren't any chat messages yet to summarize.",
        "- Send a few study notes or questions in chat, then click **Summarize** again!"
      ].join("\n");
    }

    const participants = [...new Set(roomContext.map((m) => m.senderName).filter(Boolean))];
    const questionLines = roomContext.filter((m) => m.content.includes("?"));
    const recentHighlights = roomContext.slice(-5).map((m) => `- **${m.senderName || "Student"}**: ${m.content}`);

    return [
      `**Study Room Summary${roomName ? ` — ${roomName}` : ""}**`,
      `- **Active participants (${participants.length}):** ${participants.join(", ") || "Study group"}`,
      `- **Messages reviewed:** ${roomContext.length}`,
      questionLines.length
        ? `- **Open questions raised:** ${questionLines.slice(-3).map((q) => `"${q.content}"`).join("; ")}`
        : "- **Open questions raised:** None explicitly marked with `?` yet.",
      "",
      "**Recent Discussion Highlights:**",
      ...recentHighlights,
      "",
      "**Suggested Next Step:** Pick one highlight above and quiz yourselves on it using the **Quiz Me** mode!"
    ].join("\n");
  }

  if (mode === "quiz") {
    const topic = cleanQuestion || (roomName ? `${roomName} topics` : "your current study topic");
    return [
      `**Quick Practice Quiz: ${topic}**`,
      `1. **Concept Check:** In your own words, what problem does **${topic}** solve and why is it important?`,
      `2. **Application:** Walk through a concrete example or edge case involving **${topic}**.`,
      `3. **Mistake Spotting:** What is one common misconception students make with **${topic}**, and how do you avoid it?`,
      "",
      "_Tip: Type your answer to Question 1 here and ask me to check your reasoning!_"
    ].join("\n");
  }

  if (mode === "plan") {
    const topic = cleanQuestion || "today's study session";
    return [
      `**Focused 50-Minute Study Plan: ${topic}**`,
      "- **0–10 min (Warm-up & Map):** Skim key definitions and list 3 specific questions you want answered.",
      "- **10–30 min (Deep Practice):** Work through 2–3 examples or problems without looking at solutions first.",
      "- **30–40 min (Active Recall):** Close your notes and explain the core idea out loud or in chat.",
      "- **40–50 min (Review & Break):** Check weak spots, log key takeaways, then take a 5–10 minute break."
    ].join("\n");
  }

  const mathResult = evaluateMathExpression(cleanQuestion);
  if (mathResult) {
    return [
      `**Calculation Result**`,
      `- Expression: \`${mathResult.expression}\``,
      `- Answer: **${mathResult.result}**`,
      "",
      "_Need a step-by-step breakdown or a practice variation? Ask me!_"
    ].join("\n");
  }

  const matched = KNOWLEDGE_BASE.find((entry) =>
    entry.keywords.some((kw) => lower.includes(kw))
  );

  if (matched) {
    return [
      `**${matched.title}**`,
      matched.summary,
      "",
      "**Key Points:**",
      ...matched.points.map((point) => `- ${point}`),
      "",
      `**Example:** \`${matched.example}\``
    ].join("\n");
  }

  if (mode === "explain") {
    return [
      `**Step-by-Step Breakdown: ${cleanQuestion}**`,
      "1. **Core Idea:** Start by identifying the main goal—what inputs or conditions do you have, and what output or concept are you trying to reach?",
      "2. **Intuition:** Connect it to something familiar before memorizing formulas or syntax.",
      "3. **Worked Example:** Test the idea on the smallest possible example first, then scale up.",
      "4. **Check Understanding:** Try explaining it in 2 sentences without notes.",
      "",
      "_Share a specific sub-question, formula, or code snippet and I'll walk through it with you!_"
    ].join("\n");
  }

  return [
    `**Study Mentor Guidance on:** "${cleanQuestion}"`,
    "- **Break it down:** Identify what you already know vs. the exact step where you got stuck.",
    "- **Test with an example:** Plug in simple numbers or a minimal case to see how the rule behaves.",
    "- **Use Study Modes:** Switch to **Explain**, **Quiz Me**, or **Study Plan** above for structured help.",
    "",
    "_Tip: Add `GEMINI_API_KEY` in `backend/.env` anytime to enable full generative AI responses for any subject._"
  ].join("\n");
}

async function callGeminiStudyMentor({ question, mode, roomContext, roomName }) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return null;
  }

  const model = process.env.GEMINI_MODEL || "gemini-2.5-flash";
  const contextText = formatContextSnippet(roomContext);

  const modeInstructions = {
    ask: "Answer clearly, concisely, and encourage understanding with a brief example when helpful.",
    explain: "Explain step by step in simple terms, using an analogy and a concrete example.",
    quiz: "Generate 3 short practice questions (with concise answers hidden or at the bottom) to test understanding.",
    summarize: "Summarize the study room discussion into key takeaways, open questions, and next study actions.",
    plan: "Create a practical time-boxed study plan using active recall and Pomodoro sprints."
  };

  const promptParts = [
    "You are NexChat AI Mentor, an encouraging, concise study assistant inside a collaborative real-time study room.",
    `Instruction: ${modeInstructions[mode] || modeInstructions.ask}`,
    roomName ? `Current study room: ${roomName}` : "",
    contextText ? `Recent room messages:\n${contextText}` : "",
    question ? `Student query: ${question}` : "Student requested help with the current room discussion."
  ].filter(Boolean);

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15000);

  try {
    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          contents: [{ role: "user", parts: [{ text: promptParts.join("\n\n") }] }],
          generationConfig: {
            temperature: 0.4,
            maxOutputTokens: 700
          }
        })
      }
    );

    if (!response.ok) {
      console.error("Gemini API error status:", response.status);
      return null;
    }

    const payload = await response.json();
    const text = payload?.candidates?.[0]?.content?.parts
      ?.map((part) => part.text || "")
      .join("")
      .trim();

    return text || null;
  } catch (error) {
    console.error("Gemini API request failed:", error.message || error);
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

async function generateStudyReply({ question, mode = "ask", roomContext = [], roomName = "" }) {
  const cleanQuestion = String(question || "").trim();
  const safeMode = ["ask", "explain", "quiz", "summarize", "plan"].includes(mode) ? mode : "ask";

  if (cleanQuestion) {
    const moderation = analyzeMessageContent(cleanQuestion);
    if (moderation.status === "flagged") {
      return {
        reply: "I can't help with harmful or abusive prompts. Ask me a study question, concept to explain, or practice quiz instead!",
        mode: safeMode,
        provider: "guardian-filter"
      };
    }
  }

  const geminiReply = await callGeminiStudyMentor({
    question: cleanQuestion,
    mode: safeMode,
    roomContext,
    roomName
  });

  if (geminiReply) {
    return {
      reply: geminiReply,
      mode: safeMode,
      provider: "gemini"
    };
  }

  return {
    reply: buildFallbackStudyReply({
      question: cleanQuestion,
      mode: safeMode,
      roomContext,
      roomName
    }),
    mode: safeMode,
    provider: "study-mentor"
  };
}

module.exports = {
  generateStudyReply,
  evaluateMathExpression
};
