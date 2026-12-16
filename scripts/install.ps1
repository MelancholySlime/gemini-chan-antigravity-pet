$ErrorActionPreference = 'Stop'

$node = Get-Command node -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
if (-not $node) {
    [Console]::Error.WriteLine('Install Node.js 22.12 or later and add it to PATH first.')
    exit 1
}

& $node.Source (Join-Path $PSScriptRoot 'install.mjs') @args
exit $LASTEXITCODE
