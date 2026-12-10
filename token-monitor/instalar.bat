@echo off
setlocal enabledelayedexpansion

set "SRC=%~dp0"
set "TARGET=%USERPROFILE%\.gemini\config\plugins\token-monitor"

echo Instalando Token Monitor em "%TARGET%"...

if exist "%TARGET%" (
  rmdir /s /q "%TARGET%"
)
mkdir "%TARGET%\bin" "%TARGET%\dist" >nul 2>&1

copy /y "%SRC%plugin.json" "%TARGET%\plugin.json" >nul
copy /y "%SRC%bin\token-monitor-mcp.exe" "%TARGET%\bin\token-monitor-mcp.exe" >nul
copy /y "%SRC%dist\app.html" "%TARGET%\dist\app.html" >nul

powershell -NoProfile -ExecutionPolicy Bypass -Command ^
  "$t = Join-Path $env:USERPROFILE '.gemini\config\plugins\token-monitor';" ^
  "$exe = Join-Path $t 'bin\token-monitor-mcp.exe';" ^
  "$cfg = @{ mcpServers = @{ 'token-monitor' = @{ command = $exe; args = @() } } } | ConvertTo-Json -Depth 4;" ^
  "[System.IO.File]::WriteAllText((Join-Path $t 'mcp_config.json'), $cfg + \"`n\", [System.Text.UTF8Encoding]::new($false))"

if errorlevel 1 (
  echo.
  echo Erro ao instalar o Token Monitor.
  pause
  exit /b 1
)

echo.
echo Token Monitor instalado com sucesso em:
echo   %TARGET%
echo.
echo Como abrir no Antigravity:
echo   1. Clique no botao '+' no topo do painel lateral direito e escolha 'Token Monitor', ou
echo   2. Peca no chat: "abra o Token Monitor"
echo.
pause
