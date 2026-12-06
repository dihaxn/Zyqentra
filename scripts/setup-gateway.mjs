#!/usr/bin/env node
// Apply Zyqentra settings to an OpenClaw Gateway's config with the official CLI, and write
// each team agent's workspace files (AGENTS.md, SOUL.md) from team/.
// Usage: OPENCLAW_STATE_DIR=... ZYQENTRA_QA_CHECKOUT=/abs/path node scripts/setup-gateway.mjs
// Restart the Gateway afterwards.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PLUGIN_DIRS, TEAM, gatewayConfigEntries, teamWorkspace } from './gateway-config.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** AGENTS.md for one agent: its role, then the team rules, then the company profile. */
export function agentInstructions(teamDir, id) {
  const read = (file) => readFileSync(path.join(teamDir, file), 'utf8').trim();
  return `${[read(`agents/${id}.md`), read('TEAM.md'), read('COMPANY.md')].join('\n\n---\n\n')}\n`;
}

export function writeTeamWorkspaces({ teamDir, stateDir }) {
  for (const agent of TEAM) {
    const workspace = teamWorkspace(stateDir, agent.id);
    mkdirSync(workspace, { recursive: true });
    // Repo-owned files are rewritten every setup; the agent's memory files are left alone.
    writeFileSync(path.join(workspace, 'AGENTS.md'), agentInstructions(teamDir, agent.id));
    writeFileSync(path.join(workspace, 'SOUL.md'), `${readFileSync(path.join(teamDir, 'SOUL.md'), 'utf8').trim()}\n`);
  }
}

function main() {
  // Run the CLI through node so it also works on Windows (node_modules/.bin/openclaw is a shell shim there).
  const bin = process.env.OPENCLAW_BIN ?? path.join(root, 'node_modules', 'openclaw', 'openclaw.mjs');
  const run = (args, opts) =>
    bin.endsWith('.mjs') ? execFileSync(process.execPath, [bin, ...args], opts) : execFileSync(bin, args, opts);
  if (!existsSync(bin)) {
    console.error(`OpenClaw CLI not found at ${bin}. Run npm install first, or set OPENCLAW_BIN.`);
    process.exit(1);
  }
  const zyqentraRoot = process.env.ZYQENTRA_ROOT ?? root;
  for (const dir of PLUGIN_DIRS) {
    if (!existsSync(path.join(zyqentraRoot, dir, 'dist', 'index.js'))) {
      console.error(`${dir} is not built. Run npm run build first.`);
      process.exit(1);
    }
  }
  const stateDir = process.env.OPENCLAW_STATE_DIR ?? path.join(os.homedir(), '.openclaw');
  const contentDir = process.env.ZYQENTRA_CONTENT_DIR || path.join(zyqentraRoot, '.zyqentra-data', 'content');
  mkdirSync(contentDir, { recursive: true });

  writeTeamWorkspaces({ teamDir: path.join(zyqentraRoot, 'team'), stateDir });
  console.log(`Wrote workspaces for ${TEAM.map((agent) => agent.id).join(', ')}`);

  const entries = gatewayConfigEntries({
    root: zyqentraRoot,
    stateDir,
    contentDir,
    erpCheckout: process.env.ZYQENTRA_QA_CHECKOUT || undefined,
    model: process.env.ZYQENTRA_AGENT_MODEL || undefined,
    models: {
      plan: process.env.ZYQENTRA_PLAN_MODEL || undefined,
      work: process.env.ZYQENTRA_WORK_MODEL || undefined,
      light: process.env.ZYQENTRA_LIGHT_MODEL || undefined,
    },
    inboxModel: process.env.ZYQENTRA_INBOX_MODEL || undefined,
    seoHosts: (process.env.ZYQENTRA_SEO_HOSTS ?? '').split(',').map((host) => host.trim()).filter(Boolean),
  });
  // One validated write for the whole set (a running Gateway owns its config: the CLI routes
  // the write through it, using OPENCLAW_GATEWAY_TOKEN).
  const tmp = mkdtempSync(path.join(os.tmpdir(), 'zyqentra-config-'));
  const batchFile = path.join(tmp, 'batch.json');
  writeFileSync(batchFile, JSON.stringify(entries.map(([key, value]) => ({ path: key, value }))));
  try {
    run(['config', 'set', '--batch-file', batchFile], { stdio: ['ignore', 'ignore', 'inherit'] });
  } catch {
    console.error('Could not apply the Zyqentra config. If a Gateway is running, export OPENCLAW_GATEWAY_TOKEN and retry.');
    process.exit(1);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
  console.log(`Applied ${entries.length} settings.`);
  if (!process.env.ZYQENTRA_QA_CHECKOUT) {
    console.warn('ZYQENTRA_QA_CHECKOUT is not set: zyqentra_run_checks stays unavailable until it is.');
  }
  console.log('Done. Restart the Gateway to apply.');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
