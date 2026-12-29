#!/usr/bin/env bash
# Private copy of the app for recording: own ports, own throwaway database, real Groq + Sarvam from .env.
# MOCK=1 bash scripts/servers.sh  -> mock providers instead.
set -euo pipefail
cd "$(dirname "$0")/../.."
W="$PWD/demo-video/.work"; mkdir -p "$W/logs"
export API_PORT="${API_PORT:-18080}" FRONTEND_PORT="${FRONTEND_PORT:-15173}" USE_MEMORY_DB=true MEMORY_DB_PATH="$W/db" OUTPUT_DIR="$W/output" RATE_LIMIT=off VITE_API_URL=
# patient with a slow connection, so real AI answers are used instead of the built-in fallback text
export LLM_TIMEOUT_MS="${LLM_TIMEOUT_MS:-14000}" NODE_OPTIONS="--network-family-autoselection-attempt-timeout=4000"
if [ "${MOCK:-0}" = 1 ]; then export LLM_PROVIDER=mock SPEECH_PROVIDER=mock GROQ_API_KEY= XAI_API_KEY= GROK_API_KEY=; fi
npm run seed -w backend
trap 'kill 0' EXIT
npm run start -w backend > "$W/logs/api.log" 2>&1 &
npm run dev -w frontend > "$W/logs/web.log" 2>&1 &
wait
