#!/bin/sh
# Prepare the ERP test checkout and Zyqentra config, then start the Gateway.
set -eu

# OpenClaw's security audit wants the state directory private to the gateway user.
mkdir -p "${OPENCLAW_STATE_DIR:-/home/node/.openclaw}" && chmod 700 "${OPENCLAW_STATE_DIR:-/home/node/.openclaw}"

# A recreated or restarted container cannot prove that the previous Gateway run stopped, so
# OpenClaw keeps that run's state lock and refuses to start. This service runs exactly one
# Gateway per state volume and nothing else runs in this fresh container yet, so a recorded
# holder can only be a previous run: recover it with OpenClaw's inspect-then-confirm flow
# (which still refuses a holder it can verify is alive).
LOCK="$(/usr/local/bin/openclaw-cli gateway recover-lock --json 2>/dev/null || true)"
FINGERPRINT="$(printf '%s' "$LOCK" | node -e 'let s="";process.stdin.on("data",(d)=>{s+=d}).on("end",()=>{try{const j=JSON.parse(s.slice(s.indexOf("{")));if(j.present&&j.confirmation)process.stdout.write(String(j.confirmation))}catch{}})')"
if [ -n "$FINGERPRINT" ]; then
  echo "Recovering the Gateway state lock left by a previous container run."
  /usr/local/bin/openclaw-cli gateway recover-lock --confirm "$FINGERPRINT" || echo "Lock recovery was refused; see the message above." >&2
fi

ERP="${ZYQENTRA_QA_CHECKOUT:-/srv/zyora-erp}"
# Git reads the token from the environment at fetch time; it is never written to disk.
HELPER='!f() { echo username=x-access-token; echo "password=${ZYQENTRA_GITHUB_TOKEN}"; }; f'

if [ ! -d "$ERP/.git" ]; then
  if [ -n "${ZYQENTRA_GITHUB_TOKEN:-}" ]; then
    git -c credential.helper="$HELPER" clone --quiet https://github.com/dihaxn/Zyora-erp.git "$ERP"
    git -C "$ERP" config credential.helper "$HELPER"
  else
    echo "ZYQENTRA_GITHUB_TOKEN is not set: skipping the Zyora-erp checkout (zyqentra_run_checks will be unavailable)." >&2
  fi
fi

if [ -d "$ERP/.git" ]; then export ZYQENTRA_QA_CHECKOUT="$ERP"; else unset ZYQENTRA_QA_CHECKOUT; fi
ZYQENTRA_ROOT=/opt/zyqentra OPENCLAW_BIN=/usr/local/bin/openclaw-cli node /opt/zyqentra/scripts/setup-gateway.mjs

# Register the team's routines once the Gateway answers (idempotent; waits on its own).
if [ "${ZYQENTRA_SCHEDULES:-on}" != "off" ]; then
  OPENCLAW_BIN=/usr/local/bin/openclaw-cli node /opt/zyqentra/scripts/team-schedules.mjs &
fi

exec node /app/dist/index.js gateway --bind "${OPENCLAW_GATEWAY_BIND:-lan}" --port 18789
