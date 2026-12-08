param(
  [int]$Port = 8080
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $MyInvocation.MyCommand.Path

$lanIp = Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue |
  Where-Object {
    $_.IPAddress -notlike '127.*' -and
    $_.IPAddress -notlike '169.254.*' -and
    $_.InterfaceAlias -notmatch 'vEthernet|Loopback|Bluetooth'
  } |
  Select-Object -First 1 -ExpandProperty IPAddress

if (-not $lanIp) {
  $lanIp = 'localhost'
}

Write-Host ""
Write-Host "Langit Petang Smartphone Preview Server" -ForegroundColor Cyan
Write-Host "  Local PC : http://localhost:$Port" -ForegroundColor Green
Write-Host "  Phone URL: http://${lanIp}:$Port" -ForegroundColor Yellow
Write-Host "  (Pastikan telefon & PC berada pada Wi-Fi yang sama. Tekan Ctrl+C untuk berhenti.)" -ForegroundColor Gray
Write-Host ""

$nodeScript = @"
const http = require('http');
const fs = require('fs');
const path = require('path');

const root = process.argv[1];
const port = Number(process.argv[2]);

const mime = {
  '.html': 'text/html; charset=utf-8',
  '.pdf': 'application/pdf',
  '.md': 'text/markdown; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml'
};

const server = http.createServer((req, res) => {
  const urlPath = (req.url || '/').split('?')[0];
  const rel = urlPath === '/' ? 'index.html' : urlPath.replace(/^\/+/, '');
  const fullPath = path.resolve(root, rel);
  if (!fullPath.startsWith(path.resolve(root))) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }
  fs.readFile(fullPath, (err, data) => {
    if (err) {
      res.writeHead(404);
      res.end('Not found');
      return;
    }
    const ext = path.extname(fullPath).toLowerCase();
    res.writeHead(200, { 'Content-Type': mime[ext] || 'application/octet-stream' });
    res.end(data);
  });
});

server.listen(port, '0.0.0.0', () => {
  console.log('Listening on 0.0.0.0:' + port);
});
"@

& node -e $nodeScript $root $Port
