#!/usr/bin/env node
// One-command local setup script for ClaudePilot.
// 1. Copies scripts/hook-forward.mjs -> ~/.claudepilot/hook-forward.mjs
// 2. Saves configured server URL to ~/.claudepilot/config.json
// 3. Safely merges ClaudePilot hooks into ~/.claude/settings.json (preserving existing settings & hooks)

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const home = os.homedir();
const claudeDir = path.join(home, '.claude');
const settingsPath = path.join(claudeDir, 'settings.json');
const pilotDir = path.join(home, '.claudepilot');
const configPath = path.join(pilotDir, 'config.json');
const forwarderSrc = path.join(__dirname, 'hook-forward.mjs');
const forwarderDest = path.join(pilotDir, 'hook-forward.mjs');

const portArg = process.argv[2] || process.env.PORT || '12345';
const portNum = Number(portArg);
if (!Number.isInteger(portNum) || portNum < 1 || portNum > 65535) {
  console.error(`Invalid port "${portArg}". TCP ports must be between 1 and 65535.`);
  process.exit(1);
}
const targetUrl = (process.env.CLAUDEPILOT_URL || `http://127.0.0.1:${portNum}`).replace(/\/+$/, '');

const HOOK_EVENTS = [
  'SessionStart',
  'UserPromptSubmit',
  'PostToolUse',
  'Notification',
  'Stop',
  'SessionEnd',
];

fs.mkdirSync(pilotDir, { recursive: true });
fs.mkdirSync(claudeDir, { recursive: true });

if (!fs.existsSync(forwarderSrc)) {
  console.error(`Missing source script: ${forwarderSrc}`);
  process.exit(1);
}

fs.copyFileSync(forwarderSrc, forwarderDest);
try {
  fs.chmodSync(forwarderDest, 0o755);
} catch {
  // Ignore chmod errors on Windows
}

fs.writeFileSync(configPath, JSON.stringify({ url: targetUrl }, null, 2) + '\n', 'utf8');

let settings = {};
let changedSettings = false;
if (fs.existsSync(settingsPath)) {
  const raw = fs.readFileSync(settingsPath, 'utf8');
  try {
    settings = raw.trim() ? JSON.parse(raw) : {};
  } catch (err) {
    console.error(`Could not parse ${settingsPath} as JSON. Aborting without changes.`);
    console.error(err instanceof Error ? err.message : String(err));
    process.exit(1);
  }
}

if (!settings.hooks || typeof settings.hooks !== 'object') {
  settings.hooks = {};
}

const commandFor = (event) => `node "${forwarderDest}" ${event}`;

for (const event of HOOK_EVENTS) {
  const cmd = commandFor(event);
  const existingEntries = Array.isArray(settings.hooks[event]) ? settings.hooks[event] : [];

  const alreadyInstalled = existingEntries.some((entry) => {
    if (!entry || typeof entry !== 'object') return false;
    if (typeof entry.command === 'string' && entry.command.includes('hook-forward.mjs')) return true;
    if (Array.isArray(entry.hooks)) {
      return entry.hooks.some(
        (h) => h && typeof h.command === 'string' && h.command.includes('hook-forward.mjs')
      );
    }
    return false;
  });

  if (!alreadyInstalled) {
    existingEntries.push({
      hooks: [
        {
          type: 'command',
          command: cmd,
        },
      ],
    });
    changedSettings = true;
  }
  settings.hooks[event] = existingEntries;
}

if (changedSettings) {
  if (fs.existsSync(settingsPath)) {
    const backupPath = `${settingsPath}.bak-${Date.now()}`;
    fs.copyFileSync(settingsPath, backupPath);
    console.log(`Backed up existing settings to ${backupPath}`);
  }
  fs.writeFileSync(settingsPath, JSON.stringify(settings, null, 2) + '\n', 'utf8');
}

console.log('ClaudePilot local hooks ready.');
console.log(`  Forwarder: ${forwarderDest}`);
console.log(`  Target:    ${targetUrl}/api/hooks/event`);
console.log(`  Settings:  ${settingsPath}${changedSettings ? ' (updated)' : ' (already configured)'}`);
