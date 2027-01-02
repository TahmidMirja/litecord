param(
  [string]$Version = "1.0.2",
  [string]$Repo = "tahmidmirja/litecord",
  [string]$Notes = "LiteCord update with performance improvements, bug fixes, and new features.",
  [string]$KeyPath = "$env:USERPROFILE\.tauri\litecord.key",
  [string]$KeyPassword = "",
  [switch]$CreatePublicRepoIfMissing
)

$ErrorActionPreference = "Stop"

$exePath = "d:\Litecord\src-tauri\target\release\bundle\nsis\LiteCord_${Version}_x64-setup.exe"
$sigPath = "${exePath}.sig"
$manifestPath = "d:\Litecord\src-tauri\target\release\bundle\nsis\latest.json"

if (-not (Test-Path $exePath)) {
  throw "Installer not found at $exePath. Run 'npx tauri build' first."
}
if (-not (Test-Path $KeyPath)) {
  throw "Private minisign key not found at $KeyPath."
}

Write-Host "1/4 Signing $exePath ..."
Set-Location "d:\Litecord"
$env:TAURI_SIGNING_PRIVATE_KEY = [System.IO.File]::ReadAllText($KeyPath)
$env:TAURI_SIGNING_PRIVATE_KEY_PASSWORD = $KeyPassword
try {
  npx tauri signer sign --app-version $Version $exePath
} finally {
  Remove-Item Env:TAURI_SIGNING_PRIVATE_KEY -ErrorAction SilentlyContinue
  Remove-Item Env:TAURI_SIGNING_PRIVATE_KEY_PASSWORD -ErrorAction SilentlyContinue
}
if (-not (Test-Path $sigPath)) {
  throw "Signature file was not generated at $sigPath."
}

Write-Host "2/4 Generating BOM-free $manifestPath ..."
$sig = [System.IO.File]::ReadAllText($sigPath).Trim()
$pubDate = (Get-Date).ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ssZ")
$downloadUrl = "https://github.com/${Repo}/releases/download/v${Version}/LiteCord_${Version}_x64-setup.exe"

$manifest = [ordered]@{
  version   = $Version
  notes     = $Notes
  pub_date  = $pubDate
  platforms = [ordered]@{
    "windows-x86_64" = [ordered]@{
      signature = $sig
      url       = $downloadUrl
    }
  }
}
$jsonText = $manifest | ConvertTo-Json -Depth 5
$utf8NoBom = New-Object System.Text.UTF8Encoding($false)
[System.IO.File]::WriteAllText($manifestPath, $jsonText, $utf8NoBom)

Write-Host "3/4 Checking GitHub CLI auth ..."
gh auth status
if ($LASTEXITCODE -ne 0) {
  throw "Not logged into GitHub CLI. Run 'gh auth login' first, then re-run this script."
}

gh repo view $Repo *> $null
if ($LASTEXITCODE -ne 0) {
  if ($CreatePublicRepoIfMissing) {
    Write-Host "Creating PUBLIC releases-only repo $Repo (no source code pushed) ..."
    gh repo create $Repo --public --description "LiteCord signed desktop releases & auto-update feed (100% Free Forever)"
    if ($LASTEXITCODE -ne 0) { throw "Failed to create repo $Repo." }
  } else {
    throw "Repo $Repo not found. Re-run with -CreatePublicRepoIfMissing to create it."
  }
}

Write-Host "4/4 Publishing GitHub Release v${Version} ..."
$tag = "v${Version}"
$prevEap = $ErrorActionPreference
$ErrorActionPreference = "Continue"
gh release view $tag -R $Repo 2>&1 | Out-Null
$releaseExists = ($LASTEXITCODE -eq 0)
$ErrorActionPreference = $prevEap
if ($releaseExists) {
  gh release upload $tag $exePath $sigPath $manifestPath -R $Repo --clobber
} else {
  gh release create $tag $exePath $sigPath $manifestPath -R $Repo --title "LiteCord v${Version}" --notes $Notes --latest
}
if ($LASTEXITCODE -ne 0) { throw "Failed to publish GitHub release." }

Write-Host ""
Write-Host "LIVE AUTO-UPDATE FEED READY!"
Write-Host "https://github.com/${Repo}/releases/latest/download/latest.json"
