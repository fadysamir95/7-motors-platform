#!/usr/bin/env node
/**
 * npm run dev:lan: starts the API and the website so a phone on the same Wi-Fi can open them.
 *
 * It finds this computer's Wi-Fi/LAN address, points the website at the API on that address, lets the API accept
 * requests from that website address, and prints the link to open on the phone. Nothing is written to disk and
 * .env is never changed: everything is passed to the two processes as environment variables.
 *
 * Optional environment variables: LAN_HOST (use this address instead of detecting one), WEB_PORT (3000), API_PORT (3001).
 */
import { spawn, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { connect } from 'node:net';
import { networkInterfaces } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const WEB_PORT = Number(process.env.WEB_PORT) || 3000;
const API_PORT = Number(process.env.API_PORT) || 3001;

// Same rules as apps/api/src/config/env.validation.ts.
const placeholder = /change[-_ ]?me|dev[-_ ]?secret|replace[-_ ]?with|your[-_ ]?secret|example|password|secret123/i;
const validSecret = (s) => typeof s === 'string' && s.length >= 32 && !placeholder.test(s);

/** The address a phone on the same network can reach: a private IPv4 on a real adapter, not WSL/Docker/VM ones. */
function findLanAddress() {
  const virtual = /vethernet|wsl|hyper-v|virtualbox|vmware|vbox|docker|loopback|bluetooth|tailscale|zerotier/i;
  const private4 = /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/;
  const found = [];
  for (const [name, list] of Object.entries(networkInterfaces())) {
    if (virtual.test(name)) continue;
    for (const a of list ?? []) if (a.family === 'IPv4' && !a.internal && private4.test(a.address)) found.push({ name, address: a.address });
  }
  // Prefer 192.168.x.x (home and office routers) when there are several.
  found.sort((a, b) => Number(b.address.startsWith('192.168.')) - Number(a.address.startsWith('192.168.')));
  return found[0] ?? null;
}

/** The secret in apps/api/.env, read without printing it. */
function secretFromEnvFile() {
  const file = join(root, 'apps', 'api', '.env');
  if (!existsSync(file)) return undefined;
  const line = readFileSync(file, 'utf8').split(/\r?\n/).find((l) => /^\s*JWT_SECRET\s*=/.test(l));
  return line?.slice(line.indexOf('=') + 1).trim().replace(/^["']|["']$/g, '');
}

// A port counts as taken if something answers on it. (Trying to listen is not reliable on Windows: it can succeed
// even when another server already holds the port.)
const answers = (host, port) =>
  new Promise((resolve) => {
    const socket = connect({ host, port, timeout: 800 });
    socket.once('connect', () => (socket.destroy(), resolve(true)));
    socket.once('timeout', () => (socket.destroy(), resolve(false)));
    socket.once('error', () => resolve(false));
  });
const portFree = async (port) => !(await answers('127.0.0.1', port)) && !(await answers('::1', port));

function stop(child) {
  if (!child.pid || child.exitCode !== null) return;
  if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
  else child.kill('SIGTERM');
}

const lan = process.env.LAN_HOST ? { name: 'LAN_HOST', address: process.env.LAN_HOST } : findLanAddress();
if (!lan) {
  console.error('Could not find a Wi-Fi/LAN address. Connect to a network, or set LAN_HOST=<this computer\'s address>.');
  process.exit(1);
}

for (const [label, port] of [['website', WEB_PORT], ['API', API_PORT]]) {
  if (!(await portFree(port))) {
    console.error(`Port ${port} (${label}) is already in use. Stop the other dev server first (or set ${label === 'API' ? 'API_PORT' : 'WEB_PORT'}).`);
    process.exit(1);
  }
}

const webUrl = `http://${lan.address}:${WEB_PORT}`;
const apiUrl = `http://${lan.address}:${API_PORT}`;

// The API will not start without a valid JWT_SECRET. Use the one in apps/api/.env; if it is missing or still a
// placeholder, make a temporary one for this run (sign-ins end when the script stops).
const fromFile = process.env.JWT_SECRET ?? secretFromEnvFile();
const temporarySecret = !validSecret(fromFile);
const secret = temporarySecret ? randomBytes(48).toString('hex') : fromFile;

const children = [];
function run(label, args, env) {
  const child = spawn('npm', args, { cwd: root, shell: true, env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
  const tag = `[${label}] `;
  for (const stream of [child.stdout, child.stderr]) {
    let pending = '';
    stream.on('data', (chunk) => {
      const lines = (pending + chunk.toString()).split(/\r?\n/);
      pending = lines.pop() ?? '';
      for (const line of lines) if (line.trim()) console.log(tag + line);
    });
  }
  child.on('exit', (code) => {
    console.log(`${tag}stopped (exit ${code})`);
    shutdown(code ?? 1);
  });
  children.push(child);
}

let closing = false;
function shutdown(code = 0) {
  if (closing) return;
  closing = true;
  children.forEach(stop);
  process.exit(code);
}
process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));

run('api', ['run', 'start:dev', '-w', 'apps/api'], { PORT: String(API_PORT), FRONTEND_URL: [webUrl, `http://localhost:${WEB_PORT}`, `http://127.0.0.1:${WEB_PORT}`].join(','), ...(temporarySecret ? { JWT_SECRET: secret } : {}) });
run('web', ['run', 'dev', '-w', 'apps/web', '--', '-p', String(WEB_PORT)], { DEV_LAN_HOST: `${lan.address},127.0.0.1`, NEXT_PUBLIC_API_URL: apiUrl, NEXT_PUBLIC_SITE_URL: webUrl, API_INTERNAL_URL: `http://localhost:${API_PORT}` });

console.log(`
  ┌──────────────────────────────────────────────────────────────
  │  Open on the phone (same Wi-Fi):   ${webUrl}
  │  On this computer:                 http://localhost:${WEB_PORT}  (or the same link as the phone)
  │  Network: ${lan.name} ${lan.address}   API: ${apiUrl}
  └──────────────────────────────────────────────────────────────
  If the phone cannot open it: set this Wi-Fi to a Private network in Windows and allow Node.js through the firewall.
${temporarySecret ? '\n  NOTE: apps/api/.env has no valid JWT_SECRET, so a temporary one is used: you will have to sign in again every time this stops.\n  To keep sign-ins, put a real one in apps/api/.env:  node -e "console.log(require(\'crypto\').randomBytes(48).toString(\'hex\'))"\n' : ''}  Press Ctrl+C to stop both.
`);
