const fs = require("fs");
const path = require("path");

const moderationRules = require("./moderationRules.json");

const modelPath = path.join(__dirname, "moderationModel.json");
const categoryReasons = {
  explicit_language: "Contains profanity or offensive language.",
  harassment: "Looks like targeted harassment or abusive insults.",
  threats_and_self_harm: "Contains threatening or self-harm encouraging language.",
  sexual_misconduct: "Contains sexually abusive or predatory language."
};

let trainedModel = null;
if (fs.existsSync(modelPath)) {
  trainedModel = JSON.parse(fs.readFileSync(modelPath, "utf8"));
}

function normalizeMessage(content) {
  return String(content || "")
    .toLowerCase()
    .normalize("NFKC")
    .replace(/[@]/g, "a")
    .replace(/[0]/g, "o")
    .replace(/[1!]/g, "i")
    .replace(/[3]/g, "e")
    .replace(/[4]/g, "a")
    .replace(/[5$]/g, "s")
    .replace(/[7]/g, "t")
    .replace(/[^a-z0-9\u0900-\u097f\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function tokenize(normalizedText) {
  if (!normalizedText) {
    return [];
  }

  const words = normalizedText.split(" ").filter(Boolean);
  const bigrams = [];

  for (let index = 0; index < words.length - 1; index += 1) {
    bigrams.push(`${words[index]}_${words[index + 1]}`);
  }

  return [...words, ...bigrams];
}

function normalizeTerm(term) {
  return normalizeMessage(term);
}

function matchesRuleWord(normalizedMessage, compactMessage, word) {
  const normalizedWord = normalizeTerm(word);
  if (!normalizedWord) {
    return false;
  }

  const compactWord = normalizedWord.replace(/\s+/g, "");

  if (normalizedWord.includes(" ")) {
    return (
      normalizedMessage.includes(normalizedWord) ||
      compactMessage.includes(compactWord)
    );
  }

  const tokenPattern = new RegExp(`(^|\\s)${normalizedWord}(\\s|$)`, "u");
  return (
    tokenPattern.test(normalizedMessage) ||
    compactMessage.includes(compactWord)
  );
}

function sigmoid(value) {
  return 1 / (1 + Math.exp(-value));
}

function predictWithModel(normalizedMessage) {
  if (!trainedModel) {
    return null;
  }

  const tokens = tokenize(normalizedMessage);
  if (!tokens.length) {
    return null;
  }

  const labelScores = {};

  for (const label of trainedModel.labels) {
    let score = trainedModel.priors[label] || 0;
    const tokenTable = trainedModel.tokenLogProbabilities[label] || {};
    const fallback = trainedModel.fallbackLogProbabilities[label] || Math.log(1e-9);

    for (const token of tokens) {
      score += tokenTable[token] ?? fallback;
    }

    labelScores[label] = score;
  }

  const ranked = Object.entries(labelScores).sort((left, right) => right[1] - left[1]);
  const [bestLabel, bestScore] = ranked[0];
  const secondScore = ranked[1]?.[1] ?? -Infinity;
  const confidence = sigmoid(bestScore - secondScore);

  return {
    label: bestLabel,
    confidence,
    scores: labelScores
  };
}

function findRuleMatch(normalizedMessage, compactMessage) {
  for (const rule of moderationRules) {
    if (rule.words.some((word) => matchesRuleWord(normalizedMessage, compactMessage, word))) {
      return rule;
    }
  }

  return null;
}

function analyzeMessageContent(content) {
  const normalized = normalizeMessage(content);
  const compact = normalized.replace(/\s+/g, "");
  const ruleMatch = findRuleMatch(normalized, compact);
  const modelPrediction = predictWithModel(normalized);

  if (ruleMatch) {
    return {
      status: "flagged",
      category: ruleMatch.category,
      reason: `AI Reason: ${ruleMatch.reason}`,
      score: ruleMatch.score,
      source: "rules+model"
    };
  }

  if (
    modelPrediction &&
    modelPrediction.label !== "approved" &&
    modelPrediction.confidence >= 0.72
  ) {
    return {
      status: "flagged",
      category: modelPrediction.label,
      reason: `AI Reason: ${categoryReasons[modelPrediction.label] || "Detected risky language."}`,
      score: Number(modelPrediction.confidence.toFixed(3)),
      source: "trained-model"
    };
  }

  return {
    status: "approved",
    category: null,
    reason: null,
    score: modelPrediction ? Number((1 - modelPrediction.confidence).toFixed(3)) : 0.08,
    source: modelPrediction ? "trained-model" : "rules"
  };
}

module.exports = {
  analyzeMessageContent,
  moderationRules,
  normalizeMessage,
  tokenize,
  predictWithModel
};
