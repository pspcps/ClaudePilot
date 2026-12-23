import crypto from 'node:crypto';
import path from 'node:path';
import type { FileChangeType, FileType, SessionSurface } from '../src/types.ts';

interface ExtractedFile {
  file_path: string;
  file_name: string;
  file_type: FileType;
  change_type: FileChangeType;
}

export interface ParsedTranscript {
  claude_id: string;
  title: string;
  objective: string;
  summary: string;
  surface: SessionSurface;
  transcript_text: string;
  files: ExtractedFile[];
  decisions: Array<{ decision: string; rationale: string }>;
  tasks: Array<{ description: string }>;
  lines_parsed: number;
  git_branch: string | null;
}

export function classifyFileType(filePath: string): FileType {
  const lower = filePath.toLowerCase();
  if (/\.(sql|prisma|db|sqlite|migration)$/i.test(lower) || lower.includes('/migrations/')) {
    return 'database';
  }
  if (/\.(md|mdx|txt|rst|pdf|html)$/i.test(lower) || lower.includes('/docs/')) {
    return 'docs';
  }
  if (/\.(json|ya?ml|toml|env|ini|conf|lock)$/i.test(lower) || lower.includes('config')) {
    return 'config';
  }
  return 'source';
}

function extractTextContent(content: unknown): string {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content
      .map((part) => {
        if (typeof part === 'string') return part;
        if (part && typeof part === 'object') {
          const obj = part as Record<string, unknown>;
          if (typeof obj.text === 'string') return obj.text;
        }
        return '';
      })
      .filter(Boolean)
      .join(' ');
  }
  return '';
}

function truncateText(text: string, maxLen: number): string {
  const cleaned = text.replace(/\s+/g, ' ').trim();
  if (cleaned.length <= maxLen) return cleaned;
  return cleaned.slice(0, maxLen - 1).trimEnd() + '…';
}

export function parseJsonlTranscript(raw: string, fallbackSurface: SessionSurface = 'cli'): ParsedTranscript {
  const lines = raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  let claudeId = '';
  let gitBranch: string | null = null;
  let surface: SessionSurface = fallbackSurface;
  const userMessages: string[] = [];
  const assistantMessages: string[] = [];
  const transcriptLines: string[] = [];
  const fileMap = new Map<string, ExtractedFile>();
  const decisions: Array<{ decision: string; rationale: string }> = [];
  const tasks: Array<{ description: string }> = [];
  let parsedCount = 0;

  for (const line of lines) {
    let entry: Record<string, unknown>;
    try {
      const parsed: unknown = JSON.parse(line);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) continue;
      entry = parsed as Record<string, unknown>;
      parsedCount += 1;
    } catch {
      continue;
    }

    if (!claudeId && typeof entry.sessionId === 'string' && entry.sessionId.trim()) {
      claudeId = entry.sessionId.trim();
    } else if (!claudeId && typeof entry.session_id === 'string' && entry.session_id.trim()) {
      claudeId = entry.session_id.trim();
    }

    if (!gitBranch && typeof entry.gitBranch === 'string' && entry.gitBranch.trim()) {
      gitBranch = entry.gitBranch.trim();
    }

    if (typeof entry.surface === 'string') {
      if (entry.surface === 'cli' || entry.surface === 'desktop' || entry.surface === 'vscode') {
        surface = entry.surface;
      }
    }

    const message = (entry.message && typeof entry.message === 'object'
      ? entry.message
      : entry) as Record<string, unknown>;
    const role = typeof message.role === 'string'
      ? message.role
      : typeof entry.type === 'string'
        ? entry.type
        : '';

    const text = extractTextContent(message.content ?? entry.content ?? entry.text);

    if (role === 'user' && text) {
      userMessages.push(text);
      transcriptLines.push(`User: ${truncateText(text, 300)}`);
    } else if (role === 'assistant') {
      if (text) {
        assistantMessages.push(text);
        transcriptLines.push(`Assistant: ${truncateText(text, 300)}`);

        // Extract lightweight structured decisions & follow-up tasks
        const sentences = text.split(/(?<=[.!?])\s+/);
        for (const s of sentences) {
          const trimmed = s.trim();
          if (
            decisions.length < 5 &&
            /\b(decided to|using |chose |switched to|opted for)\b/i.test(trimmed) &&
            trimmed.length > 20 &&
            trimmed.length < 220
          ) {
            decisions.push({ decision: trimmed, rationale: 'Extracted from imported JSONL transcript.' });
          }
          if (
            tasks.length < 5 &&
            /\b(TODO|next step|follow[- ]up|need to|pending)\b/i.test(trimmed) &&
            trimmed.length > 15 &&
            trimmed.length < 200
          ) {
            tasks.push({ description: trimmed.replace(/^(TODO[:\s-]*|Next step[:\s-]*)/i, '').trim() });
          }
        }
      }

      // Inspect tool_use blocks for file tracking
      if (Array.isArray(message.content)) {
        for (const part of message.content) {
          if (!part || typeof part !== 'object') continue;
          const block = part as Record<string, unknown>;
          if (block.type === 'tool_use' && block.input && typeof block.input === 'object') {
            const input = block.input as Record<string, unknown>;
            const toolName = String(block.name || '');
            const fp =
              typeof input.file_path === 'string'
                ? input.file_path
                : typeof input.path === 'string'
                  ? input.path
                  : '';
            if (fp && fp.length < 260) {
              let changeType: FileChangeType = 'analyzed';
              if (/write|create/i.test(toolName)) changeType = 'created';
              else if (/edit|patch|replace/i.test(toolName)) changeType = 'modified';
              fileMap.set(fp, {
                file_path: fp,
                file_name: path.basename(fp) || fp,
                file_type: classifyFileType(fp),
                change_type: changeType,
              });
            }
          }
        }
      }
    }
  }

  if (!claudeId) {
    claudeId = crypto.randomUUID();
  }

  const objective = userMessages[0]
    ? truncateText(userMessages[0], 240)
    : 'Imported Claude Code session transcript';
  const title = userMessages[0]
    ? truncateText(userMessages[0].replace(/^(please|can you|help me)\s+/i, ''), 64)
    : `Imported Session ${claudeId.slice(0, 8)}`;
  const lastAssistant = assistantMessages[assistantMessages.length - 1] ?? '';
  const summary = lastAssistant
    ? truncateText(lastAssistant, 260)
    : `Parsed ${parsedCount} JSONL records with ${fileMap.size} tracked file references.`;

  return {
    claude_id: claudeId,
    title,
    objective,
    summary,
    surface,
    transcript_text: transcriptLines.join('\n').slice(0, 12000),
    files: Array.from(fileMap.values()),
    decisions,
    tasks,
    lines_parsed: parsedCount,
    git_branch: gitBranch,
  };
}
