# Run the shipped EXE so WPF processes Loaded events and the first interactive frame.
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
$root = Resolve-Path (Join-Path $PSScriptRoot '..\..')
$version = (Get-Content -Raw (Join-Path $root 'package.json') | ConvertFrom-Json).version
$exe = (Resolve-Path (Join-Path $root "release\Apex-Map-Change-Setup-$version-x64.exe")).Path

function Find-WizardControl([string] $id) {
    $condition = [System.Windows.Automation.PropertyCondition]::new(
        [System.Windows.Automation.AutomationElement]::AutomationIdProperty, $id)
    return $dialog.FindFirst([System.Windows.Automation.TreeScope]::Descendants, $condition)
}

$process = Start-Process -FilePath $exe -WindowStyle Hidden -PassThru
try {
    if (-not $process.WaitForInputIdle(10000)) { throw 'Setup did not initialize.' }
    $deadline = [DateTime]::UtcNow.AddSeconds(10)
    do {
        Start-Sleep -Milliseconds 150
        $process.Refresh()
        if ($process.HasExited) { throw "Setup exited before rendering ($($process.ExitCode))." }
        if ($process.MainWindowHandle -ne 0) {
            $dialog = [System.Windows.Automation.AutomationElement]::FromHandle($process.MainWindowHandle)
            if ((Find-WizardControl 'Next') -and (Find-WizardControl 'Folder')) { break }
        }
    } while ([DateTime]::UtcNow -lt $deadline)
    if (!$dialog -or $dialog.Current.ProcessId -ne $process.Id) { throw 'No setup dialog.' }
    foreach ($name in 'Next', 'Folder', 'Desktop', 'Cancel') {
        $control = Find-WizardControl $name
        if (!$control -or !$control.Current.IsEnabled -or $control.Current.IsOffscreen) {
            throw "Setup did not render $name."
        }
    }
    Write-Output "Ready: $($process.MainWindowTitle)"
    (Find-WizardControl 'Cancel').GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern).Invoke()
    if (!$process.WaitForExit(5000) -or $process.ExitCode -ne 0) { throw 'Cancel failed.' }
    Write-Output 'Setup started and cancelled successfully.'
} finally {
    if (!$process.HasExited) { [void]$process.CloseMainWindow() }
    $process.Dispose()
}
