# Exercise a private, hidden Electron window. No MSI, registry writes or installed app.
$ErrorActionPreference = 'Stop'
$tempRoot = (Resolve-Path -LiteralPath ([IO.Path]::GetTempPath())).Path.TrimEnd('\')
$id = [Guid]::NewGuid().ToString('N')
$work = Join-Path $tempRoot "ApexUpdateTest-$id"
$fixture = Join-Path $work 'fixture'
$name = "TestWidget-$id.exe"
$exe = Join-Path $fixture $name
$probe = Join-Path $work 'Probe.exe'
$process = $null
[IO.Directory]::CreateDirectory($work) | Out-Null
try {
    Copy-Item -LiteralPath (Join-Path $PSScriptRoot '..\..\node_modules\electron\dist') -Destination $fixture -Recurse
    Rename-Item -LiteralPath (Join-Path $fixture 'electron.exe') -NewName $name
    $script = Join-Path $work 'fixture.cjs'
    @'
const { app, BrowserWindow } = require('electron');
const { existsSync, writeFileSync } = require('node:fs');
const { join } = require('node:path');
let window;
setTimeout(() => app.exit(2), 20000);
app.whenReady().then(async () => {
  window = new BrowserWindow({ show: false, frame: false, transparent: true, skipTaskbar: true });
  await window.loadURL('data:text/html,<title>Hidden test window</title>');
  window.on('close', e => {
    if (!existsSync(join(__dirname, 'allow'))) {
      e.preventDefault();
      writeFileSync(join(__dirname, 'vetoed'), '');
    }
  });
  writeFileSync(join(__dirname, 'ready'), '');
});
app.on('window-all-closed', () => app.quit());
'@ | Set-Content -LiteralPath $script -Encoding utf8

    $source = Join-Path $work 'Probe.cs'
    @'
using System;
using System.IO;
class Probe {
    static int Main(string[] args) {
        try {
            Install.CloseForUpdate(args[0], Int32.Parse(args[1])).GetAwaiter().GetResult();
            return 0;
        } catch (IOException e) {
            Console.WriteLine(e.Message);
            return 1;
        }
    }
}
'@ | Set-Content -LiteralPath $source -Encoding utf8
    $csc = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
    & $csc /nologo /platform:x64 /codepage:65001 "/out:$probe" (Join-Path $PSScriptRoot 'Install.cs') $source
    if ($LASTEXITCODE -ne 0) { throw 'Could not compile the update check.' }
    $process = Start-Process -FilePath $exe -WindowStyle Hidden -PassThru -WorkingDirectory $work `
        -ArgumentList ('"' + $script + '" "--user-data-dir=' + $work + '\profile" --disable-gpu')
    $deadline = [DateTime]::UtcNow.AddSeconds(10)
    while (!(Test-Path -LiteralPath (Join-Path $work 'ready'))) {
        if ($process.HasExited -or [DateTime]::UtcNow -gt $deadline) { throw 'Test widget failed to start.' }
        Start-Sleep -Milliseconds 100
    }
    & $probe (Join-Path $work $name) 500
    if ($LASTEXITCODE -ne 0 -or (Test-Path -LiteralPath (Join-Path $work 'vetoed'))) {
        throw 'A same-name process in a different folder was targeted.'
    }
    & $probe $exe 1000
    if ($LASTEXITCODE -ne 1 -or $process.HasExited -or !(Test-Path -LiteralPath (Join-Path $work 'vetoed'))) {
        throw 'The installer should stop if the running widget refuses to close.'
    }
    [IO.File]::WriteAllText((Join-Path $work 'allow'), '')
    & $probe $exe 8000
    if ($LASTEXITCODE -ne 0 -or !$process.WaitForExit(1000) -or $process.ExitCode -ne 0) {
        throw 'The hidden Electron window did not exit normally.'
    }
    if (Get-Process -Name ([IO.Path]::GetFileNameWithoutExtension($name)) -ErrorAction SilentlyContinue) {
        throw 'An Electron helper was still running after the update check.'
    }
    Write-Output 'Passed: path isolation, graceful timeout, hidden window close, helper exit.'
} finally {
    if ($process) {
        [void]$process.WaitForExit(22000)
        $process.Dispose()
    }
    $actual = (Resolve-Path -LiteralPath $work).Path
    if ($actual -eq $work -and (Split-Path -Parent $actual) -eq $tempRoot -and (Split-Path -Leaf $actual) -eq "ApexUpdateTest-$id") {
        Remove-Item -LiteralPath $actual -Recurse -Force
    }
}
