<#
ESOF401 Step f - small, sequential traffic generator for ClassBridge.
Works in Windows PowerShell 5.1 or newer. Installs nothing.

Credentials (an existing SUPERADMIN account): set the process environment
variables CB_TRAFFIC_USERNAME and CB_TRAFFIC_PASSWORD, or leave them unset and
the script asks (the password is typed hidden with Read-Host -AsSecureString).

Defaults: 6 rounds x 20 s delay = about 2 minutes (several 15 s Prometheus scrapes).
  .\scripts\generate-traffic.ps1
  .\scripts\generate-traffic.ps1 -Rounds 10 -DelaySeconds 30
#>
param(
    [string]$BaseUrl = 'http://localhost:8080',
    [ValidateRange(1, 100)][int]$Rounds = 6,
    [ValidateRange(0, 300)][int]$DelaySeconds = 20,
    [ValidateRange(0, 10)][int]$FailedLogins = 3   # deliberate failed logins, at most one per round
)

$ErrorActionPreference = 'Stop'
$BaseUrl = $BaseUrl.TrimEnd('/')

# Credentials must not travel over plain http to a remote host: http:// only for loopback.
$uri = $null
if (-not [Uri]::TryCreate($BaseUrl, [UriKind]::Absolute, [ref]$uri) -or $uri.UserInfo `
    -or -not ($uri.Scheme -eq 'https' -or ($uri.Scheme -eq 'http' -and @('localhost', '127.0.0.1', '[::1]') -contains $uri.Host))) {
    Write-Host 'BaseUrl must be https://host[:port], or http:// to localhost/127.0.0.1/[::1] only.' -ForegroundColor Red
    exit 2
}
$script:Ok = 0; $script:Neg = 0; $script:UnexpectedErrors = 0

function Show-Summary {
    Write-Host '---- Summary ----'
    Write-Host "Successful requests      : $script:Ok"
    Write-Host "Expected negative (401)  : $script:Neg"
    Write-Host "Unexpected errors        : $script:UnexpectedErrors"
}

function Stop-Run([string]$Message) {
    Write-Host "ERROR: $Message" -ForegroundColor Red
    $script:UnexpectedErrors++
    Show-Summary
    exit 1
}

# Sends one request and returns @{ Status = <int, 0 = connection error>; Content = <string> }.
# Non-2xx answers make Invoke-WebRequest throw, so the status is read from the exception.
function Send-Request([string]$Method, [string]$Path, [string]$Token, [string]$Json) {
    $args2 = @{ Uri = "$BaseUrl$Path"; Method = $Method; UseBasicParsing = $true; TimeoutSec = 15 }
    if ($Token) { $args2.Headers = @{ Authorization = "Bearer $Token" } }
    if ($Json)  { $args2.Body = $Json; $args2.ContentType = 'application/json' }
    try {
        $r = Invoke-WebRequest @args2
        return @{ Status = [int]$r.StatusCode; Content = $r.Content }
    } catch {
        if ($_.Exception.Response) { return @{ Status = [int]$_.Exception.Response.StatusCode; Content = '' } }
        return @{ Status = 0; Content = '' }
    }
}

function Test-Expected([string]$Label, $Result, [int]$Expected) {
    if ($Result.Status -eq $Expected) {
        $script:Ok++; Write-Host "  $Label -> $($Result.Status) OK"
    } else {
        $script:UnexpectedErrors++; Write-Host "  $Label -> $($Result.Status) UNEXPECTED (expected $Expected)" -ForegroundColor Red
    }
}

# --- credentials -------------------------------------------------------------
$user = $env:CB_TRAFFIC_USERNAME
if (-not $user) { $user = Read-Host 'Username' }
$plain = $env:CB_TRAFFIC_PASSWORD
if (-not $plain) {
    $secure = Read-Host 'Password (hidden)' -AsSecureString
    $bstr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
    try { $plain = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($bstr) }
    finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr); $secure.Dispose() }
}
if (-not $user -or -not $plain) { Write-Host 'Username and password are required.' -ForegroundColor Red; exit 2 }

# The JSON body is built once; it is never printed.
$loginJson = @{ username = $user; password = $plain } | ConvertTo-Json -Compress
$plain = $null

# --- 1. health check ---------------------------------------------------------
Write-Host "Target: $BaseUrl  rounds=$Rounds  delay=${DelaySeconds}s"
$h = Send-Request 'GET' '/health' '' ''
if ($h.Status -ne 200) { Stop-Run "GET /health returned HTTP $($h.Status) (0 = no connection). Is the stack running?" }
$script:Ok++; Write-Host 'Health check OK'

# --- 2. rounds ---------------------------------------------------------------
for ($i = 1; $i -le $Rounds; $i++) {
    Write-Host "Round $i/$Rounds"

    $login = Send-Request 'POST' '/api/auth/login' '' $loginJson
    if ($login.Status -ne 200) { Stop-Run "login returned HTTP $($login.Status) (expected 200). Check the account." }
    $token = $null
    try { $token = ($login.Content | ConvertFrom-Json).accessToken } catch { }
    $login = $null   # the response containing the JWT is no longer needed
    if (-not $token) { Stop-Run 'login response has no accessToken field.' }
    $script:Ok++; Write-Host '  login            -> 200 OK'

    Test-Expected 'GET /api/auth/user        ' (Send-Request 'GET' '/api/auth/user' $token '') 200
    Test-Expected 'GET /api/superadmin/schools' (Send-Request 'GET' '/api/superadmin/schools' $token '') 200
    $token = $null

    if ($i -le $FailedLogins) {
        $failedLoginResponse = Send-Request 'POST' '/api/auth/login' '' '{"username":"traffic-demo-nobody","password":"not-a-real-password"}'
        if ($failedLoginResponse.Status -eq 401) { $script:Neg++; Write-Host '  failed login (fictional user) -> 401 expected' }
        else { $script:UnexpectedErrors++; Write-Host "  failed login -> $($failedLoginResponse.Status) UNEXPECTED (expected 401)" -ForegroundColor Red }
    }

    if ($i -lt $Rounds) { Start-Sleep -Seconds $DelaySeconds }
}
$loginJson = $null

Show-Summary
if ($script:UnexpectedErrors -gt 0) { exit 1 }
