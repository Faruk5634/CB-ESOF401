#!/usr/bin/env bash
# ESOF401 Step f - small, sequential traffic generator for ClassBridge.
# Needs: bash, curl, sed, tr (no jq). Nothing is installed; one private temp file is used.
#
# Credentials (an existing SUPERADMIN account): either set the environment
# variables CB_TRAFFIC_USERNAME and CB_TRAFFIC_PASSWORD for this process only,
# or leave them unset and the script asks (password is typed silently).
#
# Usage: bash scripts/generate-traffic.sh [BASE_URL] [ROUNDS] [DELAY_SECONDS] [FAILED_LOGINS]
#   defaults: http://localhost:8080  6 (1-100)  20 (0-300)  3 (0-10)
#   6 rounds = 5 delays = 100 s plus request time. Run it with "bash ..." (no chmod needed).
# Plain http:// is accepted only for localhost, 127.0.0.1 and [::1]; other hosts need https://.

if [ "$#" -gt 4 ]; then echo "Too many arguments. Usage: bash $0 [BASE_URL] [ROUNDS] [DELAY_SECONDS] [FAILED_LOGINS]" >&2; exit 2; fi

BASE_URL="${1:-http://localhost:8080}"
BASE_URL="${BASE_URL%/}"

# check_int NAME VALUE MIN MAX -> prints the number without leading zeros, or exits.
# At most 3 digits are accepted, so the arithmetic can never overflow.
check_int() {
  case "$2" in ""|*[!0-9]*) echo "$1 must be a whole number." >&2; exit 2;; esac
  [ "${#2}" -le 3 ] || { echo "$1 is out of range ($3-$4)." >&2; exit 2; }
  local n=$((10#$2))
  { [ "$n" -ge "$3" ] && [ "$n" -le "$4" ]; } || { echo "$1 is out of range ($3-$4)." >&2; exit 2; }
  echo "$n"
}
ROUNDS="$(check_int ROUNDS "${2:-6}" 1 100)" || exit 2
DELAY="$(check_int DELAY_SECONDS "${3:-20}" 0 300)" || exit 2
FAILED_LOGINS="$(check_int FAILED_LOGINS "${4:-3}" 0 10)" || exit 2

# Credentials must not travel over plain http to a remote host.
if ! printf '%s' "$BASE_URL" | grep -Eq '^(https://[A-Za-z0-9.-]+(:[0-9]+)?|http://(localhost|127\.0\.0\.1|\[::1\])(:[0-9]+)?)$'; then
  echo "BASE_URL must be https://host[:port], or http:// to localhost/127.0.0.1/[::1] only." >&2; exit 2
fi

OK=0; NEG=0; BAD=0; STATUS=000; RC=0; LOGIN_JSON=""
BODY_FILE="$(umask 077; mktemp)" || { echo "Cannot create a temporary file." >&2; exit 1; }
chmod 600 "$BODY_FILE" 2>/dev/null
trap 'rm -f "$BODY_FILE"; unset CB_TRAFFIC_PASSWORD LOGIN_JSON TOKEN' EXIT

# --- credentials -------------------------------------------------------------
if [ -z "${CB_TRAFFIC_USERNAME:-}" ]; then read -r -p "Username: " CB_TRAFFIC_USERNAME; fi
if [ -z "${CB_TRAFFIC_PASSWORD:-}" ]; then read -r -s -p "Password (hidden): " CB_TRAFFIC_PASSWORD; echo; fi
if [ -z "$CB_TRAFFIC_USERNAME" ] || [ -z "$CB_TRAFFIC_PASSWORD" ]; then
  echo "Username and password are required." >&2; exit 2
fi
# Control characters (tab, newline, ...) would need more JSON escapes: reject them (value not printed).
case "$CB_TRAFFIC_USERNAME$CB_TRAFFIC_PASSWORD" in
  *[[:cntrl:]]*) echo "Username/password contain control characters, which this script does not support." >&2; exit 2;;
esac

# Escape backslash and double quote so a value is safe inside a JSON string.
json_escape() { printf '%s' "$1" | sed 's/\\/\\\\/g; s/"/\\"/g'; }

LOGIN_JSON="{\"username\":\"$(json_escape "$CB_TRAFFIC_USERNAME")\",\"password\":\"$(json_escape "$CB_TRAFFIC_PASSWORD")\"}"
unset CB_TRAFFIC_PASSWORD CB_TRAFFIC_USERNAME

# call METHOD PATH [TOKEN] [JSON_BODY]
# Sets STATUS and RC (curl exit code). STATUS is forced to 000 if curl failed, even if it
# printed 200, so an incomplete transfer is never a success. Token and body go to curl
# through stdin (-H @-, -d @-), never through argv. -g stops curl treating [::1] as a glob.
call() {
  local method="$1" path="$2" token="${3:-}" body="${4:-}"
  if [ -n "$body" ]; then
    STATUS="$(printf '%s' "$body" | curl -sS -g --max-time 15 -o "$BODY_FILE" -w '%{http_code}' \
      -X "$method" -H 'Content-Type: application/json' -d @- "$BASE_URL$path" 2>/dev/null)"; RC=$?
  elif [ -n "$token" ]; then
    STATUS="$(printf 'Authorization: Bearer %s\n' "$token" | curl -sS -g --max-time 15 -o "$BODY_FILE" -w '%{http_code}' \
      -X "$method" -H @- "$BASE_URL$path" 2>/dev/null)"; RC=$?
  else
    STATUS="$(curl -sS -g --max-time 15 -o "$BODY_FILE" -w '%{http_code}' -X "$method" "$BASE_URL$path" 2>/dev/null)"; RC=$?
  fi
  if [ "$RC" -ne 0 ] || [ -z "$STATUS" ]; then STATUS=000; fi
}

summary() {
  echo "---- Summary ----"
  echo "Successful requests      : $OK"
  echo "Expected negative (401)  : $NEG"
  echo "Unexpected errors        : $BAD"
  [ "$BAD" -eq 0 ]
}

fail() { echo "ERROR: $1" >&2; BAD=$((BAD+1)); summary >&2; exit 1; }

login() {   # sets TOKEN; aborts on any problem
  call POST /api/auth/login "" "$LOGIN_JSON"
  [ "$STATUS" = "200" ] || fail "login returned HTTP $STATUS (000 = curl error $RC). Check the account."
  TOKEN="$(tr -d '\r\n' < "$BODY_FILE" | sed -n 's/.*"accessToken"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p')"
  : > "$BODY_FILE"          # the response with the JWT is no longer needed
  [ -n "$TOKEN" ] || fail "login response has no accessToken field."
  OK=$((OK+1)); echo "  login            -> 200 OK"
}

expect() {  # expect LABEL EXPECTED_STATUS  (uses STATUS from the last call)
  if [ "$STATUS" = "$2" ]; then
    OK=$((OK+1)); echo "  $1 -> $STATUS OK"
  else
    BAD=$((BAD+1)); echo "  $1 -> $STATUS UNEXPECTED (expected $2; 000 = curl error $RC)" >&2
  fi
}

# --- 1. health check ---------------------------------------------------------
echo "Target: $BASE_URL  rounds=$ROUNDS  delay=${DELAY}s  failed-logins=$FAILED_LOGINS"
call GET /health
[ "$STATUS" = "200" ] || fail "GET /health returned HTTP $STATUS (000 = curl error $RC). Is the stack running?"
OK=$((OK+1)); echo "Health check OK"

# --- 2. rounds ---------------------------------------------------------------
i=1
while [ "$i" -le "$ROUNDS" ]; do
  echo "Round $i/$ROUNDS"
  login
  call GET /api/auth/user "$TOKEN";           expect "GET /api/auth/user        " 200
  call GET /api/superadmin/schools "$TOKEN";  expect "GET /api/superadmin/schools" 200
  TOKEN=""
  if [ "$i" -le "$FAILED_LOGINS" ]; then
    call POST /api/auth/login "" '{"username":"traffic-demo-nobody","password":"not-a-real-password"}'
    if [ "$STATUS" = "401" ]; then
      NEG=$((NEG+1)); echo "  failed login (fictional user) -> 401 expected"
    else
      BAD=$((BAD+1)); echo "  failed login -> $STATUS UNEXPECTED (expected 401; 000 = curl error $RC)" >&2
    fi
  fi
  if [ "$i" -lt "$ROUNDS" ]; then sleep "$DELAY"; fi
  i=$((i+1))
done

summary
