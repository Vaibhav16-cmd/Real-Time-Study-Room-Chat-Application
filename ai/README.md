# AI Folder

This folder contains AI-related logic and data used by the project.

## Contents

- `moderation/moderationRules.json`:
  keyword-based moderation rules and categories
- `moderation/moderationService.js`:
  shared moderation analysis logic using rules plus the local trained model
- `moderation/trainingData.json`:
  starter dataset for the trainable moderation model
- `moderation/trainModerationModel.js`:
  local training script that builds `moderationModel.json`
- `moderation/moderationModel.json`:
  generated trained model used at runtime
- `models/AiLog.js`:
  PostgreSQL model helper reserved for AI interaction logging
