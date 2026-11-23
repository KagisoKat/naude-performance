$ErrorActionPreference = 'Stop'

try {
    $scripts = Get-ChildItem -LiteralPath $PSScriptRoot -Filter '*.ps1' -File |
        Sort-Object Name

    $failedFiles = 0

    foreach ($script in $scripts) {
        Write-Output "Checking: $($script.Name)"

        $tokens = $null
        $parseErrors = $null

        $null = [System.Management.Automation.Language.Parser]::ParseFile(
            $script.FullName,
            [ref]$tokens,
            [ref]$parseErrors
        )

        if ($parseErrors.Count -gt 0) {
            $failedFiles += 1

            foreach ($parseError in $parseErrors) {
                Write-Output (
                    '{0}:{1}: {2}' -f
                    $script.Name,
                    $parseError.Extent.StartLineNumber,
                    $parseError.Message
                )
            }
        }
    }

    if ($failedFiles -gt 0) {
        throw "Syntax checks failed for $failedFiles script(s)."
    }

    Write-Output "Syntax checks passed for $($scripts.Count) scripts."
    Write-Output 'Running Windows backup-health tests...'

    $powershellPath = Join-Path $env:SystemRoot `
        'System32\WindowsPowerShell\v1.0\powershell.exe'
    $testPath = Join-Path $PSScriptRoot 'test-windows-backup-health.ps1'

    & $powershellPath -NoProfile -NonInteractive -File $testPath

    if ($LASTEXITCODE -ne 0) {
        throw "Backup-health tests failed with exit status $LASTEXITCODE."
    }

    Write-Output 'All PowerShell script checks passed.'
    exit 0
}
catch {
    [Console]::Error.WriteLine($_.Exception.Message)
    exit 1
}
