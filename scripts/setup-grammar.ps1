# Optional offline English checker. No global installation or PATH changes.
param([string] $Destination = (Join-Path $PSScriptRoot '../.artifacts/local-grammar'))
$ErrorActionPreference = 'Stop'
$folder = New-Item -ItemType Directory -Force -Path $Destination
$manifestPath = Join-Path $PSScriptRoot '../src/local-grammar.json'
if (!(Test-Path -LiteralPath $manifestPath)) {
    throw "Local grammar manifest not found at $manifestPath."
}
$manifest = Get-Content -LiteralPath $manifestPath -Raw -Encoding UTF8 | ConvertFrom-Json

function Install-GrammarArchive([string] $Label, [string] $Name, [string] $Url, [string] $Hash, [string] $Marker) {
    $installed = Join-Path $folder.FullName $Marker
    if (Test-Path -LiteralPath $installed) { return }
    $archive = Join-Path $folder.FullName $Name
    $part = "$archive.part"
    if (Test-Path -LiteralPath $archive) {
        if ((Get-FileHash -LiteralPath $archive -Algorithm SHA256).Hash -ne $Hash) {
            Remove-Item -LiteralPath $archive -Force -ErrorAction SilentlyContinue
        }
    }
    if (!(Test-Path -LiteralPath $archive)) {
        Remove-Item -LiteralPath $part -Force -ErrorAction SilentlyContinue
        Write-Output "PROGRESS: Downloading $Label..."
        curl.exe --fail --location --retry 2 --proto '=https' --output $part $Url
        if ($LASTEXITCODE -ne 0) {
            Remove-Item -LiteralPath $part -Force -ErrorAction SilentlyContinue
            throw "Download failed for $Label."
        }
        Write-Output "PROGRESS: Verifying $Label..."
        if ((Get-FileHash -LiteralPath $part -Algorithm SHA256).Hash -ne $Hash) {
            Remove-Item -LiteralPath $part -Force -ErrorAction SilentlyContinue
            throw "Checksum mismatch for $Label. Please retry."
        }
        Move-Item -LiteralPath $part -Destination $archive -Force
    }
    Write-Output "PROGRESS: Extracting $Label..."
    tar.exe -xf $archive -C $folder.FullName
    if ($LASTEXITCODE -ne 0 -or !(Test-Path -LiteralPath $installed)) {
        throw "Extraction failed for $Label."
    }
    Remove-Item -LiteralPath $archive -Force -ErrorAction SilentlyContinue
}

$ltInfo = $manifest.languageTool
$jdkInfo = $manifest.jdk
Install-GrammarArchive $ltInfo.label $ltInfo.archive $ltInfo.url $ltInfo.sha256 $ltInfo.jar
Install-GrammarArchive $jdkInfo.label $jdkInfo.archive $jdkInfo.url $jdkInfo.sha256 $jdkInfo.java

$javaSource = Join-Path $PSScriptRoot '../src/ClarityGrammar.java'
$javac = Join-Path $folder.FullName $jdkInfo.javac
$ltDir = Join-Path $folder.FullName $ltInfo.dir
if ((Test-Path -LiteralPath $javaSource) -and (Test-Path -LiteralPath $javac)) {
    Write-Output "PROGRESS: Compiling grammar bridge..."
    $classesDir = New-Item -ItemType Directory -Force -Path (Join-Path $folder.FullName 'classes')
    $classpath = "$ltDir;$ltDir\libs\*"
    & $javac -encoding UTF-8 -cp $classpath -d $classesDir.FullName $javaSource
    if ($LASTEXITCODE -ne 0) {
        throw "Failed to compile ClarityGrammar.java."
    }
    $hash = (Get-FileHash -LiteralPath $javaSource -Algorithm SHA256).Hash
    Set-Content -LiteralPath (Join-Path $classesDir.FullName 'ClarityGrammar.sha256') -Value $hash -NoNewline -Encoding ASCII
}

Write-Output "Local grammar files ready at $($folder.FullName). Restart Clarity to use them."
