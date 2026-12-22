$ErrorActionPreference = 'Continue'
$port = 8765
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location -LiteralPath $root

function Test-LocalPort {
    param([int]$Port)
    $client = New-Object System.Net.Sockets.TcpClient
    try {
        $async = $client.BeginConnect('127.0.0.1', $Port, $null, $null)
        $connected = $async.AsyncWaitHandle.WaitOne(400, $false)
        if ($connected -and $client.Connected) {
            $client.EndConnect($async)
            return $true
        }
        return $false
    } catch {
        return $false
    } finally {
        $client.Close()
    }
}

function Find-Executable {
    param([string]$Name, [string[]]$Candidates)
    $cmd = Get-Command $Name -ErrorAction SilentlyContinue
    if ($cmd) { return $cmd.Source }
    foreach ($path in $Candidates) {
        if ($path -and (Test-Path -LiteralPath $path)) {
            return $path
        }
    }
    return $null
}

$cloudflared = Find-Executable -Name 'cloudflared' -Candidates @(
    "${env:ProgramFiles(x86)}\cloudflared\cloudflared.exe",
    "$env:ProgramFiles\cloudflared\cloudflared.exe",
    "$env:LocalAppData\Programs\cloudflared\cloudflared.exe",
    (Join-Path $root 'tools\cloudflared.exe')
)

if (-not $cloudflared) {
    Write-Host ''
    Write-Host '[ERROR] cloudflared is not installed.' -ForegroundColor Red
    Write-Host 'Install it with: winget install --id Cloudflare.cloudflared -e'
    exit 1
}

$startedPhp = $null
if (-not (Test-LocalPort -Port $port)) {
    $php = Find-Executable -Name 'php' -Candidates @(
        "$env:USERPROFILE\php83\php.exe",
        'C:\php\php.exe',
        'C:\xampp\php\php.exe'
    )
    if (-not $php) {
        Write-Host ''
        Write-Host '[ERROR] PHP executable not found. Run start.cmd first or add php to PATH.' -ForegroundColor Red
        exit 1
    }

    Write-Host "Starting local Mahera server on http://127.0.0.1:$port ..." -ForegroundColor Cyan
    $phpArgs = @(
        '-d', 'upload_max_filesize=5M',
        '-d', 'post_max_size=8M',
        '-d', 'display_errors=0',
        '-S', "127.0.0.1:$port",
        '-t', 'public',
        'public/index.php'
    )
    $startedPhp = Start-Process -FilePath $php -ArgumentList $phpArgs -WorkingDirectory $root -WindowStyle Minimized -PassThru

    $ready = $false
    for ($i = 0; $i -lt 30; $i++) {
        Start-Sleep -Milliseconds 300
        if ($startedPhp.HasExited) {
            Write-Host '[ERROR] Local PHP server exited unexpectedly.' -ForegroundColor Red
            exit 1
        }
        if (Test-LocalPort -Port $port) {
            $ready = $true
            break
        }
    }
    if (-not $ready) {
        if (-not $startedPhp.HasExited) { Stop-Process -Id $startedPhp.Id -Force -ErrorAction SilentlyContinue }
        Write-Host "[ERROR] Local PHP server did not open port $port in time." -ForegroundColor Red
        exit 1
    }
    Write-Host "Local server is ready at http://127.0.0.1:$port/" -ForegroundColor Green
} else {
    Write-Host "Using existing local server at http://127.0.0.1:$port/" -ForegroundColor Green
}

Write-Host ''
Write-Host 'Creating public HTTPS link with Cloudflare Quick Tunnel...' -ForegroundColor Cyan
Write-Host 'Keep this window open while your client is viewing the site.' -ForegroundColor Yellow
Write-Host 'Press Ctrl+C to stop sharing.' -ForegroundColor Yellow
Write-Host ''

$urlShown = $false
try {
    & $cloudflared tunnel --no-autoupdate --url "http://127.0.0.1:$port" 2>&1 | ForEach-Object {
        $line = $_.ToString()
        if (-not $urlShown -and $line -match 'https://[a-z0-9-]+\.trycloudflare\.com') {
            $publicUrl = $Matches[0]
            $urlShown = $true
            try { Set-Clipboard -Value $publicUrl } catch {}
            Write-Host ''
            Write-Host '============================================================' -ForegroundColor Green
            Write-Host "  CLIENT HTTPS LINK : $publicUrl/" -ForegroundColor Green
            Write-Host "  ADMIN HTTPS LINK  : $publicUrl/admin" -ForegroundColor Cyan
            Write-Host '  (Store link has been copied to your clipboard!)' -ForegroundColor Gray
            Write-Host '============================================================' -ForegroundColor Green
            Write-Host ''
        } else {
            Write-Host $line
        }
    }
} finally {
    if ($startedPhp -and -not $startedPhp.HasExited) {
        Write-Host ''
        Write-Host 'Stopping local PHP server started by share.cmd...' -ForegroundColor Yellow
        Stop-Process -Id $startedPhp.Id -Force -ErrorAction SilentlyContinue
    }
}
