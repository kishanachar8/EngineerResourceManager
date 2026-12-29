# Engineer Resource Manager

Full-stack resource management, Jira-style ticketing, attendance tracking, leave approval, analytics, and real-time team chat workspace.

## Stack

- **Backend:** Node.js, Express, MongoDB/Mongoose, Socket.IO, Helmet, Rate Limiting, Multer
- **Frontend:** React 18, Vite, React Router, Axios, Socket.IO Client

## Local Setup

1. Configure environment variables:
   - Copy `backend/.env.example` → `backend/.env` and set `MONGO_URI` and a strong `JWT_SECRET` (32+ chars in production).
   - Optionally copy `frontend/.env.example` → `frontend/.env`.
2. Install & start backend:
   ```bash
   cd backend
   npm install
   npm run seed   # optional demo data
   npm run dev
   ```
3. Install & start frontend:
   ```bash
   cd frontend
   npm install
   npm run dev
   ```

## Tests & Build

```bash
# Backend unit tests (security validators, file magic bytes, path guards, env validation)
cd backend && npm test

# Frontend unit tests & production build
cd frontend && npm test && npm run build
```

## Docker Compose

```bash
JWT_SECRET="replace-with-at-least-32-random-characters" docker compose up --build
```

- Frontend: `http://localhost:8080`
- Backend health check: `http://localhost:5000/api/health`

## Maintenance Scripts

- `node backend/scripts/backfill-engineer-user.js` — links existing `Engineer` documents to `User` accounts via `user` ObjectId ref.
