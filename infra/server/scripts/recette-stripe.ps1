# Connects recette, on the laptop, to a Stripe TEST account (docs/integrations/stripe.md). A human runs it, in PowerShell:
#   powershell -ExecutionPolicy Bypass -File infra\server\scripts\recette-stripe.ps1
#
# It asks for the key without showing it, asks Stripe for the secret that signs its notifications, writes both in recette's .env,
# starts recette again, then starts one listener per site: Stripe's own command-line tool, which fetches the notifications from
# here, so that nothing new is open to the internet. Run it again to change the key. Undo: docs/integrations/stripe.md.
param(
  [string]$EnvFile = 'C:\upwilling-server\recette\.env',
  # For the tests: only defines the functions.
  [switch]$LoadOnly
)
$ErrorActionPreference = 'Stop'

$StripeImage = 'stripe/stripe-cli:v1.57.0@sha256:06cd14c5758daa6f7b5155b911a8d7b6c0499d069fdad5f3a05a6e4d11779585'
$Network = 'upwilling-recette_default'
$Agent = 'upwilling-deploy-agent-agent-1'
# The release that runs now, started with the same command as deploy-agent/agent.sh: only the three containers that read these values.
$Restart = 'd=/state/recette/releases/$(cat /state/recette/current) && docker compose -p upwilling-recette --project-directory $d -f $d/compose.recette.yaml --env-file /srv/recette/.env --env-file $d/image.env up -d --wait --wait-timeout 180 cms web-upwilling web-careerboost'
$Events = 'checkout.session.completed,checkout.session.async_payment_succeeded,checkout.session.async_payment_failed,checkout.session.expired'

function Read-TestKey([string]$Prompt) {
  $secure = Read-Host -Prompt $Prompt -AsSecureString
  $pointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
  try { return [Runtime.InteropServices.Marshal]::PtrToStringBSTR($pointer).Trim() }
  finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($pointer) }
}

function Assert-TestKey([string]$Key) {
  if ($Key -cmatch '^(sk|rk)_live_') { throw 'This is a LIVE key (real money). Recette only takes a test key. Nothing was changed.' }
  if ($Key -cmatch '^pk_') { throw 'This is the publishable key (pk_...). Copy the SECRET key (sk_test_...). Nothing was changed.' }
  if ($Key -cnotmatch '^(sk|rk)_test_\w+$') { throw 'This is not a Stripe test secret key (sk_test_...). Nothing was changed.' }
}

# Replaces or adds the given lines and leaves every other line as it is. The previous file stays beside it, as .env.before-stripe.
function Set-EnvValues([string]$Path, [System.Collections.IDictionary]$Values) {
  $text = [IO.File]::ReadAllText($Path)
  $newline = if ($text.Contains("`r`n")) { "`r`n" } else { "`n" }
  $lines = New-Object System.Collections.Generic.List[string]
  foreach ($line in ($text.TrimEnd("`r", "`n") -split "`r?`n")) {
    $name = ($line -split '=', 2)[0].Trim()
    if (-not $Values.Contains($name)) { $lines.Add($line) }
  }
  foreach ($name in $Values.Keys) { $lines.Add("$name=$($Values[$name])") }
  Copy-Item -LiteralPath $Path -Destination "$Path.before-stripe" -Force
  [IO.File]::WriteAllText($Path, (($lines -join $newline) + $newline), (New-Object Text.UTF8Encoding $false))
}

function Get-SigningSecret([string]$Site) {
  $env:STRIPE_DEVICE_NAME = "upwilling-recette-$Site"
  $output = docker run --rm -e STRIPE_API_KEY -e STRIPE_DEVICE_NAME $StripeImage listen --print-secret
  $secret = [regex]::Match(($output -join "`n"), 'whsec_\w+').Value
  if ($LASTEXITCODE -ne 0 -or $secret -eq '') { throw "Stripe gave no signing secret for $Site (see above). Nothing was changed." }
  return $secret
}

function Start-Listener([string]$Site) {
  $name = "upwilling-recette-stripe-$Site"
  if (docker ps -aq --filter "name=^$name$") { docker rm -f $name | Out-Null }
  $env:STRIPE_DEVICE_NAME = "upwilling-recette-$Site"
  docker run -d --name $name --restart unless-stopped --network $Network --memory 64m `
    --log-opt max-size=1m --log-opt max-file=2 -e STRIPE_API_KEY -e STRIPE_DEVICE_NAME $StripeImage `
    listen --events $Events --headers 'Host:recette-hooks.upwilling.fr' `
    --forward-to "http://cms:3000/api/webhooks/stripe/$Site" | Out-Null
  if ($LASTEXITCODE -ne 0) { throw "The listener of $Site did not start (see above)." }
}

if ($LoadOnly) { return }

try {
  if (-not (Test-Path -LiteralPath $EnvFile)) { throw "$EnvFile does not exist." }
  Write-Host 'The key stays hidden while you paste it (right-click or Ctrl+V), then press Enter.'
  $academy = Read-TestKey 'Stripe TEST secret key (sk_test_...)'
  Assert-TestKey $academy
  $association = Read-TestKey 'Another test key for Career Boost, or just Enter to use the same one'
  if ($association -eq '') { $association = $academy }
  Assert-TestKey $association
  $keys = [ordered]@{ upwilling = $academy; careerboost = $association }

  Write-Host '1/4 Downloading the Stripe command-line tool...'
  docker pull --quiet $StripeImage
  if ($LASTEXITCODE -ne 0) { throw 'The download failed. Nothing was changed.' }

  Write-Host '2/4 Asking Stripe for the signing secrets...'
  $values = [ordered]@{}
  foreach ($site in $keys.Keys) {
    $env:STRIPE_API_KEY = $keys[$site]
    $values["STRIPE_SECRET_KEY__$($site.ToUpperInvariant())"] = $keys[$site]
    $values["STRIPE_WEBHOOK_SECRET__$($site.ToUpperInvariant())"] = Get-SigningSecret $site
  }
  Set-EnvValues $EnvFile $values

  Write-Host '3/4 Starting recette again (one or two minutes)...'
  docker exec $Agent sh -c $Restart
  if ($LASTEXITCODE -ne 0) { throw 'Recette did not start again: send the lines above to the agent (they hold no key).' }

  Write-Host '4/4 Starting the listeners...'
  foreach ($site in $keys.Keys) {
    $env:STRIPE_API_KEY = $keys[$site]
    Start-Listener $site
  }
  Write-Host 'Done. Recette is connected to Stripe in test mode.' -ForegroundColor Green
}
catch {
  Write-Host $_.Exception.Message -ForegroundColor Red
  exit 1
}
finally {
  Remove-Item Env:STRIPE_API_KEY, Env:STRIPE_DEVICE_NAME -ErrorAction SilentlyContinue
}
