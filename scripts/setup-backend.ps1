# LiteCord v1.4.0 — 1-Command Backend Deploy Script (Windows PowerShell)
# Deploys the complete LiteCord database schema, Storage buckets, RLS policies,
# LiveKit Edge Function secrets, and all 3 Edge Functions to YOUR own free Supabase project.
# Prints a ready-to-paste 1-Click Friend Server Invite Code (`litecord-cfg:...`) at the end!
# NEVER prints or logs your LiveKit API Secret.

$ErrorActionPreference = "Stop"

Write-Host ""
Write-Host "=========================================================" -ForegroundColor Cyan
Write-Host "  LiteCord BYOB Backend Setup (Supabase + LiveKit Cloud) " -ForegroundColor Cyan
Write-Host "=========================================================" -ForegroundColor Cyan
Write-Host ""

if (-not (Get-Command supabase -ErrorAction SilentlyContinue)) {
  Write-Error "Supabase CLI not found. Install it first: winget install Supabase.CLI (or npm i -g supabase)"
}

$serverName = Read-Host "Server Display Name (e.g. Squad HQ)"
if ([string]::IsNullOrWhiteSpace($serverName)) { $serverName = "My LiteCord Server" }

$projectRef = Read-Host "Supabase Project Ref (the 20-char ID in your dashboard URL)"
if ([string]::IsNullOrWhiteSpace($projectRef)) {
  Write-Error "Supabase Project Ref is required."
}

$supabaseUrl = "https://$($projectRef.Trim()).supabase.co"
$anonKey = Read-Host "Supabase PUBLIC Anon Key (NEVER paste service_role!)"
if ([string]::IsNullOrWhiteSpace($anonKey) -or $anonKey.StartsWith("sb_secret_")) {
  Write-Error "Enter a valid PUBLIC anon / publishable key (never service_role or sb_secret_!)."
}

$livekitUrl = Read-Host "LiveKit Cloud URL (e.g. wss://your-app.livekit.cloud)"
$livekitKey = Read-Host "LiveKit API Key"
$livekitSecretSecure = Read-Host "LiveKit API Secret (hidden)" -AsSecureString
$bstr = [System.Runtime.InteropServices.Marshal]::SecureStringToBSTR($livekitSecretSecure)
try {
  $livekitSecret = [System.Runtime.InteropServices.Marshal]::PtrToStringAuto($bstr)
} finally {
  [System.Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr)
}

Write-Host "`n[1/4] Linking Supabase project $projectRef ..." -ForegroundColor Yellow
supabase link --project-ref $projectRef.Trim()

Write-Host "`n[2/4] Pushing database schema, RLS policies, Realtime & Storage buckets ..." -ForegroundColor Yellow
supabase db push

Write-Host "`n[3/4] Setting LiveKit secrets inside Supabase Edge Function Secrets ..." -ForegroundColor Yellow
supabase secrets set `
  "LIVEKIT_URL=$($livekitUrl.Trim())" `
  "LIVEKIT_API_KEY=$($livekitKey.Trim())" `
  "LIVEKIT_API_SECRET=$livekitSecret"

Write-Host "`n[4/4] Deploying Edge Functions (livekit-token, livekit-mod, webhook) ..." -ForegroundColor Yellow
supabase functions deploy livekit-token
supabase functions deploy livekit-mod
supabase functions deploy webhook

# Build 1-Click Friend Invite Code (strictly ONLY name + supabaseUrl + public anon key!)
$payloadJson = (@{
  name = $serverName.Trim()
  supabaseUrl = $supabaseUrl
  supabaseAnonKey = $anonKey.Trim()
} | ConvertTo-Json -Compress)
$bytes = [System.Text.Encoding]::UTF8.GetBytes($payloadJson)
$b64url = [Convert]::ToBase64String($bytes).TrimEnd('=').Replace('+', '-').Replace('/', '_')
$inviteCode = "litecord-cfg:$b64url"

Write-Host ""
Write-Host "=========================================================" -ForegroundColor Green
Write-Host "  SUCCESS! Your LiteCord backend is live!                " -ForegroundColor Green
Write-Host "=========================================================" -ForegroundColor Green
Write-Host ""
Write-Host "Paste this 1-Click Friend Invite Code into LiteCord -> Join a Friend's Server:" -ForegroundColor Cyan
Write-Host ""
Write-Host $inviteCode -ForegroundColor White
Write-Host ""
Write-Host "(Contains ONLY server name, public URL & public anon key — ZERO LiveKit secrets.)" -ForegroundColor DarkGray
Write-Host ""
