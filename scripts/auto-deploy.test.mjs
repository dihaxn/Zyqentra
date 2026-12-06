// Runs scripts/auto-deploy.ps1 for real against a stand-in GitHub (a local HTTP server) and a
// stand-in docker (a small recorder). Uses Windows PowerShell on Windows, which is what the
// scheduled task runs, and pwsh elsewhere. Skipped where neither is installed.
import assert from 'node:assert/strict';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const win = process.platform === 'win32';
const script = fileURLToPath(new URL('./auto-deploy.ps1', import.meta.url));
const shell = [win ? 'powershell.exe' : 'pwsh', 'pwsh'].find(
  (name) => spawnSync(name, ['-NoProfile', '-Command', 'exit 0']).status === 0,
);
const tar = win ? path.join(process.env.SystemRoot, 'System32', 'tar.exe') : 'tar';
const skip = shell ? false : 'PowerShell is not installed';

const SHA_A = 'a'.repeat(40);
const SHA_B = 'b'.repeat(40);

const FAKE_DOCKER = `
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
const dir = import.meta.dirname;
const args = process.argv.slice(2);
const read = (name) => { try { return JSON.parse(readFileSync(path.join(dir, name), 'utf8')); } catch { return {}; } };
const behaviour = read('behaviour.json');
const call = { args, commit: process.env.ZYQENTRA_COMMIT || null };
let code = 0;
if (args[0] === 'info') {
  code = behaviour.infoFails ? 1 : 0;
} else if (args[0] === 'ps') {
  const wanted = args.map((arg) => /^label=zyqentra\\.commit=(.+)$/.exec(arg)).find(Boolean);
  if (wanted && read('running.json').commit === wanted[1]) console.log('c0ffee');
} else if (args[0] === 'compose') {
  const deploy = path.dirname(args[args.indexOf('-f') + 1]);
  call.env = existsSync(path.join(deploy, '.env')) ? readFileSync(path.join(deploy, '.env'), 'utf8').trim() : null;
  call.publishing = existsSync(path.join(deploy, 'publishing.env'));
  call.marker = existsSync(path.join(deploy, '..', 'marker.txt')) ? readFileSync(path.join(deploy, '..', 'marker.txt'), 'utf8').trim() : null;
  console.error('#1 building (the real docker also reports progress on stderr)');
  if (behaviour.upFails) {
    console.error('failed to solve: the build broke');
    code = 1;
  } else {
    writeFileSync(path.join(dir, 'running.json'), JSON.stringify({ commit: call.commit }));
  }
}
appendFileSync(path.join(dir, 'calls.jsonl'), JSON.stringify(call) + '\\n');
process.exit(code);
`;

// The stand-in GitHub: what main points at, the check result per commit, and the source tarballs.
const github = { sha: SHA_A, ci: {}, requests: [], tarballs: {} };
let server;
let base;

before(async () => {
  if (skip) return;
  server = createServer((request, response) => {
    github.requests.push(request.url);
    const send = (status, body) => {
      response.writeHead(status, { 'Content-Type': 'application/json' });
      response.end(JSON.stringify(body));
    };
    const url = new URL(request.url, 'http://localhost');
    let match;
    if (url.pathname === '/login') return send(200, { ok: true });
    if (url.pathname === '/repos/o/r/git/ref/heads/main') return send(200, { ref: 'refs/heads/main', object: { sha: github.sha } });
    if ((match = /^\/repos\/o\/r\/commits\/([0-9a-f]{40})\/check-runs$/.exec(url.pathname))) {
      const run = github.ci[match[1]];
      return send(200, { total_count: run ? 1 : 0, check_runs: run ? [{ name: 'verify', ...run }] : [] });
    }
    if ((match = /^\/repos\/o\/r\/git\/commits\/([0-9a-f]{40})$/.exec(url.pathname))) {
      return send(200, { sha: match[1], message: 'Make the board faster\n\nDetails.' });
    }
    if ((match = /^\/o\/r\/tar\.gz\/([0-9a-f]{40})$/.exec(url.pathname)) && github.tarballs[match[1]]) {
      response.writeHead(200, { 'Content-Type': 'application/x-gzip' });
      return response.end(readFileSync(github.tarballs[match[1]]));
    }
    return send(404, { message: 'Not Found' });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${server.address().port}`;

  // One source tarball per commit, shaped like GitHub's: a single top folder holding the repo.
  const fixtures = mkdtempSync(path.join(tmpdir(), 'zq-deploy-fixtures-'));
  for (const sha of [SHA_A, SHA_B]) {
    const top = `zyqentra-${sha}`;
    mkdirSync(path.join(fixtures, top, 'deploy'), { recursive: true });
    writeFileSync(path.join(fixtures, top, 'deploy', 'docker-compose.yml'), 'services: {}\n');
    writeFileSync(path.join(fixtures, top, 'marker.txt'), `${sha}\n`);
    execFileSync(tar, ['-czf', `${sha}.tar.gz`, top], { cwd: fixtures });
    github.tarballs[sha] = path.join(fixtures, `${sha}.tar.gz`);
  }
});

after(() => server?.close());

// A fresh PC: a Zyqentra folder with its secrets files, an auto-deploy folder, a stand-in docker.
function sandbox({ installed = true } = {}) {
  // A space in the path checks the quoting. Not on Windows: the stand-in docker is a .cmd there,
  // and cmd.exe cannot take a quoted program path together with quoted arguments.
  const root = mkdtempSync(path.join(tmpdir(), win ? 'zq-deploy-' : 'zq deploy '));
  const home = path.join(root, 'Zyqentra');
  const state = path.join(root, 'auto-deploy');
  const dockerDir = path.join(root, 'docker');
  for (const dir of [path.join(home, 'deploy'), path.join(home, 'scripts'), state, dockerDir]) mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(home, 'deploy', '.env'), 'OPENCLAW_GATEWAY_TOKEN=not-a-real-token\n');
  writeFileSync(path.join(home, 'deploy', 'publishing.env'), 'META_PAGE_ID=1\n');
  cpSync(script, path.join(home, 'scripts', 'auto-deploy.ps1'));
  writeFileSync(path.join(dockerDir, 'fake-docker.mjs'), FAKE_DOCKER);
  const docker = path.join(dockerDir, win ? 'docker.cmd' : 'docker');
  writeFileSync(docker, win
    ? `@echo off\r\n"${process.execPath}" "%~dp0fake-docker.mjs" %*\r\n`
    : `#!/bin/sh\nexec "${process.execPath}" "$(dirname "$0")/fake-docker.mjs" "$@"\n`);
  if (!win) chmodSync(docker, 0o755);
  if (installed) writeFileSync(path.join(state, 'config.json'), JSON.stringify({ homeDir: home, repo: 'o/r', branch: 'main', check: 'verify' }));

  const env = {
    ...process.env,
    ZYQENTRA_DEPLOY_STATE_DIR: state,
    ZYQENTRA_DEPLOY_REPO: 'o/r',
    ZYQENTRA_DEPLOY_API: base,
    ZYQENTRA_DEPLOY_DOWNLOAD: base,
    ZYQENTRA_DEPLOY_HEALTH_URL: `${base}/login`,
    ZYQENTRA_DEPLOY_HEALTH_SECONDS: '5',
    ZYQENTRA_DEPLOY_DOCKER: docker,
    ZYQENTRA_DEPLOY_NO_TOAST: '1',
  };
  const run = (action, { from = script, extraEnv = {} } = {}) => new Promise((resolve, reject) => {
    const args = ['-NoProfile', '-NonInteractive', ...(win ? ['-ExecutionPolicy', 'Bypass'] : []), '-File', from, action];
    const child = spawn(shell, args, { env: { ...env, ...extraEnv }, stdio: ['ignore', 'pipe', 'pipe'] });
    let output = '';
    child.stdout.on('data', (chunk) => { output += chunk; });
    child.stderr.on('data', (chunk) => { output += chunk; });
    child.on('error', reject);
    child.on('close', (code) => resolve({ code, output }));
  });
  const readJson = (file) => (existsSync(file) ? JSON.parse(readFileSync(file, 'utf8').replace(/^﻿/, '')) : {});
  return {
    root, home, state, run,
    calls: () => (existsSync(path.join(dockerDir, 'calls.jsonl'))
      ? readFileSync(path.join(dockerDir, 'calls.jsonl'), 'utf8').trim().split('\n').map((line) => JSON.parse(line))
      : []),
    ups() { return this.calls().filter((call) => call.args[0] === 'compose'); },
    behave: (behaviour) => writeFileSync(path.join(dockerDir, 'behaviour.json'), JSON.stringify(behaviour)),
    running: () => readJson(path.join(dockerDir, 'running.json')).commit ?? null,
    setRunning: (commit) => writeFileSync(path.join(dockerDir, 'running.json'), JSON.stringify({ commit })),
    stateFile: () => readJson(path.join(state, 'state.json')),
    log: () => (existsSync(path.join(state, 'auto-deploy.log')) ? readFileSync(path.join(state, 'auto-deploy.log'), 'utf8') : ''),
    cleanup: () => rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }),
  };
}

function resetGithub(sha, run) {
  github.sha = sha;
  github.ci = run ? { [sha]: run } : {};
  github.requests.length = 0;
}
const passed = { status: 'completed', conclusion: 'success' };

test('deploys the newest commit once its check has passed, and only once', { skip }, async () => {
  const pc = sandbox();
  try {
    resetGithub(SHA_A, passed);
    const first = await pc.run('run');
    assert.equal(first.code, 0, first.output + pc.log());
    assert.equal(pc.ups().length, 1, pc.log());
    const up = pc.ups()[0];
    assert.equal(up.commit, SHA_A);
    assert.equal(up.marker, SHA_A, 'builds the code of exactly that commit');
    assert.equal(up.env, 'OPENCLAW_GATEWAY_TOKEN=not-a-real-token', 'deploy/.env is copied next to the compose file');
    assert.equal(up.publishing, true);
    assert.deepEqual(up.args.slice(-3), ['up', '-d', '--build']);
    assert.equal(pc.stateFile().deployedSha, SHA_A);
    assert.match(pc.log(), /now running version aaaaaaa \(Make the board faster\)/);
    assert.match(pc.log(), /#1 building/, 'docker output on stderr lands in the log');

    const second = await pc.run('run');
    assert.equal(second.code, 0, second.output);
    assert.equal(pc.ups().length, 1, 'nothing to do when the running containers already carry the commit');
    assert.match(pc.log(), /Up to date/);
  } finally {
    pc.cleanup();
  }
});

test('waits while the check runs and never deploys a commit whose check failed', { skip }, async () => {
  const pc = sandbox();
  try {
    resetGithub(SHA_A, null);
    await pc.run('run');
    assert.match(pc.log(), /has not started yet/);

    github.ci[SHA_A] = { status: 'in_progress', conclusion: null };
    await pc.run('run');
    assert.match(pc.log(), /still running/);

    github.ci[SHA_A] = { status: 'completed', conclusion: 'failure' };
    const result = await pc.run('run');
    assert.equal(result.code, 0);
    assert.match(pc.log(), /did not pass the 'verify' check/);
    assert.equal(pc.ups().length, 0);

    const forced = await pc.run('now');
    assert.equal(pc.ups().length, 0, '"update now" does not get around a failed check either');
    assert.match(forced.output, /did not pass/);
  } finally {
    pc.cleanup();
  }
});

test('does nothing while Docker is stopped', { skip }, async () => {
  const pc = sandbox();
  try {
    resetGithub(SHA_A, passed);
    pc.behave({ infoFails: true });
    const result = await pc.run('run');
    assert.equal(result.code, 0);
    assert.equal(github.requests.length, 0);
    assert.equal(pc.ups().length, 0);
    assert.match(pc.log(), /Docker is not running/);
  } finally {
    pc.cleanup();
  }
});

test('keeps the old version when a build fails and stops retrying after three tries', { skip }, async () => {
  const pc = sandbox();
  try {
    resetGithub(SHA_A, passed);
    pc.setRunning('old-version');
    pc.behave({ upFails: true });
    for (let attempt = 1; attempt <= 3; attempt += 1) {
      const result = await pc.run('run');
      assert.equal(result.code, 1);
      assert.equal(pc.ups().length, attempt);
    }
    assert.equal(pc.running(), 'old-version');
    assert.match(pc.log(), /failed to solve: the build broke/);

    await pc.run('run');
    assert.equal(pc.ups().length, 3, 'the fourth pass leaves the broken commit alone');
    assert.match(pc.log(), /failed to start 3 times/);

    pc.behave({});
    const forced = await pc.run('now');
    assert.equal(forced.code, 0, forced.output);
    assert.equal(pc.running(), SHA_A, '"update now" tries again');
  } finally {
    pc.cleanup();
  }
});

test('follows the next push, and replaces a hand build with the GitHub version', { skip }, async () => {
  const pc = sandbox();
  try {
    resetGithub(SHA_A, passed);
    await pc.run('run');
    assert.equal(pc.running(), SHA_A);

    github.sha = SHA_B;
    github.ci[SHA_B] = passed;
    await pc.run('run');
    assert.equal(pc.ups().length, 2);
    assert.equal(pc.ups()[1].marker, SHA_B);
    assert.equal(pc.running(), SHA_B);
    assert.equal(pc.stateFile().deployedSha, SHA_B);

    pc.setRunning('local');
    await pc.run('run');
    assert.equal(pc.ups().length, 3);
    assert.equal(pc.running(), SHA_B);
  } finally {
    pc.cleanup();
  }
});

test('says so when it has not been turned on', { skip }, async () => {
  const pc = sandbox({ installed: false });
  try {
    const result = await pc.run('run');
    assert.equal(result.code, 1);
    assert.match(result.output, /not turned on yet/);
  } finally {
    pc.cleanup();
  }
});

test('turning it on registers a scheduled task and deploys; turning it off removes both', { skip: skip || (win ? false : 'the scheduled task is Windows only') }, async () => {
  const pc = sandbox({ installed: false });
  const taskName = `Zyqentra auto-deploy test ${process.pid}`;
  const extraEnv = { ZYQENTRA_DEPLOY_TASK_NAME: taskName };
  const from = path.join(pc.home, 'scripts', 'auto-deploy.ps1');
  const taskExists = () => spawnSync('schtasks', ['/query', '/tn', taskName]).status === 0;
  try {
    resetGithub(SHA_A, passed);
    const on = await pc.run('install', { from, extraEnv });
    console.log(on.output);
    assert.equal(on.code, 0, on.output);
    assert.ok(taskExists(), 'the task is registered');
    assert.ok(existsSync(path.join(pc.state, 'auto-deploy.ps1')), 'the script is copied out of the repo');
    assert.equal(pc.stateFile().deployedSha, SHA_A, 'the first check deploys straight away');
    const task = spawnSync('schtasks', ['/query', '/tn', taskName, '/xml'], { encoding: 'utf8' }).stdout;
    assert.match(task, /auto-deploy\.ps1/);
    assert.match(task, /PT5M/, 'repeats every five minutes');

    const status = await pc.run('status', { from, extraEnv });
    assert.match(status.output, /Auto-deploy: ON/);
    assert.match(status.output, /version aaaaaaa/);

    const off = await pc.run('uninstall', { from, extraEnv });
    assert.equal(off.code, 0, off.output);
    assert.ok(!taskExists(), 'the task is gone');
    assert.ok(!existsSync(path.join(pc.state, 'src')), 'the build copy, which held a copy of deploy/.env, is gone');
  } finally {
    spawnSync('schtasks', ['/delete', '/tn', taskName, '/f']);
    pc.cleanup();
  }
});
