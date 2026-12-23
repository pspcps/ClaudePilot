#!/usr/bin/env node
// Fail-open Claude Code hook forwarder for ClaudePilot.
// Reads Claude Code hook JSON from stdin and forwards it to the local server.
// Always exits 0 within 1.5s so Claude Code never blocks or stalls.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

function resolveTargetUrl() {
  if (process.env.CLAUDEPILOT_URL) {
    return process.env.CLAUDEPILOT_URL.replace(/\/+$/, '');
  }
  try {
    const configPath = path.join(os.homedir(), '.claudepilot', 'config.json');
    if (fs.existsSync(configPath)) {
      const cfg = JSON.parse(fs.readFileSync(configPath, 'utf8'));
      if (typeof cfg?.url === 'string' && cfg.url.trim()) {
        return cfg.url.trim().replace(/\/+$/, '');
      }
    }
  } catch {
    // Fall back to default URL below
  }
  return 'http://127.0.0.1:12345';
}

const eventArg = process.argv[2] || '';
const targetUrl = resolveTargetUrl();

let raw = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (chunk) => {
  raw += chunk;
});

process.stdin.on('end', async () => {
  let payload = {};
  try {
    payload = raw.trim() ? JSON.parse(raw) : {};
  } catch {
    payload = {};
  }

  const eventType = eventArg || payload.hook_event_name || 'Unknown';
  const sessionId = payload.session_id || payload.sessionId || '';

  const surface =
    payload.surface ||
    (process.env.TERM_PROGRAM === 'vscode' ? 'vscode' : 'cli');

  const normalizedPayload = {
    ...payload,
    surface,
    file:
      payload.file ||
      payload.tool_input?.file_path ||
      payload.tool_input?.path ||
      undefined,
    tool: payload.tool || payload.tool_name || undefined,
    prompt: payload.prompt || payload.message || undefined,
    exit_code:
      typeof payload.exit_code === 'number'
        ? payload.exit_code
        : typeof payload.tool_response?.exitCode === 'number'
          ? payload.tool_response.exitCode
          : undefined,
  };

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 1500);
    await fetch(`${targetUrl}/api/hooks/event`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        eventType,
        sessionId: sessionId || undefined,
        timestamp: new Date().toISOString(),
        payload: normalizedPayload,
      }),
      signal: controller.signal,
    });
    clearTimeout(timer);
  } catch {
    // Intentionally swallow errors so Claude Code stays responsive
  }
  process.exit(0);
});
