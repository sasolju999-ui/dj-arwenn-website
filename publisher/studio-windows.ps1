param(
    [ValidateSet('Pair','Install','Run','Mode','Benchmark')][string]$Action = 'Install',
    [ValidateSet('Pause','Gaming','Balanced','Turbo')][string]$Mode = 'Balanced',
    [string]$InputVideo,
    [switch]$EnableNvenc,
    [switch]$UsePairingCode
)
$ErrorActionPreference = 'Stop'
$Root = Join-Path $env:LOCALAPPDATA 'DJ Arwenn Studio'
$Settings = Join-Path $Root 'settings.json'
$PairKey = Join-Path $Root 'pairing.key'
$ModeFile = Join-Path $Root 'mode.txt'
$Task = 'DJ Arwenn Studio'
$PowerShellExe = Join-Path $PSHOME 'powershell.exe'
$Runner = Join-Path $PSScriptRoot 'studio-runner.mjs'
New-Item -ItemType Directory -Force -Path $Root | Out-Null

function Read-ProtectedValue([string]$Prompt, [int]$MinimumLength) {
    $Value = Read-Host $Prompt -AsSecureString
    if ($Value.Length -lt $MinimumLength) { throw 'Prekratek ali prazen ključ.' }
    $Value | ConvertFrom-SecureString
}

switch ($Action) {
    'Pair' {
        $Rsa = [Security.Cryptography.RSACng]::new(3072)
        try {
            $Protected = ConvertTo-SecureString ($Rsa.ToXmlString($true)) -AsPlainText -Force | ConvertFrom-SecureString
            Set-Content -LiteralPath $PairKey -Value $Protected -Encoding Ascii
            $Public = $Rsa.ExportParameters($false)
            Write-Output ('ARWENN-PAIR1:' + [Convert]::ToBase64String($Public.Modulus) + ':' + [Convert]::ToBase64String($Public.Exponent))
        } finally { $Rsa.Dispose() }
    }
    'Install' {
        foreach ($Command in 'node','ffmpeg','ffprobe') { Get-Command $Command -ErrorAction Stop | Out-Null }
        $NodeMajor = [int]((node --version).Trim().TrimStart("v").Split(".")[0])
        if ($NodeMajor -lt 20) { throw 'Potreben je Node.js 20 ali novejši.' }
        if ($UsePairingCode) {
            $Rsa = [Security.Cryptography.RSACng]::new()
            try {
                $Protected = ConvertTo-SecureString (Get-Content -LiteralPath $PairKey -Raw).Trim()
                $Xml = ([PSCredential]::new('pair', $Protected)).GetNetworkCredential().Password
                $Rsa.FromXmlString($Xml)
                $Envelope = [Convert]::FromBase64String((Read-Host 'Prilepi šifrirani paket za povezavo').Trim())
                $Data = [Text.Encoding]::UTF8.GetString($Rsa.Decrypt($Envelope, [Security.Cryptography.RSAEncryptionPadding]::OaepSHA256)) | ConvertFrom-Json
                if ($Data.site.Length -lt 25 -or $Data.runner.Length -lt 40) { throw 'Neveljaven paket za povezavo.' }
                $Site = ConvertTo-SecureString $Data.site -AsPlainText -Force | ConvertFrom-SecureString
                $RunnerKey = ConvertTo-SecureString $Data.runner -AsPlainText -Force | ConvertFrom-SecureString
            } finally { $Rsa.Dispose() }
        } else {
            $Site = Read-ProtectedValue 'Zasebni žeton Sites' 25
            $RunnerKey = Read-ProtectedValue 'Namenski ključ izvajalca' 40
        }
        $Configuration = @{Site = $Site; Runner = $RunnerKey; Nvenc = [bool]$EnableNvenc}
        $Configuration | ConvertTo-Json | Set-Content -LiteralPath $Settings -Encoding UTF8
        Set-Content -LiteralPath $ModeFile -Value $Mode -Encoding Ascii
        $Arguments = '-NoProfile -NonInteractive -WindowStyle Hidden -File "' + $PSCommandPath + '" -Action Run'
        $TaskAction = New-ScheduledTaskAction -Execute $PowerShellExe -Argument $Arguments
        $User = [Security.Principal.WindowsIdentity]::GetCurrent().Name
        $Trigger = New-ScheduledTaskTrigger -AtLogOn -User $User
        $Principal = New-ScheduledTaskPrincipal -UserId $User -LogonType Interactive -RunLevel Limited
        $Options = New-ScheduledTaskSettingsSet -MultipleInstances IgnoreNew -ExecutionTimeLimit ([TimeSpan]::Zero) -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1) -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
        Register-ScheduledTask -TaskName $Task -Action $TaskAction -Trigger $Trigger -Principal $Principal -Settings $Options -Force | Out-Null
        Start-ScheduledTask -TaskName $Task
        Write-Output 'Izvajalec je registriran in se zažene v ozadju ob prijavi v Windows.'
    }
    'Run' {
        $Configuration = Get-Content -Raw -LiteralPath $Settings | ConvertFrom-Json
        $env:ARWENN_STUDIO_MODE_FILE = $ModeFile
        $env:ARWENN_ENABLE_NVENC = [string][int][bool]$Configuration.Nvenc
        $env:ARWENN_SITES_SERVICE_TOKEN = ([PSCredential]::new('site', (ConvertTo-SecureString $Configuration.Site))).GetNetworkCredential().Password
        $env:ARWENN_STUDIO_RUNNER_KEY = ([PSCredential]::new('studio', (ConvertTo-SecureString $Configuration.Runner))).GetNetworkCredential().Password
        try {
            & node $Runner *>> (Join-Path $Root 'runner.log')
            exit $LASTEXITCODE
        } finally {
            Remove-Item Env:\ARWENN_SITES_SERVICE_TOKEN,Env:\ARWENN_STUDIO_RUNNER_KEY -ErrorAction SilentlyContinue
        }
    }
    'Mode' {
        Set-Content -LiteralPath $ModeFile -Value $Mode -Encoding Ascii
        Write-Output "Način $Mode velja za naslednje opravilo."
    }
    'Benchmark' {
        if (-not $InputVideo) { throw 'Dodaj -InputVideo s potjo do lokalnega testnega videa.' }
        $Source = (Resolve-Path -LiteralPath $InputVideo).Path
        $Name = 'benchmark-' + (Get-Date -Format 'yyyyMMdd-HHmmssfff')
        $Samples = Join-Path $Root ($Name + '-samples.csv')
        $Report = Join-Path $Root ($Name + '.json')
        $Sampler = Start-Job -ArgumentList $Samples -ScriptBlock {
            param($Path)
            'timestamp_utc,cpu_pct,ram_used_mib,gpu_pct,gpu_encoder_pct,vram_used_mib,vram_total_mib' | Set-Content -LiteralPath $Path
            $TotalKiB = (Get-CimInstance Win32_OperatingSystem).TotalVisibleMemorySize
            $GpuTool = Get-Command nvidia-smi -ErrorAction SilentlyContinue
            $Invariant = [CultureInfo]::InvariantCulture
            while ($true) {
                $At = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
                $Cpu = (Get-CimInstance Win32_PerfFormattedData_PerfOS_Processor -Filter "Name='_Total'").PercentProcessorTime
                $Available = (Get-CimInstance Win32_PerfFormattedData_PerfOS_Memory).AvailableMBytes
                $Used = [Math]::Round($TotalKiB / 1024 - $Available).ToString($Invariant)
                $Gpu = ',,,'
                if ($GpuTool) {
                    $Line = & $GpuTool.Source --id=0 --query-gpu=utilization.gpu,utilization.encoder,memory.used,memory.total --format=csv,noheader,nounits 2>$null
                    if ($LASTEXITCODE -eq 0 -and $Line) { $Gpu = $Line -replace '\s','' -replace '\[?N/A\]?','' }
                }
                Add-Content -LiteralPath $Path -Value "$At,$Cpu,$Used,$Gpu"
                Start-Sleep -Seconds 1
            }
        }
        try {
            $EncoderOptions = @()
            if ($EnableNvenc) { $EncoderOptions += '--nvenc' }
            & node (Join-Path $PSScriptRoot 'studio-benchmark.mjs') $Source $Report @EncoderOptions
            if ($LASTEXITCODE -ne 0) { throw 'Primerjalni izvoz ni uspel.' }
        } finally { Stop-Job $Sampler; Remove-Job $Sampler }
        Write-Output $Report, $Samples
    }
}
