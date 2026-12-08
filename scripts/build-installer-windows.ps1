# SPDX-License-Identifier: AGPL-3.0-only
# © 2026 wangzhen110 · https://github.com/wangzhen110/omni-memory
#
# Build a standalone per-user Windows installer. NSIS is a build dependency;
# the produced EXE embeds Node so the target machine needs neither npm nor a
# system Node. The installer is Authenticode-signed with a self-signed test
# certificate by default; a production release should pass -CertificateThumbprint
# for an OV/EV certificate. See docs/INSTALL-WINDOWS.md.

param(
  [string]$Version = '4.9.32',
  [string]$NodeExe = 'D:\Tools\node-v24.23.0-win-x64\node.exe',
  [string]$OutDir = 'dist',
  [string]$CertificateThumbprint = '',
  [switch]$SkipSign
)

$ErrorActionPreference = 'Stop'
$repo = Split-Path -Parent $PSScriptRoot
$stage = Join-Path $env:TEMP 'omni-installer-stage'
$build = Join-Path $env:TEMP 'omni-installer-build'
$makensis = 'C:\Program Files (x86)\NSIS\makensis.exe'
if (-not (Test-Path -LiteralPath $makensis)) {
  throw "makensis not found at $makensis; install NSIS 3.x (winget install NSIS.NSIS)"
}
if (-not (Test-Path -LiteralPath $NodeExe)) { throw "node.exe not found: $NodeExe" }
$versionInfo = (Get-Content -LiteralPath (Join-Path $repo 'package.json') -Raw | ConvertFrom-Json).version
if ($Version -ne $versionInfo) { throw "version $Version does not match package.json $versionInfo" }

Remove-Item -LiteralPath $stage, $build -Recurse -Force -ErrorAction SilentlyContinue
New-Item -ItemType Directory -Path $stage, $build -Force | Out-Null
New-Item -ItemType Directory -Path (Join-Path $stage 'app') -Force | Out-Null
New-Item -ItemType Directory -Path (Join-Path $stage 'runtime') -Force | Out-Null

function Copy-Tree([string]$From, [string]$To) {
  New-Item -ItemType Directory -Path $To -Force | Out-Null
  & robocopy $From $To /E /NFL /NDL /NJH /NJS /NP | Out-Null
  if ($LASTEXITCODE -gt 7) { throw "robocopy failed ($LASTEXITCODE): $From -> $To" }
}

foreach ($dir in @('lib', 'hosts', 'scripts', 'models', 'locale')) {
  Copy-Tree (Join-Path $repo $dir) (Join-Path $stage "app\$dir")
}
foreach ($file in @('index.js', 'client.js', 'package.json', 'icon.svg', 'README.md', 'LICENSE', 'LICENSING.md', 'AGENTS.md', 'cordis.patch.yml')) {
  $from = Join-Path $repo $file
  if (Test-Path -LiteralPath $from) { Copy-Item -LiteralPath $from -Destination (Join-Path $stage "app\$file") }
}
Copy-Item -LiteralPath $NodeExe -Destination (Join-Path $stage 'runtime\node.exe')

$launcher = @'
@echo off
setlocal
set "OMNI_ROOT=%~dp0"
"%OMNI_ROOT%runtime\node.exe" "%OMNI_ROOT%app\hosts\cli.mjs" %*
'@
Set-Content -LiteralPath (Join-Path $stage 'omni.cmd') -Value $launcher -Encoding ascii

$outExe = Join-Path $build "OmniMemory-$Version-setup.exe"
$nsi = @'
Unicode true
!include "MUI2.nsh"
!include "FileFunc.nsh"
!include "StrFunc.nsh"
${Using:StrFunc} StrStr
Name "Omni Memory"
OutFile "__OUT__"
InstallDir "$LOCALAPPDATA\Programs\OmniMemory"
InstallDirRegKey HKCU "Software\OmniMemory" "InstallDir"
RequestExecutionLevel user
SetCompressor /SOLID lzma
ShowInstDetails show
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_LANGUAGE "SimpChinese"
!insertmacro MUI_LANGUAGE "English"

Var START_SERVICE
Section "Omni Memory"
  SetOutPath "$INSTDIR\app"
  File /r "__STAGE__\app\*.*"
  SetOutPath "$INSTDIR\runtime"
  File "__STAGE__\runtime\node.exe"
  SetOutPath "$INSTDIR"
  File "__STAGE__\omni.cmd"
  CreateDirectory "$SMPROGRAMS\Omni Memory"
  CreateShortCut "$SMPROGRAMS\Omni Memory\Omni Memory.lnk" "$INSTDIR\omni.cmd"
  WriteUninstaller "$INSTDIR\Uninstall.exe"
  WriteRegStr HKCU "Software\OmniMemory" "InstallDir" "$INSTDIR"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\OmniMemory" "DisplayName" "Omni Memory"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\OmniMemory" "DisplayVersion" "__VERSION__"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\OmniMemory" "UninstallString" "$INSTDIR\Uninstall.exe"
  StrCpy $START_SERVICE "1"
  ${GetParameters} $R0
  ${StrStr} $R1 $R0 "--no-start"
  ${If} $R1 != ""
    StrCpy $START_SERVICE "0"
  ${EndIf}
  ${If} $START_SERVICE == "1"
    ExecWait '"$INSTDIR\runtime\node.exe" "$INSTDIR\app\scripts\install.mjs" --apply --start' $0
  ${EndIf}
SectionEnd

Section "Uninstall"
  ExecWait '"$INSTDIR\runtime\node.exe" "$INSTDIR\app\scripts\uninstall-launcher.mjs"' $0
  Delete "$SMPROGRAMS\Omni Memory\Omni Memory.lnk"
  RMDir "$SMPROGRAMS\Omni Memory"
  RMDir /r "$INSTDIR\app"
  RMDir /r "$INSTDIR\runtime"
  Delete "$INSTDIR\omni.cmd"
  Delete "$INSTDIR\Uninstall.exe"
  RMDir "$INSTDIR"
  DeleteRegKey HKCU "Software\OmniMemory"
  DeleteRegKey HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\OmniMemory"
SectionEnd
'@
$nsi = $nsi.Replace('__OUT__', $outExe).Replace('__STAGE__', $stage).Replace('__VERSION__', $Version)
$nsiPath = Join-Path $build 'installer.nsi'
Set-Content -LiteralPath $nsiPath -Value $nsi -Encoding utf8
& $makensis /V2 $nsiPath
if ($LASTEXITCODE -ne 0) { throw "makensis failed with $LASTEXITCODE" }

$dist = if ([System.IO.Path]::IsPathRooted($OutDir)) { $OutDir } else { Join-Path $repo $OutDir }
New-Item -ItemType Directory -Path $dist -Force | Out-Null
$final = Join-Path $dist "OmniMemory-$Version-setup.exe"
Copy-Item -LiteralPath $outExe -Destination $final -Force
$sha = (Get-FileHash -LiteralPath $final -Algorithm SHA256).Hash.ToLowerInvariant()
Set-Content -LiteralPath "$final.sha256" -Value "$sha  OmniMemory-$Version-setup.exe" -Encoding ascii

$signature = [ordered]@{
  schema = 1
  file = "OmniMemory-$Version-setup.exe"
  version = $Version
  sha256 = $sha
  bytes = (Get-Item -LiteralPath $final).Length
  signed = $false
  status = 'not-signed'
  signer = $null
  thumbprint = $null
  capturedAt = (Get-Date).ToUniversalTime().ToString('o')
}
function New-CodeSigningCert {
  # Windows PowerShell's New-SelfSignedCertificate can fail under pwsh 7 with
  # NTE_PROV_TYPE_NOT_DEF on machines whose default CNG provider is unusual.
  # Build the certificate directly with CertificateRequest instead.
  $rsa = [System.Security.Cryptography.RSA]::Create(2048)
  $req = [System.Security.Cryptography.X509Certificates.CertificateRequest]::new(
    'CN=Omni Memory Self-Signed Test, O=Omni Memory, C=CN',
    $rsa,
    [System.Security.Cryptography.HashAlgorithmName]::SHA256,
    [System.Security.Cryptography.RSASignaturePadding]::Pkcs1)
  $eku = [System.Security.Cryptography.OidCollection]::new()
  $eku.Add([System.Security.Cryptography.Oid]::new('1.3.6.1.5.5.7.3.3')) | Out-Null
  $req.CertificateExtensions.Add([System.Security.Cryptography.X509Certificates.X509EnhancedKeyUsageExtension]::new($eku, $false))
  $req.CertificateExtensions.Add([System.Security.Cryptography.X509Certificates.X509KeyUsageExtension]::new([System.Security.Cryptography.X509Certificates.X509KeyUsageFlags]::DigitalSignature, $false))
  $cert = $req.CreateSelfSigned([DateTimeOffset]::Now.AddDays(-1), [DateTimeOffset]::Now.AddYears(3))
  $pfx = $cert.Export([System.Security.Cryptography.X509Certificates.X509ContentType]::Pfx, 'omni-test')
  $cert = [System.Security.Cryptography.X509Certificates.X509Certificate2]::new(
    $pfx,
    'omni-test',
    [System.Security.Cryptography.X509Certificates.X509KeyStorageFlags]::PersistKeySet -bor [System.Security.Cryptography.X509Certificates.X509KeyStorageFlags]::Exportable)
  $store = [System.Security.Cryptography.X509Certificates.X509Store]::new('My', 'CurrentUser')
  $store.Open('ReadWrite')
  try { $store.Add($cert) } finally { $store.Close() }
  return $cert
}

if (-not $SkipSign) {
  $cert = $null
  if ($CertificateThumbprint) {
    $cert = Get-Item -LiteralPath "Cert:\CurrentUser\My\$CertificateThumbprint"
  } else {
    $cert = New-CodeSigningCert
  }
  $signature.signer = $cert.Subject
  $signature.thumbprint = $cert.Thumbprint
  $sig = Set-AuthenticodeSignature -FilePath $final -Certificate $cert -HashAlgorithm SHA256
  $signature.signed = $true
  $signature.status = [string]$sig.Status
  $signature.statusMessage = [string]$sig.StatusMessage

  # A self-signed certificate is not in the machine trust store on a clean
  # machine. Trust it temporarily so the build evidence can distinguish a
  # valid signature from an untrusted root. The .cer is shipped alongside the
  # installer for testers; production uses an OV/EV certificate instead.
  if (-not $CertificateThumbprint) {
    foreach ($name in @('Root', 'TrustedPublisher')) {
      $store = New-Object System.Security.Cryptography.X509Certificates.X509Store($name, 'CurrentUser')
      $store.Open('ReadWrite')
      try { $store.Add($cert) } finally { $store.Close() }
    }
    $verified = Get-AuthenticodeSignature -FilePath $final
    $signature.verifiedStatus = [string]$verified.Status
    $signature.verifiedStatusMessage = [string]$verified.StatusMessage
    foreach ($name in @('Root', 'TrustedPublisher')) {
      $store = New-Object System.Security.Cryptography.X509Certificates.X509Store($name, 'CurrentUser')
      $store.Open('ReadWrite')
      try { $store.Remove($cert) } finally { $store.Close() }
    }
    $cer = Join-Path $dist 'OmniMemory-test-codesign.cer'
    Export-Certificate -Cert $cert -FilePath $cer -Type CERT | Out-Null
    $signature.certificate = 'OmniMemory-test-codesign.cer'
    $signature.certificateSha256 = (Get-FileHash -LiteralPath $cer -Algorithm SHA256).Hash.ToLowerInvariant()
  }
}
# Authenticode appends the signature, so the pre-sign hash no longer describes
# the delivered file. Recompute after signing and write both artifacts from the
# final bytes; otherwise a user verifying the .sha256 gets a false mismatch.
$sha = (Get-FileHash -LiteralPath $final -Algorithm SHA256).Hash.ToLowerInvariant()
Set-Content -LiteralPath "$final.sha256" -Value "$sha  OmniMemory-$Version-setup.exe" -Encoding ascii
$signature.sha256 = $sha
$signature.bytes = (Get-Item -LiteralPath $final).Length
$signaturePath = "$final.signature.json"
$signature | ConvertTo-Json -Depth 5 | Set-Content -LiteralPath $signaturePath -Encoding utf8
Write-Output ($signature | ConvertTo-Json -Depth 5)
Write-Output "installer=$final"

