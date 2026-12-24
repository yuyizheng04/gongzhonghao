@echo off
cd /d "%~dp0"
where node.exe >nul 2>&1 || (echo Node.js 22 or later is required. & pause & exit /b 1)
node.exe -e "require('sharp');require.resolve('dompurify');require.resolve('pdf-lib/dist/pdf-lib.min.js');require.resolve('pdfjs-dist/build/pdf.min.mjs')" 2>nul
if errorlevel 1 (
  call npm.cmd ci --ignore-scripts --no-audit --no-fund
  if errorlevel 1 (pause & exit /b 1)
)
curl.exe --noproxy "*" -fsS -o NUL http://127.0.0.1:17635/api/list 2>nul
if not errorlevel 1 (
  start "" "http://127.0.0.1:17635/"
  exit /b
)
start "" /b node.exe launch.mjs
node.exe server.mjs
if errorlevel 1 pause
