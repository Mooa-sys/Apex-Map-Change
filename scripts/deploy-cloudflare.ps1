#Requires -Version 5.1
[CmdletBinding()]
param([switch]$CheckOnly)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$worker = 'apex-tracker-proxy'
$origin = "https://$worker.mmfan404.workers.dev"
$client = Join-Path $root 'release\cloudflare\win-unpacked\Apex Map Change.exe'
$env:WRANGLER_SEND_METRICS = 'false'
$env:WRANGLER_HIDE_BANNER = 'true'
$env:CI = 'true'

Push-Location (Join-Path $root 'workers\tracker-proxy')
try {
    $cli = '.\node_modules\.bin\wrangler.cmd'
    if (-not (Test-Path -LiteralPath $cli)) {
        & npm.cmd ci
        if ($LASTEXITCODE) { throw '安装 Worker 依赖失败。' }
    }
    & npm.cmd run check
    if ($LASTEXITCODE) { throw 'Worker 构建检查失败。' }
    if ($CheckOnly) { return }

    & $cli whoami --json | Out-Null
    if ($LASTEXITCODE) {
        Write-Host '请在浏览器中登录 mmfan404.workers.dev 所属的 Cloudflare 账号并授权。'
        & $cli login --device --scopes account:read user:read workers_kv:write workers_scripts:write
        if ($LASTEXITCODE) { throw '授权未完成，未发布。' }
    }
    $history = & $cli deployments list --name $worker --json
    if ($LASTEXITCODE -or -not ($history -join [Environment]::NewLine | ConvertFrom-Json)) {
        throw "无法确认此账号已有 $worker 的部署记录，未发布。"
    }
    & $cli deploy --name $worker
    if ($LASTEXITCODE) { throw 'Cloudflare 发布未完成，原本机任务保持不变。' }
} finally {
    Pop-Location
}

# Wait for rollout and the initial KV snapshot before retiring the old local task.
$deadline = [DateTime]::UtcNow.AddSeconds(75)
while ($true) {
    try {
        $health = Invoke-RestMethod -Uri "$origin/health" -TimeoutSec 10 -MaximumRedirection 0
        if ($health.ok -ne $true -or $health.service -ne $worker) { throw '服务健康检查失败。' }
        $result = Invoke-RestMethod -Uri "$origin/api/ranked" -TimeoutSec 18 -MaximumRedirection 0
        $now = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
        $current = $result.data.current
        if ($result.isStale -ne $false -or $null -ne $result.error -or -not $result.data.fetchedAt -or
            -not $current.map -or $current.startMs -gt $now -or $current.endMs -le $now -or
            $result.data.upcoming[0].startMs -ne $current.endMs) {
            throw '未取得有效的当前地图和下一场日程。'
        }
        break
    } catch {
        if ([DateTime]::UtcNow -ge $deadline) {
            throw "已发布，但接口验证失败。保留本机任务。$($_.Exception.Message)"
        }
        Start-Sleep -Seconds 5
    }
}
Write-Host "接口已验证 $origin/api/ranked  当前地图 $($current.mapZh)"
if (Test-Path -LiteralPath $client -PathType Leaf) {
    $env:APEX_RANKED_API_URL = "$origin/api/ranked"
    $process = Start-Process -FilePath $client -ArgumentList '--sync-ranked' -WindowStyle Hidden -PassThru -Wait
    if ($process.ExitCode -ne 0) { throw '桌面端同步失败，保留本机任务。' }
    & (Join-Path $PSScriptRoot 'ranked-task.ps1') -Disable
    Write-Host "同步成功，请使用新版小组件 $client"
} else {
    Write-Host '当前目录没有已打包的 Cloudflare 客户端，未更改本机任务。'
}
