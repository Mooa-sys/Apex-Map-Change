#Requires -Version 5.1
# .\scripts\ranked-task.ps1 [-Time 09:00] [-Executable 'C:\...\Apex Map Change.exe']
# .\scripts\ranked-task.ps1 -Remove
# .\scripts\ranked-task.ps1 -Disable
[CmdletBinding(DefaultParameterSetName = 'Install')]
param(
    [Parameter(ParameterSetName = 'Install')]
    [ValidatePattern('^([01][0-9]|2[0-3]):[0-5][0-9]$')]
    [string]$Time = '09:00',

    [Parameter(ParameterSetName = 'Install')]
    [string]$Executable = (Join-Path $PSScriptRoot '..\release\widget\win-unpacked\Apex Map Change.exe'),

    [Parameter(ParameterSetName = 'Remove', Mandatory = $true)]
    [switch]$Remove,

    [Parameter(ParameterSetName = 'Disable', Mandatory = $true)]
    [switch]$Disable
)

$ErrorActionPreference = 'Stop'
$name = 'ApexMapChange-RankedDaily'
$sid = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value
$description = "Apex Map Change 每日静默更新排位地图 ($sid)"
$argument = '--sync-ranked'

# 仅管理本脚本为当前用户创建的任务，避免覆盖或移除同名任务。
try {
    $existing = Get-ScheduledTask -TaskPath '\' -TaskName $name -ErrorAction Stop
} catch {
    if ($_.CategoryInfo.Category -ne 'ObjectNotFound') { throw }
    $existing = $null
}
if ($existing -and ($existing.Description -ne $description -or
        $existing.Actions.Count -ne 1 -or $existing.Actions[0].Arguments -ne $argument)) {
    throw "存在其他同名任务 $name，已停止操作。"
}

if ($Disable) {
    if ($existing -and $existing.State -ne 'Disabled') {
        if ($existing.Actions[0].Execute -ne [IO.Path]::GetFullPath($Executable)) {
            throw "计划任务路径与本项目的旧版程序不符，保留原任务。"
        }
        Disable-ScheduledTask -InputObject $existing -ErrorAction Stop | Out-Null
        Write-Output "已停用旧版计划任务 $name。"
    }
    return
}

if ($Remove) {
    if ($existing) {
        Unregister-ScheduledTask -InputObject $existing -Confirm:$false -ErrorAction Stop
        Write-Output "已移除计划任务 $name。"
    } else {
        Write-Output "未找到计划任务 $name，无需移除。"
    }
    return
}

if ($Executable -notmatch '^(?:[a-z]:[\\/]|\\\\).+\.exe$' -or
        -not (Test-Path -LiteralPath $Executable -PathType Leaf)) {
    throw "找不到程序，请先打包或通过 -Executable 指定 .exe 文件的绝对路径。当前路径为 $Executable"
}
$file = Get-Item -LiteralPath $Executable
$at = [datetime]::ParseExact($Time, 'HH:mm', [Globalization.CultureInfo]::InvariantCulture)
$task = @{
    TaskName = $name
    TaskPath = '\'
    Principal = New-ScheduledTaskPrincipal -UserId $sid -LogonType Interactive -RunLevel Limited
    Trigger = New-ScheduledTaskTrigger -Daily -At $at
    Action = New-ScheduledTaskAction -Execute $file.FullName -Argument $argument -WorkingDirectory $file.DirectoryName
    Settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries `
        -DontStopIfGoingOnBatteries -WakeToRun:$false -MultipleInstances IgnoreNew `
        -ExecutionTimeLimit (New-TimeSpan -Minutes 5)
}
if ($existing) {
    Set-ScheduledTask @task -ErrorAction Stop | Out-Null
} else {
    Register-ScheduledTask @task -Description $description -ErrorAction Stop | Out-Null
}
Write-Output "已设置计划任务 $name，当前用户登录时每天本地时间 $Time 静默更新排位地图。"
