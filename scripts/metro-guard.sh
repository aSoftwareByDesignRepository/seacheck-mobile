#!/usr/bin/env bash
# metro-guard.sh — shared guard against `foreign_dev_server_on_port`.
#
# Incident 2026-10-14 (privacycheck): whistlecheck's Metro was bound to :8099;
# the privacycheck e2e script saw "a listener on the port", reused it, and the
# APK was fed whistlecheck's bundle (red-box ExpoCrypto crash). A listening
# port is NOT proof the dev server belongs to this project — verify the
# serving process before reusing or reversing to it.
#
# Source this file (functions only, safe to re-source):
#   source "$APP_ROOT/../scripts/metro-guard.sh"

# Print the cwd of the process listening on TCP port $1 (empty if unresolvable).
metro_port_owner_cwd() {
  local port="$1" pid=""
  if command -v ss >/dev/null 2>&1; then
    pid="$(ss -tlnpH "sport = :$port" 2>/dev/null | grep -oP 'pid=\K[0-9]+' | head -1)"
  fi
  if [[ -z "$pid" ]] && command -v lsof >/dev/null 2>&1; then
    pid="$(lsof -nP -iTCP:"$port" -sTCP:LISTEN -t 2>/dev/null | head -1)"
  fi
  [[ -n "$pid" ]] || return 0
  if [[ -d "/proc/$pid" ]]; then
    readlink "/proc/$pid/cwd" 2>/dev/null
  else
    lsof -a -p "$pid" -d cwd -Fn 2>/dev/null | sed -n 's/^n//p' | head -1
  fi
}

# 0 = listener on $1 is provably the project rooted at $2; 1 = foreign/unknown.
metro_port_is_ours() {
  local owner
  owner="$(metro_port_owner_cwd "$1")"
  [[ -n "$owner" && "$owner" == "$2" ]]
}

# Hard gate: call before REUSING an already-running listener as your Metro.
# Usage: assert_own_metro "$METRO_PORT" "$APP_ROOT" "APPNAME_METRO_PORT" || exit 1
assert_own_metro() {
  local port="$1" app_root="$2" hintvar="${3:-METRO_PORT}" owner
  owner="$(metro_port_owner_cwd "$port")"
  if [[ -z "$owner" || "$owner" != "$app_root" ]]; then
    printf 'ERROR: port :%s is served by a foreign dev server (%s).\n       Refusing to feed its bundle into this app — set %s to a free port.\n' \
      "$port" "${owner:-unidentifiable}" "$hintvar" >&2
    return 1
  fi
  return 0
}
