param(
    [string[]]$Paths,
    [int]$MaxBytes = 1048576,
    [int]$Keep = 5
)

$ErrorActionPreference = "Stop"

foreach ($path in $Paths) {
    if (-not (Test-Path -LiteralPath $path)) {
        continue
    }
    $item = Get-Item -LiteralPath $path -ErrorAction SilentlyContinue
    if (-not $item -or $item.Length -lt $MaxBytes) {
        continue
    }
    for ($i = $Keep; $i -ge 1; $i--) {
        $old = "$path.$i"
        $new = "$path." + ($i + 1)
        if (Test-Path -LiteralPath $old) {
            if ($i -eq $Keep) {
                Remove-Item -LiteralPath $old -Force -ErrorAction SilentlyContinue
            } else {
                Move-Item -LiteralPath $old -Destination $new -Force
            }
        }
    }
    Move-Item -LiteralPath $path -Destination "$path.1" -Force
    New-Item -ItemType File -Path $path -Force | Out-Null
    "rotated: $path"
}
