param(
  [string]$JavaHome = 'C:\Program Files\Java\jdk-22',
  [ValidatePattern('^[I-Z]:$')][string]$Drive = 'S:',
  [string]$Architectures = 'arm64-v8a,x86_64'
)
$ErrorActionPreference = 'Stop'
$workspace = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
if (!(Test-Path -LiteralPath (Join-Path $JavaHome 'bin/java.exe'))) { throw 'JAVA_NOT_FOUND' }
if (Get-PSDrive -Name $Drive.TrimEnd(':') -ErrorAction SilentlyContinue) { throw 'BUILD_DRIVE_ALREADY_IN_USE' }
$oldLocation = Get-Location
$saved = @{}
foreach ($name in @('JAVA_HOME','ANDROID_HOME','GRADLE_USER_HOME','EXPO_NO_TELEMETRY','NODE_ENV','SPEAKUP_CXX_DIR')) { $saved[$name] = [Environment]::GetEnvironmentVariable($name, 'Process') }
& subst.exe $Drive $workspace
if ($LASTEXITCODE -ne 0) { throw 'SHORT_BUILD_PATH_FAILED' }
try {
  $env:JAVA_HOME = $JavaHome
  $env:ANDROID_HOME = "$Drive\.local\android-sdk"
  $env:GRADLE_USER_HOME = "$Drive\.cache\gradle"
  $env:SPEAKUP_CXX_DIR = "$Drive/.local/cxx"
  $env:EXPO_NO_TELEMETRY = '1'
  $env:NODE_ENV = 'production'
  Set-Location -LiteralPath (Join-Path $workspace 'apps/mobile/android')
  $ErrorActionPreference = 'Continue'
  & .\gradlew.bat assembleRelease "-PreactNativeArchitectures=$Architectures" --no-daemon --console=plain --max-workers=4
  $buildExit = $LASTEXITCODE
  $ErrorActionPreference = 'Stop'
  if ($buildExit -ne 0) { throw 'ANDROID_BUILD_FAILED' }
  $artifact = Join-Path $workspace 'apps/mobile/android/app/build/outputs/apk/release/app-release.apk'
  if (!(Test-Path -LiteralPath $artifact)) { throw 'APK_NOT_CREATED' }
  $output = Join-Path $workspace 'artifacts/android'
  New-Item -ItemType Directory -Force $output | Out-Null
  $version = (Get-Content -Raw -Encoding UTF8 (Join-Path $workspace 'apps/mobile/app.json') | ConvertFrom-Json).expo.version
  if ($version -notmatch '^[0-9]+[.][0-9]+[.][0-9]+$') { throw 'INVALID_ARTIFACT_VERSION' }
  $filename = "SpeakUp-Kids-$version-local-demo.apk"
  Copy-Item -LiteralPath $artifact -Destination (Join-Path $output $filename) -Force
  Get-FileHash -LiteralPath (Join-Path $output $filename) -Algorithm SHA256
} finally {
  Set-Location -LiteralPath $oldLocation.Path
  foreach ($name in $saved.Keys) { [Environment]::SetEnvironmentVariable($name, $saved[$name], 'Process') }
  & subst.exe $Drive /D
}
