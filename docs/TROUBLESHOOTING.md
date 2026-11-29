# VINXA AI — Troubleshooting Guide

## 1. Cannot Connect to Backend
- **Symptom:** Frontend shows network errors or empty dashboard.
- **Fix:** Ensure FastAPI is running on port `8000` (`uvicorn app.main:app --reload --port 8000`) and `NEXT_PUBLIC_API_URL` in `frontend/.env.local` points to `http://localhost:8000`.

## 2. Demo Login Not Working / Missing Seed Data
- **Symptom:** `/api/auth/demo-login` fails or shows old schema errors.
- **Fix:** Stop the backend, delete `backend/vinxa.db` (SQLite), and restart the backend so `init_db()` recreates tables and `ensure_demo_account()` reseeds fresh data.

## 3. Microphone Not Working in Browser
- **Symptom:** Browser blocks `getUserMedia` or Web Speech API.
- **Fix:** Use `http://localhost:3000` (secure context) or HTTPS in production. Ensure microphone permissions are granted in Chrome/Edge. Alternatively, use the built-in **Demo Stream** button in Live Meeting Studio.

## 4. WebSocket Disconnects Unexpectedly
- **Symptom:** Live Meeting Studio shows `Reconnecting...`.
- **Fix:** The studio includes automatic reconnection with audio buffering. Check that the backend is running and that your JWT token has not expired.

## 5. AI Summary Empty or Provider Error
- **Symptom:** Summary generation fails when an external key is invalid.
- **Fix:** Remove invalid API keys from `backend/.env` to fall back cleanly to `DeterministicDemoAIProvider`, or verify your `OPENAI_API_KEY` / `AZURE_OPENAI_API_KEY` credentials. Check `/dashboard/health` for provider status.

## 6. Frontend Build Errors (`EPERM` or stale cache)
- **Symptom:** `next build` fails with webpack/cache errors on Windows.
- **Fix:** Delete `frontend/.next` and re-run `npx next build`. Ensure Node.js 18+ is installed.

## 7. CORS Errors
- **Symptom:** Browser console shows `Access-Control-Allow-Origin` blocked.
- **Fix:** Set `FRONTEND_URL` in `backend/.env` to match your frontend origin (e.g., `http://localhost:3000` or your Vercel URL).

## 8. Rate Limit Exceeded (`HTTP 429`)
- **Symptom:** API returns `"Rate limit exceeded. Please retry in a few seconds."`
- **Fix:** `RateLimitMiddleware` allows 120 requests/minute per IP. Wait a few seconds and retry.
