
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new()
$nodePath = (Get-Command node.exe -ErrorAction Stop).Source
if ($env:GETH_BIN) {
    $gethPath = $env:GETH_BIN
} else {
    $geth = Get-Command geth.exe -ErrorAction SilentlyContinue
    if ($geth) { $gethPath = $geth.Source }
    else { $gethPath = Join-Path $env:LOCALAPPDATA 'EthereumLabsRuntime\geth-windows-amd64-1.17.11-8f1cb155\geth.exe' }
}
$projectRoot = Split-Path -Parent $PSScriptRoot

function Get-FreePort {
    $listener = [Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback, 0)
    $listener.Start()
    try { return $listener.LocalEndpoint.Port }
    finally { $listener.Stop() }
}

$geth = $null
try {
    if (!(Test-Path -LiteralPath $gethPath)) { throw 'Geth не найден. Установите его или задайте путь в переменной GETH_BIN.' }
    $rpcPort = Get-FreePort
    do { $authPort = Get-FreePort } while ($authPort -eq $rpcPort)
    $dataDir = Join-Path $env:TEMP ('dao-tests-' + [guid]::NewGuid().ToString('N'))
    New-Item -ItemType Directory -Path $dataDir | Out-Null
    $args = @('--dev', '--dev.period', '1', '--datadir', ('"' + $dataDir + '"'), '--http', '--http.addr', '127.0.0.1', '--http.port', $rpcPort, '--http.api', 'eth,net,web3', '--authrpc.port', $authPort, '--ipcdisable', '--nodiscover', '--port', '0')
    Write-Host 'Запускаю отдельную локальную сеть Geth...'
    $geth = Start-Process -FilePath $gethPath -ArgumentList $args -PassThru -WindowStyle Hidden
    $env:DAO_TEST_RPC = 'http://127.0.0.1:' + $rpcPort
    $rpcBody = '{"jsonrpc":"2.0","method":"eth_chainId","params":[],"id":1}'
    $ready = $false
    for ($i = 0; $i -lt 40; $i++) {
        if ($geth.HasExited) { throw 'Geth завершился при запуске.' }
        try {
            $response = Invoke-RestMethod -Uri $env:DAO_TEST_RPC -Method Post -ContentType 'application/json' -Body $rpcBody -TimeoutSec 2
            if ($response.result -eq '0x539') { $ready = $true; break }
        } catch { }
        Start-Sleep -Milliseconds 500
    }
    if (!$ready) { throw 'Не удалось дождаться локальной сети Geth.' }
    Write-Host 'Локальная сеть готова. Запускаю три теста DAO...' -ForegroundColor Cyan
    Write-Host ''
    Push-Location $projectRoot
    try {
        & $nodePath (Join-Path $projectRoot 'scripts/compile.mjs')
        if ($LASTEXITCODE -ne 0) { throw 'Компиляция контракта не удалась.' }
        & $nodePath --test --test-reporter=spec (Join-Path $projectRoot 'test/dao.test.mjs')
        $testExit = $LASTEXITCODE
    } finally { Pop-Location }
    Write-Host ''
    if ($testExit -ne 0) { throw 'Один или несколько тестов не прошли.' }
    Write-Host 'Все три теста пройдены.' -ForegroundColor Green
} catch {
    Write-Host ("Ошибка: " + $_.Exception.Message) -ForegroundColor Red
    exit 1
} finally {
    if ($null -ne $geth -and !$geth.HasExited) { Stop-Process -Id $geth.Id -Force -ErrorAction SilentlyContinue }
    if ($env:DAO_TEST_WAIT -ne '0') {
        Write-Host ''
        Read-Host 'Нажмите Enter, чтобы закрыть окно' | Out-Null
    }
}
