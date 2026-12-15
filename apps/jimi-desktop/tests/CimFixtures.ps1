# 只检查 CIM 投影及缺项逻辑。此处全为测试夹具，不会调用真实硬件或运行系统修改命令。
$ErrorActionPreference = 'Stop'
$project = Join-Path $PSScriptRoot 'JimiCoreChecks.csproj'
$source = dotnet run --no-build -c Release --project $project -- --script | Out-String
if ($LASTEXITCODE -ne 0) { throw '先构建 JimiCoreChecks' }
$script = [ScriptBlock]::Create($source)
$env:SystemDrive = 'C:'
function Get-CimInstance {
    param([string]$ClassName, [string[]]$Property, [int]$OperationTimeoutSec, $ErrorAction)
    switch ($ClassName) {
        'Win32_ComputerSystem' { [pscustomobject]@{Manufacturer='Unit'; Model='Test'; TotalPhysicalMemory=8GB} }
        'Win32_OperatingSystem' { [pscustomobject]@{Caption='Test OS'; FreePhysicalMemory=1048576} }
        'Win32_Processor' { 1,2 | ForEach-Object { [pscustomobject]@{Name="CPU$_"; NumberOfCores=4; NumberOfLogicalProcessors=8} } }
        'Win32_VideoController' { [pscustomobject]@{Name='Test card'; DriverVersion='1.0'; CurrentHorizontalResolution=1440; CurrentVerticalResolution=900; CurrentRefreshRate=60} }
        'Win32_PhysicalMemory' { [pscustomobject]@{Capacity=8GB; ConfiguredClockSpeed=3200} }
        'Win32_LogicalDisk' { [pscustomobject]@{DeviceID='C:'; Size=120GB; FreeSpace=0} }
        'Win32_DiskDrive' { throw 'CIM test denied' }
        default { throw 'Unknown class' }
    }
}
$data = & $script | ConvertFrom-Json
if ($data.cpu -ne 'CPU1 · CPU2' -or $data.threads -ne '16' -or $data.cores -ne '8' -or $data.memory -ne '8.00' -or $data.available -ne '1.00' -or $data.free -ne '0.00' -or $data.display -ne '1440 × 900 @ 60 Hz' -or $data.disks) {
    throw ("Invalid CIM projection " + ($data | ConvertTo-Json -Compress))
}
Write-Output 'PASS  PowerShell fixture - partial CIM failures, dual CPUs, memory, resolution and zero disk space'
