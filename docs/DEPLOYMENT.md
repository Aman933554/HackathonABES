# VINXA AI — Deployment Guide

## 1. Database (Supabase PostgreSQL)
1. Create a new Supabase project.
2. Enable the `pgvector` extension in SQL Editor:
   ```sql
   CREATE EXTENSION IF NOT EXISTS vector;
   ```
3. Run `supabase/migrations/001_initial.sql` and `supabase/migrations/002_upgrade_extensions.sql`.
4. Copy the PostgreSQL connection string (`DATABASE_URL`) and JWT Secret (`SUPABASE_JWT_SECRET`).

---

## 2. Backend (Render / Azure)
1. Create a Web Service pointing to `backend/`.
2. **Build Command:** `pip install -r requirements.txt`
3. **Start Command:** `uvicorn app.main:app --host 0.0.0.0 --port $PORT`
4. **Environment Variables:**
   - `DATABASE_URL`: Supabase Postgres URL
   - `JWT_SECRET`: Strong random secret
   - `SUPABASE_JWT_SECRET`: From Supabase Project Settings → API
   - `FRONTEND_URL`: Your deployed Vercel URL (for CORS & share links)
   - Optional AI keys: `OPENAI_API_KEY`, `DEEPGRAM_API_KEY`, `AZURE_OPENAI_API_KEY`, `AZURE_SPEECH_KEY`

---

## 3. Frontend (Vercel)
1. Import the repository into Vercel with Root Directory set to `frontend`.
2. **Environment Variables:**
   - `NEXT_PUBLIC_API_URL`: Your deployed backend URL (e.g. `https://vinxa-api.onrender.com`)
   - `NEXT_PUBLIC_SUPABASE_URL` / `NEXT_PUBLIC_SUPABASE_ANON_KEY` (if using Supabase Auth)
3. Deploy — Vercel automatically builds Next.js 15 (`next build`).

---

## 4. Post-Deployment Verification
1. Visit `https://your-frontend/dashboard/health` to confirm all 6 subsystems report `operational`.
2. Click **Instant Demo Login** to verify database seeding and end-to-end intelligence.
