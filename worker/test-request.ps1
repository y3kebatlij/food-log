# Plan step 1 check: sends a test meal to the Worker and prints what came back.
# Usage (PowerShell, in the worker folder):
#   powershell -ExecutionPolicy Bypass -File test-request.ps1                      # local (npx wrangler dev)
#   powershell -ExecutionPolicy Bypass -File test-request.ps1 -Url https://food-log-api.<you>.workers.dev
# Reads the passcode from .dev.vars so you never have to type it here.
param(
  [string]$Url = "http://localhost:8787",
  [string]$Text = "two eggs, toast with butter and a coffee with milk"
)

$passcode = (Get-Content .dev.vars | Where-Object { $_ -match '^APP_PASSCODE=' }) -replace '^APP_PASSCODE=', ''
if (-not $passcode) { Write-Host "No APP_PASSCODE in .dev.vars" -ForegroundColor Red; exit 1 }
$headers = @{ "X-Passcode" = $passcode.Trim() }

Write-Host "1) Passcode check..." -ForegroundColor Cyan
Invoke-RestMethod -Uri "$Url/health" -Headers $headers | Format-List

Write-Host "2) Parsing: '$Text'" -ForegroundColor Cyan
$body = @{ text = $Text } | ConvertTo-Json
$result = Invoke-RestMethod -Uri "$Url/parse" -Method Post -Headers $headers -ContentType "application/json" -Body $body

foreach ($food in $result.foods) {
  $best = $food.matches | Select-Object -First 1
  if ($best) {
    $kcal = if ($null -ne $best.per100g.calories) { [math]::Round($best.per100g.calories * $food.grams / 100) } else { "n/a" }
    $protein = if ($null -ne $best.per100g.protein) { [math]::Round($best.per100g.protein * $food.grams / 100, 1) } else { "n/a" }
    Write-Host ("  {0} {1} {2} (~{3} g) -> USDA: {4} [{5}]  {6} kcal, {7} g protein" -f `
      $food.quantity, $food.unit, $food.name, $food.grams, $best.description, $best.dataType, $kcal, $protein)
  } else {
    Write-Host ("  {0} {1} {2} -> no USDA match" -f $food.quantity, $food.unit, $food.name) -ForegroundColor Yellow
  }
}
