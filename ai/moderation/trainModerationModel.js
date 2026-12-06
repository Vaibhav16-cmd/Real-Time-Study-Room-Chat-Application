const fs = require("fs");
const path = require("path");

const datasetPath = path.join(__dirname, "trainingData.json");
const outputPath = path.join(__dirname, "moderationModel.json");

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

function tokenize(text) {
  const normalized = normalizeMessage(text);
  if (!normalized) {
    return [];
  }

  const words = normalized.split(" ").filter(Boolean);
  const bigrams = [];

  for (let index = 0; index < words.length - 1; index += 1) {
    bigrams.push(`${words[index]}_${words[index + 1]}`);
  }

  return [...words, ...bigrams];
}

function trainModel(dataset) {
  const labelCounts = {};
  const tokenCountsByLabel = {};
  const totalTokensByLabel = {};
  const vocabulary = new Set();

  for (const sample of dataset) {
    const label = sample.label;
    const tokens = tokenize(sample.text);

    labelCounts[label] = (labelCounts[label] || 0) + 1;
    tokenCountsByLabel[label] ||= {};
    totalTokensByLabel[label] ||= 0;

    for (const token of tokens) {
      vocabulary.add(token);
      tokenCountsByLabel[label][token] = (tokenCountsByLabel[label][token] || 0) + 1;
      totalTokensByLabel[label] += 1;
    }
  }

  const labels = Object.keys(labelCounts);
  const totalSamples = dataset.length;
  const vocabularySize = vocabulary.size;
  const priors = {};
  const tokenLogProbabilities = {};
  const fallbackLogProbabilities = {};

  for (const label of labels) {
    priors[label] = Math.log(labelCounts[label] / totalSamples);
    tokenLogProbabilities[label] = {};

    const denominator = totalTokensByLabel[label] + vocabularySize;
    fallbackLogProbabilities[label] = Math.log(1 / denominator);

    for (const token of vocabulary) {
      const count = tokenCountsByLabel[label][token] || 0;
      tokenLogProbabilities[label][token] = Math.log((count + 1) / denominator);
    }
  }

  return {
    modelType: "multinomial_naive_bayes",
    version: 1,
    createdAt: new Date().toISOString(),
    totalSamples,
    labels,
    priors,
    fallbackLogProbabilities,
    tokenLogProbabilities,
    vocabulary: Array.from(vocabulary)
  };
}

const dataset = JSON.parse(fs.readFileSync(datasetPath, "utf8"));
const model = trainModel(dataset);

fs.writeFileSync(outputPath, `${JSON.stringify(model, null, 2)}\n`);
console.log(`Saved moderation model to ${outputPath}`);
