#!/usr/bin/env bash
# LiteCord v1.5.0 — 1-Command Backend Deploy Script (macOS / Linux)
# Deploys schema, Storage buckets, RLS policies, LiveKit secrets, and all Edge Functions
# to YOUR own free Supabase project, then prints a ready-to-paste 1-Click Invite Code.
set -euo pipefail

echo ""
echo "========================================================="
echo "  LiteCord BYOB Backend Setup (Supabase + LiveKit Cloud) "
echo "========================================================="
echo ""

if ! command -v supabase >/dev/null 2>&1; then
  echo "Error: Supabase CLI not found. Install it from https://supabase.com/docs/guides/cli" >&2
  exit 1
fi

read -r -p "Server Display Name (e.g. Squad HQ): " SERVER_NAME
SERVER_NAME="${SERVER_NAME:-My LiteCord Server}"

read -r -p "Supabase Project Ref (20-char ID from dashboard URL): " PROJECT_REF
PROJECT_REF="${PROJECT_REF//[[:space:]]/}"
if [[ ! "$PROJECT_REF" =~ ^[a-z0-9]{15,30}$ ]]; then
  echo "Error: Invalid Supabase Project Ref. Enter the 20-char lowercase alphanumeric ID." >&2
  exit 1
fi
SUPABASE_URL="https://${PROJECT_REF}.supabase.co"

read -r -p "Supabase Publishable Key (sb_publishable_...) or Legacy Anon Key (NEVER sb_secret_/service_role!): " ANON_KEY
ANON_KEY="${ANON_KEY//[[:space:]]/}"
if [[ -z "$ANON_KEY" || ${#ANON_KEY} -lt 20 ]]; then
  echo "Error: Enter a valid Supabase Publishable Key (sb_publishable_...) or Legacy Anon Key." >&2
  exit 1
fi
if [[ "$ANON_KEY" == sb_secret_* ]]; then
  echo "That is a Secret / service_role key! Copy your Publishable key (sb_publishable_...) instead." >&2
  exit 1
fi
ANON_KEY="$ANON_KEY" python3 - <<'PY'
import base64, json, os, sys
parts = os.environ["ANON_KEY"].split(".")
if len(parts) == 3:
    try:
        p = parts[1].replace("-", "+").replace("_", "/")
        p += "=" * ((4 - len(p) % 4) % 4)
        data = json.loads(base64.b64decode(p).decode("utf-8"))
        if data.get("role") == "service_role":
            print("That is a Secret / service_role key! Copy your Publishable key (sb_publishable_...) instead.", file=sys.stderr)
            sys.exit(1)
    except Exception:
        pass
PY

read -r -p "LiveKit Cloud URL (e.g. wss://your-app.livekit.cloud): " LIVEKIT_URL
read -r -p "LiveKit API Key: " LIVEKIT_KEY
read -r -s -p "LiveKit API Secret (hidden): " LIVEKIT_SECRET
echo ""

echo ""
echo "[1/4] Linking Supabase project ${PROJECT_REF} ..."
supabase link --project-ref "${PROJECT_REF}"

echo ""
echo "[2/4] Pushing database schema, RLS policies, Realtime & Storage buckets ..."
supabase db push

echo ""
echo "[3/4] Setting LiveKit secrets inside Supabase Edge Function Secrets ..."
supabase secrets set \
  "LIVEKIT_URL=${LIVEKIT_URL}" \
  "LIVEKIT_API_KEY=${LIVEKIT_KEY}" \
  "LIVEKIT_API_SECRET=${LIVEKIT_SECRET}"

echo ""
echo "[4/4] Deploying Edge Functions (livekit-token, livekit-mod, webhook) ..."
supabase functions deploy livekit-token
supabase functions deploy livekit-mod
supabase functions deploy webhook --no-verify-jwt

INVITE_CODE=$(SERVER_NAME="$SERVER_NAME" SUPABASE_URL="$SUPABASE_URL" ANON_KEY="$ANON_KEY" python3 - <<'PY'
import base64, json, os
payload = {
    "name": os.environ["SERVER_NAME"].strip(),
    "supabaseUrl": os.environ["SUPABASE_URL"].strip(),
    "supabaseAnonKey": os.environ["ANON_KEY"].strip(),
}
raw = json.dumps(payload, separators=(",", ":")).encode("utf-8")
b64 = base64.urlsafe_b64encode(raw).decode("ascii").rstrip("=")
print("litecord-cfg:" + b64)
PY
)

echo ""
echo "========================================================="
echo "  SUCCESS! Your LiteCord backend is live!                "
echo "========================================================="
echo ""
echo "Paste this 1-Click Friend Invite Code into LiteCord:"
echo ""
echo "${INVITE_CODE}"
echo ""
echo "(Contains ONLY server name, Project URL & Publishable key — ZERO Secret/LiveKit keys.)"
