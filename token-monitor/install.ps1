$ErrorActionPreference = "Stop"

$repo = "albinomn/antigravity-plugins"
$url = "https://github.com/$repo/releases/latest/download/token-monitor-windows-x64.zip"
$target = Join-Path $env:USERPROFILE ".gemini\config\plugins\token-monitor"
$tmpZip = Join-Path $env:TEMP ("token-monitor-" + [guid]::NewGuid().ToString("N") + ".zip")

try {
    Write-Host "Baixando Token Monitor para Windows..." -ForegroundColor Cyan
    Invoke-WebRequest -Uri $url -OutFile $tmpZip -UseBasicParsing

    if (Test-Path $target) {
        Remove-Item -Path $target -Recurse -Force
    }
    New-Item -ItemType Directory -Path $target -Force | Out-Null
    Expand-Archive -Path $tmpZip -DestinationPath $target -Force

    $exePath = Join-Path $target "bin\token-monitor-mcp.exe"
    $configObj = [ordered]@{
        mcpServers = [ordered]@{
            "token-monitor" = [ordered]@{
                command = $exePath
                args    = @()
            }
        }
    }
    $json = $configObj | ConvertTo-Json -Depth 4
    $cfgPath = Join-Path $target "mcp_config.json"
    [System.IO.File]::WriteAllText($cfgPath, $json + "`n", [System.Text.UTF8Encoding]::new($false))

    Write-Host ""
    Write-Host "Token Monitor instalado com sucesso em:" -ForegroundColor Green
    Write-Host "  $target"
    Write-Host ""
    Write-Host "Como abrir no Antigravity:" -ForegroundColor Yellow
    Write-Host "  1. Clique no botao '+' no topo do painel lateral direito e escolha 'Token Monitor', ou"
    Write-Host "  2. Peca no chat: `"abra o Token Monitor`""
}
finally {
    if (Test-Path $tmpZip) {
        Remove-Item -Path $tmpZip -Force -ErrorAction SilentlyContinue
    }
}
