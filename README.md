# Real-Time Study Room

A full-stack study room application with:

- `frontend/` for the UI
- `backend/` for auth, rooms, chat, sockets, and moderation APIs
- `ai/` for AI moderation rules and related logic

## Project structure

```text
Real-Time-Study-Room/
  ai/
    moderation/
    models/
  backend/
    config/
    controllers/
    middleware/
    models/
    routes/
  frontend/
    js/
  package.json
  README.md
```

## Install

Backend dependencies:

```powershell
cd backend
npm install
npm run train:moderation
```

Frontend uses the local `frontend/server.js` static server, so Node.js is enough.

## Run from root

Backend:

```powershell
npm run start:backend
```

Frontend:

```powershell
npm run start:frontend
```

## Run manually

Backend:

```powershell
cd backend
node server.js
```

Frontend:

```powershell
cd frontend
node server.js
```

## Open in browser

- `http://localhost:5500/login`

## Notes

- Backend reads PostgreSQL and auth settings from `backend/.env` (`DATABASE_URL`, `JWT_SECRET`, `PORT`)
- Schema tables are initialized automatically on startup from `backend/config/schema.sql`
- Root `.gitignore` ignores dependencies and backend secrets
- The moderation system now supports a local trainable model in `ai/moderation/`
- Backend serves `frontend/` static files directly so the full app can be deployed as a single Node service (`npm start` from repo root)
