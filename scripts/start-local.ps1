param(
  [string]$Port = "3000"
)

$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

& node .\scripts\start-local.cjs $Port
