<#
Zyqentra auto-deploy for a Windows PC running Docker Desktop.

Every few minutes a scheduled task runs this script. One pass:
  1. asks GitHub for the newest commit on the branch,
  2. stops if the running containers were already built from it,
  3. waits until the CI check for that commit has passed (a failed check is never deployed),
  4. downloads that exact commit into a private build copy, adds deploy\.env and
     deploy\publishing.env from your Zyqentra folder, and runs `docker compose up -d --build`.
If the build fails, the previous version keeps running.

Use auto-deploy.cmd in the repo root rather than calling this directly:
  install    turn auto-deploy on (copies this script out of the repo and registers the task)
  uninstall  turn it off
  status     show what is running and the end of the log
  now        update now (also after editing deploy\.env)
  run        one background pass (what the scheduled task calls)

It needs no GitHub sign-in and no token, because the repository is public. Keep this file
ASCII-only: Windows PowerShell 5.1 reads scripts without a byte order mark as ANSI.
#>
param(
  [Parameter(Position = 0)]
  [ValidateSet('run', 'now', 'install', 'uninstall', 'status')]
  [string]$Action = 'run'
)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
try {
  [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
} catch { }

$OnWindows = ($env:OS -eq 'Windows_NT')
$Interactive = ($Action -ne 'run')
$MaxTries = 3
$EveryMinutes = 5
$script:ExitCode = 0

# ---------- small helpers ----------

function Get-Prop($Object, [string]$Name, $Default) {
  if ($null -eq $Object) { return $Default }
  $property = $Object.PSObject.Properties[$Name]
  if ($null -eq $property -or $null -eq $property.Value) { return $Default }
  if ($property.Value -is [string] -and $property.Value -eq '') { return $Default }
  return $property.Value
}

function Read-Json([string]$Path) {
  if (-not (Test-Path -LiteralPath $Path)) { return $null }
  try { return (Get-Content -LiteralPath $Path -Raw -Encoding UTF8 | ConvertFrom-Json) } catch { return $null }
}

function Write-Json([string]$Path, $Value) {
  $json = $Value | ConvertTo-Json -Depth 5
  [System.IO.File]::WriteAllText($Path, $json, (New-Object System.Text.UTF8Encoding($false)))
}

# ---------- where things live ----------

# The installed copy sits in its own folder next to config.json and uses that folder.
$StateDir = [Environment]::GetEnvironmentVariable('ZYQENTRA_DEPLOY_STATE_DIR')
if ([string]::IsNullOrEmpty($StateDir)) {
  if (Test-Path -LiteralPath (Join-Path $PSScriptRoot 'config.json')) {
    $StateDir = $PSScriptRoot
  } elseif ($OnWindows) {
    $StateDir = Join-Path (Join-Path $env:LOCALAPPDATA 'Zyqentra') 'auto-deploy'
  } else {
    $StateDir = Join-Path (Join-Path $HOME '.zyqentra') 'auto-deploy'
  }
}
$ConfigFile = Join-Path $StateDir 'config.json'
$StateFile = Join-Path $StateDir 'state.json'
$LogFile = Join-Path $StateDir 'auto-deploy.log'
$LockFile = Join-Path $StateDir 'auto-deploy.lock'
$HeartbeatFile = Join-Path $StateDir 'heartbeat.txt'
$SourceDir = Join-Path $StateDir 'src'
$NextDir = Join-Path $StateDir 'next'
$ArchiveFile = Join-Path $StateDir 'source.tar.gz'

$Config = Read-Json $ConfigFile

# A setting comes from the environment (used by the tests), then config.json, then the default.
function Get-Setting([string]$EnvName, [string]$ConfigName, [string]$Default) {
  $value = [Environment]::GetEnvironmentVariable($EnvName)
  if (-not [string]::IsNullOrEmpty($value)) { return $value }
  return [string](Get-Prop $Config $ConfigName $Default)
}

$Repo = Get-Setting 'ZYQENTRA_DEPLOY_REPO' 'repo' 'dihaxn/zyqentra'
$Branch = Get-Setting 'ZYQENTRA_DEPLOY_BRANCH' 'branch' 'main'
$Check = Get-Setting 'ZYQENTRA_DEPLOY_CHECK' 'check' 'verify'
$ApiBase = Get-Setting 'ZYQENTRA_DEPLOY_API' 'apiBase' 'https://api.github.com'
$DownloadBase = Get-Setting 'ZYQENTRA_DEPLOY_DOWNLOAD' 'downloadBase' 'https://codeload.github.com'
$HealthUrl = Get-Setting 'ZYQENTRA_DEPLOY_HEALTH_URL' 'healthUrl' 'http://127.0.0.1:3200/login'
$HealthSeconds = [int](Get-Setting 'ZYQENTRA_DEPLOY_HEALTH_SECONDS' 'healthSeconds' '300')
$Docker = Get-Setting 'ZYQENTRA_DEPLOY_DOCKER' 'docker' 'docker'
$TaskName = Get-Setting 'ZYQENTRA_DEPLOY_TASK_NAME' 'taskName' 'Zyqentra auto-deploy'
$HomeDir = [string](Get-Prop $Config 'homeDir' '')

# ---------- log and state ----------

function Write-Log([string]$Message) {
  $line = '{0}  {1}' -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $Message
  try { Add-Content -LiteralPath $LogFile -Value $line -Encoding UTF8 } catch { }
  if ($Interactive) { Write-Host $Message }
}

function Read-State {
  $raw = Read-Json $StateFile
  return @{
    deployedSha   = [string](Get-Prop $raw 'deployedSha' '')
    deployedAt    = [string](Get-Prop $raw 'deployedAt' '')
    deployedTitle = [string](Get-Prop $raw 'deployedTitle' '')
    failedSha     = [string](Get-Prop $raw 'failedSha' '')
    failCount     = [int](Get-Prop $raw 'failCount' 0)
    note          = [string](Get-Prop $raw 'note' '')
  }
}

function Save-State($State) {
  Write-Json $StateFile $State
}

# Idle messages repeat every pass, so they reach the log only when they change.
function Set-Note($State, [string]$Note, [string]$ToastTitle) {
  if ($State.note -ne $Note) {
    $State.note = $Note
    Save-State $State
    Write-Log $Note
    if ($ToastTitle) { Show-Toast $ToastTitle $Note }
  } elseif ($Interactive) {
    Write-Host $Note
  }
}

function Show-Toast([string]$Title, [string]$Text) {
  if (-not $OnWindows) { return }
  if (-not [string]::IsNullOrEmpty([Environment]::GetEnvironmentVariable('ZYQENTRA_DEPLOY_NO_TOAST'))) { return }
  try {
    [void][Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime]
    [void][Windows.Data.Xml.Dom.XmlDocument, Windows.Data.Xml.Dom.XmlDocument, ContentType = WindowsRuntime]
    $safeTitle = [System.Security.SecurityElement]::Escape($Title)
    $safeText = [System.Security.SecurityElement]::Escape($Text)
    $xml = New-Object Windows.Data.Xml.Dom.XmlDocument
    $xml.LoadXml("<toast><visual><binding template='ToastGeneric'><text>$safeTitle</text><text>$safeText</text></binding></visual></toast>")
    $toast = New-Object Windows.UI.Notifications.ToastNotification $xml
    $appId = '{1AC14E77-02E7-4E5D-B744-2EB1AE5198B7}\WindowsPowerShell\v1.0\powershell.exe'
    [Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier($appId).Show($toast)
  } catch { }
}

# ---------- running other programs ----------

# Runs a program and returns @{ code; lines }. Docker writes its progress to stderr, which
# Windows PowerShell turns into errors unless the error preference is relaxed around the call.
# With -Capture the standard output comes back in `lines`; otherwise everything goes to the log.
function Invoke-Tool {
  param([string]$Exe, [string[]]$Arguments, [switch]$Capture)
  $lines = New-Object 'System.Collections.Generic.List[string]'
  $code = 1
  $previous = $ErrorActionPreference
  $ErrorActionPreference = 'Continue'
  try {
    & $Exe @Arguments 2>&1 | ForEach-Object {
      $isError = $_ -is [System.Management.Automation.ErrorRecord]
      $text = "$_"
      if ($Capture) {
        if (-not $isError) { $lines.Add($text) }
      } else {
        try { Add-Content -LiteralPath $LogFile -Value ('    ' + $text) -Encoding UTF8 } catch { }
        if ($Interactive) { Write-Host ('    ' + $text) }
      }
    }
    $code = $LASTEXITCODE
    if ($null -eq $code) { $code = 1 }
  } catch {
    $code = 1
    if (-not $Capture) { Write-Log ("Could not run {0}: {1}" -f $Exe, $_.Exception.Message) }
  } finally {
    $ErrorActionPreference = $previous
  }
  return @{ code = [int]$code; lines = $lines }
}

function Get-Api([string]$Path) {
  return Invoke-RestMethod -Uri ($ApiBase + $Path) -UserAgent 'zyqentra-auto-deploy' -TimeoutSec 30 -UseBasicParsing
}

# ---------- the steps of one pass ----------

function Test-DockerRunning {
  $result = Invoke-Tool -Exe $Docker -Arguments @('info') -Capture
  return ($result.code -eq 0)
}

# True when both containers are up and were built from this commit (docker-compose.yml puts the
# commit in the zyqentra.commit label; a hand build with zyqentra-docker.cmd is labelled "local").
function Test-Deployed([string]$Sha) {
  foreach ($service in @('gateway', 'console')) {
    $result = Invoke-Tool -Exe $Docker -Capture -Arguments @(
      'ps', '-q', '--filter', "label=zyqentra.commit=$Sha", '--filter', "label=com.docker.compose.service=$service")
    if ($result.code -ne 0) { return $false }
    $ids = @($result.lines | Where-Object { $_ -and $_.Trim() })
    if ($ids.Count -eq 0) { return $false }
  }
  return $true
}

# 'passed', 'failed', 'pending' or 'missing' for the CI check on this commit.
function Get-CiState([string]$Sha) {
  $response = Get-Api "/repos/$Repo/commits/$Sha/check-runs?check_name=$Check&per_page=100"
  $runs = @($response.check_runs | Where-Object { $_ })
  if ($runs.Count -eq 0) { return 'missing' }
  foreach ($run in $runs) { if ($run.status -ne 'completed') { return 'pending' } }
  foreach ($run in $runs) { if ($run.conclusion -ne 'success') { return 'failed' } }
  return 'passed'
}

function Get-Title([string]$Sha) {
  try {
    $commit = Get-Api "/repos/$Repo/git/commits/$Sha"
    $first = ([string]$commit.message -split "`n")[0].Trim()
    if ($first.Length -gt 80) { $first = $first.Substring(0, 77) + '...' }
    return $first
  } catch {
    return ''
  }
}

# Downloads the commit into a fresh build copy and adds the secrets files from the Zyqentra folder.
function Get-Source([string]$Sha) {
  $homeDeploy = Join-Path $HomeDir 'deploy'
  $envFile = Join-Path $homeDeploy '.env'
  if (-not (Test-Path -LiteralPath $envFile)) { throw "deploy\.env was not found in $HomeDir" }

  if (Test-Path -LiteralPath $NextDir) { Remove-Item -LiteralPath $NextDir -Recurse -Force }
  New-Item -ItemType Directory -Force -Path $NextDir | Out-Null
  Invoke-WebRequest -Uri "$DownloadBase/$Repo/tar.gz/$Sha" -OutFile $ArchiveFile -UserAgent 'zyqentra-auto-deploy' -TimeoutSec 600 -UseBasicParsing

  # Windows ships its own tar; Git's tar, often first on PATH, misreads C:\ paths.
  $tar = 'tar'
  if ($OnWindows) { $tar = Join-Path (Join-Path $env:SystemRoot 'System32') 'tar.exe' }
  $unpack = Invoke-Tool -Exe $tar -Arguments @('-xzf', $ArchiveFile, '-C', $NextDir, '--strip-components=1')
  if ($unpack.code -ne 0) { throw 'the downloaded code could not be unpacked' }

  $nextDeploy = Join-Path $NextDir 'deploy'
  if (-not (Test-Path -LiteralPath (Join-Path $nextDeploy 'docker-compose.yml'))) { throw 'the download has no deploy\docker-compose.yml' }
  Copy-Item -LiteralPath $envFile -Destination (Join-Path $nextDeploy '.env') -Force
  $publishing = Join-Path $homeDeploy 'publishing.env'
  if (Test-Path -LiteralPath $publishing) {
    Copy-Item -LiteralPath $publishing -Destination (Join-Path $nextDeploy 'publishing.env') -Force
  }

  if (Test-Path -LiteralPath $SourceDir) { Remove-Item -LiteralPath $SourceDir -Recurse -Force }
  Move-Item -LiteralPath $NextDir -Destination $SourceDir
  Remove-Item -LiteralPath $ArchiveFile -Force -ErrorAction SilentlyContinue
}

function Wait-Healthy {
  $deadline = (Get-Date).AddSeconds($HealthSeconds)
  while ($true) {
    try {
      Invoke-WebRequest -Uri $HealthUrl -UseBasicParsing -TimeoutSec 5 | Out-Null
      return $true
    } catch { }
    if ((Get-Date) -ge $deadline) { return $false }
    Start-Sleep -Seconds 5
  }
}

function Add-Failure($State, [string]$Sha, [string]$Message) {
  if ($State.failedSha -eq $Sha) {
    $State.failCount = [int]$State.failCount + 1
  } else {
    $State.failedSha = $Sha
    $State.failCount = 1
  }
  $State.note = ''
  Save-State $State
  Write-Log ('{0} (try {1} of {2})' -f $Message, $State.failCount, $MaxTries)
  Show-Toast 'Zyqentra update failed' $Message
  $script:ExitCode = 1
}

function Invoke-Pass([bool]$Force) {
  $state = Read-State

  if (-not (Test-DockerRunning)) {
    Set-Note $state 'Docker is not running, so nothing can be updated. Start Docker Desktop and the next check picks it up.'
    return
  }

  $sha = ''
  try {
    $ref = Get-Api "/repos/$Repo/git/ref/heads/$Branch"
    $sha = [string]$ref.object.sha
  } catch {
    Set-Note $state ('Could not reach GitHub ({0}). Trying again at the next check.' -f $_.Exception.Message)
    return
  }
  if ($sha -notmatch '^[0-9a-f]{40}$') {
    Set-Note $state 'GitHub gave an answer this script does not understand. Trying again at the next check.'
    return
  }
  $short = $sha.Substring(0, 7)

  if (-not $Force) {
    if (Test-Deployed $sha) {
      if ($state.deployedSha -ne $sha) {
        $state.deployedSha = $sha
        Save-State $state
      }
      Set-Note $state "Up to date: Zyqentra is running version $short."
      return
    }
    if ($state.failedSha -eq $sha -and $state.failCount -ge $MaxTries) {
      Set-Note $state "Version $short failed to start $MaxTries times, so it is left alone and the previous version keeps running. Push a fix, or choose 'Update now' in auto-deploy.cmd to try again."
      return
    }
  }

  $ci = ''
  try {
    $ci = Get-CiState $sha
  } catch {
    Set-Note $state ('Could not read the check results from GitHub ({0}). Trying again at the next check.' -f $_.Exception.Message)
    return
  }
  if ($ci -eq 'missing') {
    Set-Note $state "Version $short is on GitHub, but its '$Check' check has not started yet. Waiting."
    return
  }
  if ($ci -eq 'pending') {
    Set-Note $state "Version $short is on GitHub and its '$Check' check is still running. Waiting."
    return
  }
  if ($ci -ne 'passed') {
    Set-Note $state "Version $short did not pass the '$Check' check on GitHub, so it is not deployed. Zyqentra keeps running the previous version." 'Zyqentra update skipped'
    return
  }

  $title = Get-Title $sha
  $label = $short
  if ($title) { $label = "$short ($title)" }
  $state.note = ''
  Write-Log "Updating to version $label. The checks passed. This takes a few minutes."

  try {
    Get-Source $sha
  } catch {
    Add-Failure $state $sha ('Could not get version {0} ready: {1}. The previous version keeps running.' -f $short, $_.Exception.Message)
    return
  }

  $env:ZYQENTRA_COMMIT = $sha
  $compose = Join-Path (Join-Path $SourceDir 'deploy') 'docker-compose.yml'
  $up = Invoke-Tool -Exe $Docker -Arguments @('compose', '--progress', 'plain', '-f', $compose, 'up', '-d', '--build')
  if ($up.code -ne 0) {
    Add-Failure $state $sha "Docker could not build or start version $short. The previous version keeps running. Details are in the log."
    return
  }

  $state.deployedSha = $sha
  $state.deployedAt = (Get-Date -Format 'yyyy-MM-dd HH:mm')
  $state.deployedTitle = $title
  $state.failedSha = ''
  $state.failCount = 0
  Save-State $state

  $healthy = Wait-Healthy
  # Old layers of our own images only (they carry the zyqentra.build label).
  [void](Invoke-Tool -Exe $Docker -Capture -Arguments @('image', 'prune', '-f', '--filter', 'label=zyqentra.build=true'))

  if ($healthy) {
    Write-Log "Done. Zyqentra is now running version $label."
    Show-Toast 'Zyqentra updated' "Now running version $label."
  } else {
    Write-Log "Version $label was started, but the console is not answering yet at $HealthUrl. Give it a minute; if it stays down, run docker-logs.cmd."
    Show-Toast 'Zyqentra updated' "Version $short was started, but the console is not answering yet."
  }
}

# ---------- turning it on and off ----------

function Test-TaskExists {
  try {
    Get-ScheduledTask -TaskName $TaskName -ErrorAction Stop | Out-Null
    return $true
  } catch {
    return $false
  }
}

function Register-Task([string]$InstalledScript, [bool]$Headless) {
  $powershellArgs = '-NoProfile -NonInteractive -ExecutionPolicy Bypass -File "{0}" run' -f $InstalledScript
  if ($Headless) {
    # conhost --headless runs it with no window at all (a plain hidden PowerShell still flashes one).
    $taskAction = New-ScheduledTaskAction -Execute 'conhost.exe' -Argument ('--headless powershell.exe ' + $powershellArgs)
  } else {
    $taskAction = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument ('-WindowStyle Hidden ' + $powershellArgs)
  }
  $user = [System.Security.Principal.WindowsIdentity]::GetCurrent().Name
  $repeat = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes($EveryMinutes) -RepetitionInterval (New-TimeSpan -Minutes $EveryMinutes)
  $settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Hours 2)
  $principal = New-ScheduledTaskPrincipal -UserId $user -LogonType Interactive -RunLevel Limited
  $description = 'Keeps Zyqentra on this PC up to date with GitHub. Turn it off with auto-deploy.cmd.'
  try {
    # A sign-in trigger restarts the checks right after a reboot, but Windows only lets administrators add one.
    $logon = New-ScheduledTaskTrigger -AtLogOn -User $user
    Register-ScheduledTask -TaskName $TaskName -Action $taskAction -Trigger @($repeat, $logon) -Settings $settings -Principal $principal -Description $description -Force | Out-Null
  } catch {
    Register-ScheduledTask -TaskName $TaskName -Action $taskAction -Trigger $repeat -Settings $settings -Principal $principal -Description $description -Force | Out-Null
  }
}

# Starts the task once and waits for the background pass to leave its heartbeat.
function Test-TaskRuns {
  Remove-Item -LiteralPath $HeartbeatFile -Force -ErrorAction SilentlyContinue
  try { Start-ScheduledTask -TaskName $TaskName } catch { return $false }
  for ($i = 0; $i -lt 30; $i++) {
    Start-Sleep -Seconds 1
    if (Test-Path -LiteralPath $HeartbeatFile) { return $true }
  }
  return $false
}

function Install-AutoDeploy {
  if (-not $OnWindows) {
    Write-Host 'Turning auto-deploy on needs Windows. On a Linux server, see docs/DEPLOYMENT.md.'
    $script:ExitCode = 1
    return
  }
  $repoRoot = Split-Path -Parent $PSScriptRoot
  if (-not (Test-Path -LiteralPath (Join-Path (Join-Path $repoRoot 'deploy') '.env'))) {
    Write-Host 'deploy\.env is missing. Set Zyqentra up first: copy .env.example to deploy\.env, fill it in, and run zyqentra-docker.cmd once.'
    $script:ExitCode = 1
    return
  }

  New-Item -ItemType Directory -Force -Path $StateDir | Out-Null
  $installed = Join-Path $StateDir 'auto-deploy.ps1'
  if ($PSCommandPath -ne $installed) { Copy-Item -LiteralPath $PSCommandPath -Destination $installed -Force }
  $script:HomeDir = $repoRoot
  Write-Json $ConfigFile @{
    homeDir = $repoRoot; repo = $Repo; branch = $Branch; check = $Check
    apiBase = $ApiBase; downloadBase = $DownloadBase; healthUrl = $HealthUrl
    healthSeconds = $HealthSeconds; docker = $Docker; taskName = $TaskName
  }

  Register-Task $installed $true
  Write-Host "Auto-deploy is ON. This PC now checks github.com/$Repo ($Branch) every $EveryMinutes minutes."
  Write-Host ''
  Write-Host 'First check, right now:'
  $lock = Enter-Lock
  if ($null -eq $lock) {
    Write-Host 'An update is already running in the background.'
  } else {
    try { Invoke-Pass $false } finally { $lock.Dispose() }
  }

  Write-Host ''
  Write-Host 'Making sure the background check starts by itself...'
  if (Test-TaskRuns) {
    Write-Log 'Auto-deploy turned on. The background check runs with no window.'
  } else {
    Register-Task $installed $false
    if (Test-TaskRuns) {
      Write-Log 'Auto-deploy turned on. The background check runs (a window may flash briefly every few minutes).'
    } else {
      Write-Log 'Auto-deploy is registered, but the background check did not answer within 30 seconds. Run auto-deploy.cmd and choose 3 in ten minutes to see whether it has run.'
    }
  }
  Write-Host ''
  Write-Host "Log: $LogFile"
}

function Uninstall-AutoDeploy {
  if ($OnWindows -and (Test-TaskExists)) {
    Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false
    Write-Log 'Auto-deploy turned off.'
  } else {
    Write-Host 'Auto-deploy was not on.'
  }
  # The build copy holds a copy of deploy\.env, so it goes too.
  foreach ($path in @($SourceDir, $NextDir, $ArchiveFile)) {
    if (Test-Path -LiteralPath $path) { Remove-Item -LiteralPath $path -Recurse -Force -ErrorAction SilentlyContinue }
  }
  Write-Host 'Zyqentra itself keeps running as it is. Start or rebuild it by hand with zyqentra-docker.cmd.'
}

function Show-Status {
  $on = ($OnWindows -and (Test-TaskExists))
  if ($on) {
    Write-Host "Auto-deploy: ON (checks github.com/$Repo, branch $Branch, every $EveryMinutes minutes)"
    try {
      $info = Get-ScheduledTaskInfo -TaskName $TaskName
      Write-Host ('Last background check: {0}' -f $info.LastRunTime)
    } catch { }
  } else {
    Write-Host 'Auto-deploy: OFF'
  }
  $state = Read-State
  if ($state.deployedSha) {
    $label = $state.deployedSha.Substring(0, 7)
    if ($state.deployedTitle) { $label = "$label ($($state.deployedTitle))" }
    Write-Host "Last update: version $label at $($state.deployedAt)"
  } else {
    Write-Host 'Last update: none yet'
  }
  if ($state.note) { Write-Host "Now: $($state.note)" }
  if (Test-Path -LiteralPath $LogFile) {
    Write-Host ''
    Write-Host "Last lines of $LogFile"
    Get-Content -LiteralPath $LogFile -Tail 15 | ForEach-Object { Write-Host "  $_" }
  }
}

function Enter-Lock {
  try {
    return [System.IO.File]::Open($LockFile, [System.IO.FileMode]::OpenOrCreate, [System.IO.FileAccess]::ReadWrite, [System.IO.FileShare]::None)
  } catch {
    return $null
  }
}

# ---------- main ----------

try {
  if ($Action -eq 'install') {
    Install-AutoDeploy
  } elseif ($Action -eq 'uninstall') {
    Uninstall-AutoDeploy
  } elseif ($Action -eq 'status') {
    Show-Status
  } elseif ($null -eq $Config -or -not $HomeDir) {
    Write-Host 'Auto-deploy is not turned on yet. Run auto-deploy.cmd and choose 1.'
    $script:ExitCode = 1
  } else {
    if ($Action -eq 'run') {
      [System.IO.File]::WriteAllText($HeartbeatFile, (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'))
    }
    if ((Test-Path -LiteralPath $LogFile) -and ((Get-Item -LiteralPath $LogFile).Length -gt 1MB)) {
      Move-Item -LiteralPath $LogFile -Destination (Join-Path $StateDir 'auto-deploy.old.log') -Force
    }
    $lock = Enter-Lock
    if ($null -eq $lock) {
      if ($Interactive) { Write-Host 'An update is already running. Try again in a few minutes.' }
    } else {
      try { Invoke-Pass ($Action -eq 'now') } finally { $lock.Dispose() }
    }
  }
} catch {
  Write-Log ('Unexpected problem: {0}' -f $_.Exception.Message)
  $script:ExitCode = 1
}
exit $script:ExitCode
