# Sharing Taiyaar

The permanent demo runs as two Render services: the API and the website. The quick link below runs both on one port.

## A. Quick link from a laptop

```bash
npm run share      # stop "npm run dev" first; needs: brew install cloudflared
```

It builds, starts the app on port 8080 and prints an `https://….trycloudflare.com` link. The link works only while that window is open and the laptop is awake and online. Every run makes a **new** link.

## B. Permanent link: Render (free) + MongoDB Atlas

1. Push this repo to GitHub.
2. Render → New → Blueprint → choose the repo. `render.yaml` describes `taiyaar-api` (Node) and `taiyaar-web` (static site).
3. Fill in the four secret values Render asks for: `MONGODB_URI`, `GROQ_API_KEY`, `SARVAM_API_KEY`, `JWT_SECRET` (32+ random characters). Everything else is in `render.yaml`. If Render adds a suffix to a service address, correct `FRONTEND_URL` and `VITE_API_URL` there and push.
4. Atlas → Network Access → allow `0.0.0.0/0` (free Render services have no fixed IP).

The free API sleeps after 15 idle minutes; the next visit then takes about a minute.

## Memory (Render free = 512 MB)

Measured on macOS, production build, 10 users at once (PDFs, quotation pictures, scheme questions), mock AI:

| `EMBEDDING_PROVIDER` | idle | peak |
|---|---|---|
| `minilm` (local model) | 244 MB | 617 MB |
| `hash` (no model) | 165 MB | 418 MB |

So Render uses `hash`: letter-group vectors plus keyword matching. It is a little weaker when the question and the document use different words or languages. Each model keeps its own document chunks, so a laptop on `minilm` and Render on `hash` can share one database.

## Limits that protect the AI and voice credits

| Limit | Default | Setting |
|---|---|---|
| All API calls | 600 per 5 min per IP | |
| Failed log-ins / sign-ups | 20 per 15 min / 20 per hour, per IP | |
| AI + voice requests | 80 per 10 min per account | `AI_LIMIT_PER_ACCOUNT` |
| AI + voice requests | 160 per 10 min per IP | `AI_LIMIT_PER_IP` |
| Calls sent to the LLM | 1,500 per day, everyone together | `LLM_DAILY_LIMIT` |
| Calls sent to the speech service | 300 per day, everyone together | `SPEECH_DAILY_LIMIT` |

The daily counts are in MongoDB (`usages`), shared by every server on that database, and restart at midnight UTC. `TRUST_PROXY=true` (visitor IP from Cloudflare's header) is only for the tunnel and Render.
