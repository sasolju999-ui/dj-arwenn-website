param(
    [ValidateSet('Pair','Install','Run','Mode','Benchmark')][string]$Action = 'Install',
    [ValidateSet('Pause','Gaming','Balanced','Turbo')][string]$Mode = 'Balanced',
    [string]$InputVideo,
    [switch]$EnableNvenc,
    [switch]$UsePairingCode,
    [switch]$Headroom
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
        $Diagnostics = Join-Path $Root ($Name + '-sampling.log')
        $Node = (Get-Command node.exe -CommandType Application).Source
        $GpuTool = (Get-Command nvidia-smi.exe -CommandType Application -ErrorAction SilentlyContinue).Source
        if (-not $GpuTool) {
            $LegacyGpuTool = Join-Path $env:ProgramFiles 'NVIDIA Corporation\NVSMI\nvidia-smi.exe'
            if (Test-Path -LiteralPath $LegacyGpuTool) { $GpuTool = $LegacyGpuTool }
        }
        $Warned = @{}
        function Write-SampleIssue([string]$Metric, [string]$Reason) {
            if ($Warned.ContainsKey($Metric)) { return }
            $Warned[$Metric] = $true
            Add-Content -LiteralPath $Diagnostics -Encoding UTF8 -Value "$Metric - $Reason"
        }
        function Read-Gpu([string]$Query, [int]$Columns) {
            if ($GpuTool) {
                try {
                    $Line = & $GpuTool --id=0 "--query-gpu=$Query" --format=csv,noheader,nounits 2>$null
                    if ($LASTEXITCODE -eq 0 -and $Line) {
                        $Values = ([string]($Line | Select-Object -First 1)).Split(',')
                        if ($Values.Count -eq $Columns) {
                            return ($Values | ForEach-Object { if ($_.Trim() -match '^\d+(\.\d+)?$') { $_.Trim() } else { '' } }) -join ','
                        }
                    }
                    Write-SampleIssue $Query 'Gonilnik ni vrnil veljavnih meritev.'
                } catch { Write-SampleIssue $Query $_.Exception.Message }
            } else { Write-SampleIssue 'GPU' 'nvidia-smi.exe ni dosegljiv.' }
            return ',' * ($Columns - 1)
        }
        function Write-BenchmarkSample {
            $At = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
            $Cpu = ''
            $Ram = ''
            try {
                $Counters = Get-CimInstance -ClassName Win32_PerfFormattedData_PerfOS_Processor -Filter "Name='_Total'" -OperationTimeoutSec 4
                if ($null -ne $Counters.PercentProcessorTime) { $Cpu = [string]$Counters.PercentProcessorTime }
                else { Write-SampleIssue 'CPU' 'Sistemski števec ni vrnil podatka.' }
            } catch { Write-SampleIssue 'CPU' $_.Exception.Message }
            try {
                $Os = Get-CimInstance -ClassName Win32_OperatingSystem -OperationTimeoutSec 4
                if ($null -ne $Os.FreePhysicalMemory -and $null -ne $Os.TotalVisibleMemorySize) {
                    $Ram = [string][int][Math]::Round(([double]$Os.TotalVisibleMemorySize - [double]$Os.FreePhysicalMemory) / 1024)
                } else { Write-SampleIssue 'RAM' 'Sistemski števec ni vrnil podatka.' }
            } catch { Write-SampleIssue 'RAM' $_.Exception.Message }
            $Gpu = Read-Gpu 'utilization.gpu,memory.used,memory.total' 3
            $Encode = Read-Gpu 'utilization.encoder' 1
            $Lotro = [bool](Get-Process -Name 'lotroclient','lotroclient64','lotroclient_awesomium' -ErrorAction SilentlyContinue)
            $script:BenchmarkCpu = $Cpu
            $script:BenchmarkLotro = $Lotro
            Add-Content -LiteralPath $Samples -Encoding Ascii -Value "$At,$Cpu,$Ram,$Gpu,$Encode,$Lotro"
        }
        'timestamp_utc,cpu_pct,ram_used_mib,gpu_pct,vram_used_mib,vram_total_mib,gpu_encoder_pct,lotro_running' | Set-Content -LiteralPath $Samples -Encoding Ascii
        Write-BenchmarkSample
        $NodeArguments = @(('"' + (Join-Path $PSScriptRoot 'studio-benchmark.mjs') + '"'), ('"' + $Source + '"'), ('"' + $Report + '"'))
        if ($EnableNvenc) { $NodeArguments += '--nvenc' }
        if ($Headroom) { $NodeArguments += '--headroom' }
        $Process = Start-Process -FilePath $Node -ArgumentList $NodeArguments -PassThru -NoNewWindow
        $Limited = 0L
        $FirstCore = 0L
        $Pressure = 0
        $Constrained = $false
        if ($Headroom) {
            try {
                $OriginalMask = $Process.ProcessorAffinity.ToInt64()
                $Remaining = 2
                for ($Bit = 0; $Bit -lt ([IntPtr]::Size * 8 - 1) -and $Remaining -gt 0; $Bit++) {
                    $Core = 1L -shl $Bit
                    if (($OriginalMask -band $Core) -ne 0) {
                        if ($FirstCore -eq 0) { $FirstCore = $Core }
                        $Limited = $Limited -bor $Core
                        $Remaining--
                    }
                }
                if ($Limited -ne 0) { $Process.ProcessorAffinity = [IntPtr]$Limited }
            } catch { Write-SampleIssue 'CPU affinity' $_.Exception.Message }
        }
        while (-not $Process.HasExited) {
            Write-BenchmarkSample
            if ($Headroom -and $Limited -ne $FirstCore -and $script:BenchmarkCpu -match '^\d+$') {
                $Usage = [int]$script:BenchmarkCpu
                if ($script:BenchmarkLotro -and $Usage -ge 85) { $Pressure = [Math]::Min(2, $Pressure + 1) }
                elseif ($Usage -le 65 -or -not $script:BenchmarkLotro) { $Pressure = [Math]::Max(-2, $Pressure - 1) }
                else { $Pressure = 0 }
                try {
                    if ($Pressure -eq 2 -and -not $Constrained) {
                        $Process.ProcessorAffinity = [IntPtr]$FirstCore
                        $Constrained = $true
                        Add-Content -LiteralPath $Diagnostics -Encoding UTF8 -Value 'Headroom: naslednji podproces uporablja eno logično jedro.'
                    } elseif ($Pressure -eq -2 -and $Constrained) {
                        $Process.ProcessorAffinity = [IntPtr]$Limited
                        $Constrained = $false
                        Add-Content -LiteralPath $Diagnostics -Encoding UTF8 -Value 'Headroom: obnovljeni do dve logični jedri za naslednji podproces.'
                    }
                } catch { Write-SampleIssue 'CPU adaptive' $_.Exception.Message }
            }
            Start-Sleep -Seconds 1
            $Process.Refresh()
        }
        if ($Process.ExitCode -ne 0) { throw 'Primerjalni izvoz ni uspel.' }
        $Rows = @(Import-Csv -LiteralPath $Samples)
        $ReportData = Get-Content -LiteralPath $Report -Raw | ConvertFrom-Json
        foreach ($Pass in $ReportData.results) {
            $Window = @($Rows | Where-Object { [long]$_.timestamp_utc -ge $Pass.started -and [long]$_.timestamp_utc -le $Pass.finished })
            $Counts = @{}
            $Summary = @{}
            foreach ($Field in 'cpu_pct','ram_used_mib','gpu_pct','gpu_encoder_pct','vram_used_mib') {
                $Valid = @($Window | Where-Object { $_.$Field -match '^\d+(\.\d+)?$' } |
                    ForEach-Object { [double]::Parse($_.$Field, [CultureInfo]::InvariantCulture) } | Sort-Object)
                $Counts[$Field] = $Valid.Count
                if ($Valid.Count -gt 0) {
                    $Measure = $Valid | Measure-Object -Average -Maximum
                    $Summary[$Field] = @{ average = [Math]::Round($Measure.Average,2); maximum = $Measure.Maximum
                        p95 = $Valid[([int][Math]::Ceiling(0.95 * $Valid.Count) - 1)] }
                }
            }
            $Pass | Add-Member -NotePropertyName 'telemetry' -NotePropertyValue @{
                samples = $Window.Count
                lotroSamples = @($Window | Where-Object { $_.lotro_running -eq 'True' }).Count
                valid = $Counts
                summary = $Summary
            }
            if ($Window.Count -eq 0 -or $Counts.cpu_pct -eq 0 -or $Counts.ram_used_mib -eq 0) {
                Write-Warning "Meritev za $($Pass.encoder) je nepopolna. Preveri dnevnik meritev."
                Write-SampleIssue 'Samples' 'V časovnem oknu izvoza ni vseh sistemskih meritev.'
            }
        }
        $ReportData | ConvertTo-Json -Depth 10 | Set-Content -LiteralPath $Report -Encoding UTF8
        if (Test-Path -LiteralPath $Diagnostics) { Write-Output $Diagnostics }
        Write-Output $Report, $Samples
    }
}
