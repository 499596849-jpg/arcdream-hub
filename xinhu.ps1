#!/usr/bin/env pwsh
& node "$PSScriptRoot/app/cli.mjs" @args
exit $LASTEXITCODE
