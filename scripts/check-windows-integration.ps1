<#
.SYNOPSIS
  Checks the Explorer integration of Vapisa PDF Tools for the current user.

.DESCRIPTION
  Run after installing to see that every registry entry and the Send to
  shortcut are in place, and after uninstalling (with -Removed) to see that
  nothing was left behind. Only reads; changes nothing.

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File scripts\check-windows-integration.ps1
  powershell -ExecutionPolicy Bypass -File scripts\check-windows-integration.ps1 -Removed
#>
param(
  # Expect everything to be gone (after uninstall) instead of present.
  [switch]$Removed
)

$classes = 'HKCU:\Software\Classes'
$sfa = "$classes\SystemFileAssociations"
$exeName = 'vapisa-pdf-tools.exe'
$failures = 0

function Report([string]$what, [bool]$exists, [string]$detail = '') {
  $ok = if ($Removed) { -not $exists } else { $exists }
  if (-not $ok) { $script:failures++ }
  $state = if ($exists) { 'present' } else { 'absent ' }
  $mark = if ($ok) { 'OK  ' } else { 'FAIL' }
  Write-Host ("{0}  {1}  {2}  {3}" -f $mark, $state, $what, $detail)
}

# The default value of a registry key, or $null if the key does not exist.
function DefaultValue([string]$key) {
  if (-not (Test-Path -LiteralPath $key)) { return $null }
  return (Get-Item -LiteralPath $key).GetValue('')
}

# --- Right-click menu items ---
$items = @(
  @{ Ext = '.pdf';  Verb = 'VapisaPDFTools.Open';        Label = 'Open in Vapisa PDF Tools'; Flag = '--open' },
  @{ Ext = '.pdf';  Verb = 'VapisaPDFTools.Merge';       Label = 'Merge into PDF';           Flag = '--merge' },
  @{ Ext = '.jpg';  Verb = 'VapisaPDFTools.ImagesToPdf'; Label = 'Images to PDF';            Flag = '--merge' },
  @{ Ext = '.jpeg'; Verb = 'VapisaPDFTools.ImagesToPdf'; Label = 'Images to PDF';            Flag = '--merge' },
  @{ Ext = '.png';  Verb = 'VapisaPDFTools.ImagesToPdf'; Label = 'Images to PDF';            Flag = '--merge' }
)

foreach ($item in $items) {
  $key = "$sfa\$($item.Ext)\shell\$($item.Verb)"
  $label = DefaultValue $key
  $command = DefaultValue "$key\command"
  Report "menu  $($item.Ext)  $($item.Label)" ($null -ne $label) $command

  if (-not $Removed -and $null -ne $label) {
    if ($label -ne $item.Label) {
      $failures++
      Write-Host "FAIL           label is '$label', expected '$($item.Label)'"
    }
    # Expected: "<path>\vapisa-pdf-tools.exe" --flag "%1", pointing at a file that exists.
    if ($command -notmatch '^"(?<exe>[^"]+)" (?<flag>--\w+) "%1"$' -or $Matches.flag -ne $item.Flag) {
      $failures++
      Write-Host "FAIL           unexpected command for $($item.Verb)"
    } elseif (-not (Test-Path -LiteralPath $Matches.exe)) {
      $failures++
      Write-Host "FAIL           the command points at a missing file: $($Matches.exe)"
    }
  }
}

# --- "Open with" for .pdf ---
$progId = 'VapisaPDFTools.pdf'
Report 'open with  ProgID' (Test-Path -LiteralPath "$classes\$progId") (DefaultValue "$classes\$progId\shell\open\command")

$openWith = "$classes\.pdf\OpenWithProgids"
$listed = (Test-Path -LiteralPath $openWith) -and ((Get-Item -LiteralPath $openWith).GetValueNames() -contains $progId)
Report 'open with  listed for .pdf' $listed

Report 'open with  application entry' (Test-Path -LiteralPath "$classes\Applications\$exeName")

# The installer must never make the app the default PDF program.
$default = DefaultValue "$classes\.pdf"
if ($default -eq $progId) {
  $failures++
  Write-Host "FAIL           .pdf default handler was set to $progId"
} else {
  Write-Host "OK             .pdf default handler in HKCU is not ours: '$default'"
}

# --- Send to ---
$sendTo = Join-Path ([Environment]::GetFolderPath('SendTo')) 'Vapisa PDF Tools.lnk'
Report 'send to  shortcut' (Test-Path -LiteralPath $sendTo) $sendTo

Write-Host ''
$expected = if ($Removed) { 'removed' } else { 'installed' }
if ($failures -eq 0) {
  Write-Host "All checks passed (expected state: $expected)."
  exit 0
}
Write-Host "$failures check(s) failed (expected state: $expected)."
exit 1
