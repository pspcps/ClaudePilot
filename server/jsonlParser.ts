import crypto from 'node:crypto';
import path from 'node:path';
import type { FileChangeType, FileType, SessionSurface } from '../src/types.ts';

interface ExtractedFile {
  file_path: string;
  file_name: string;
  file_type: FileType;
  change_type: FileChangeType;
}

export interface ParsedUsage {
  cost_usd: number;
  input_tokens: number;
  output_tokens: number;
  lines_added: number;
  lines_removed: number;
  api_duration_ms: number;
}

export interface ModelUsageBreakdown {
  model_name: string;
  input_tokens: number;
  output_tokens: number;
  cost_usd: number;
}

export interface ParsedDelegation {
  tool_use_id: string;
  subagent_type: string;
  description: string;
  dispatched_at: string;
  // Joined in from the "<usage>...</usage>" completion echo — Claude Code's
  // internal harness notification text, not a documented/versioned schema.
  // A format change there degrades to these fields staying null, never a crash.
  duration_ms: number | null;
  subagent_tokens: number | null;
  tool_uses_count: number | null;
}

export type ToolInventoryKind = 'agent' | 'skill' | 'mcp_tool';

export interface ParsedToolInventory {
  available: { agent: string[]; skill: string[]; mcp_tool: string[] };
  used: Array<{ kind: ToolInventoryKind; name: string; at: string }>;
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
  // undefined when this chunk contained no "cost-state" checkpoint — callers must
  // leave previously-stored usage columns untouched in that case, not reset them,
  // since cost-state is a cumulative running total, not a per-chunk delta.
  usage: ParsedUsage | undefined;
  modelBreakdown: ModelUsageBreakdown[];
  delegations: ParsedDelegation[];
  toolInventory: ParsedToolInventory;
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

// Claude Code injects harness/system content as synthetic "user"-role turns
// (reminders, pasted-content wrappers, command messages, task notifications, ...).
// These aren't things the human actually typed, so they must never become the
// session title/objective even when they happen to be the first "user" message.
const SYNTHETIC_USER_MESSAGE_RE =
  /^<\s*(system-reminder|command-message|command-name|command-args|pasted_content|task-notification|fork-boilerplate|ide_opened_file|ide_selection|user-prompt-submit-hook|local-command-stdout|local-command-stderr|bash-input|bash-stdout|bash-stderr|automated-background-task)\b/i;

function isSyntheticUserMessage(text: string): boolean {
  return SYNTHETIC_USER_MESSAGE_RE.test(text.trim());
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
  let usage: ParsedUsage | undefined;
  let modelBreakdown: ModelUsageBreakdown[] = [];
  const delegationMap = new Map<string, ParsedDelegation>();
  const availableAgents = new Set<string>();
  const availableSkills = new Set<string>();
  const availableMcpTools = new Set<string>();
  const usedTools: Array<{ kind: ToolInventoryKind; name: string; at: string }> = [];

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

    // "cost-state" is a cumulative running total for the whole session, not a
    // delta — so the LAST occurrence in this chunk wins, overwriting any earlier one.
    if (entry.type === 'cost-state') {
      const modelUsage = (entry.modelUsage && typeof entry.modelUsage === 'object' ? entry.modelUsage : {}) as Record<
        string,
        { inputTokens?: number; outputTokens?: number } | undefined
      >;
      let inputTokens = 0;
      let outputTokens = 0;
      for (const model of Object.values(modelUsage)) {
        inputTokens += Number(model?.inputTokens) || 0;
        outputTokens += Number(model?.outputTokens) || 0;
      }
      usage = {
        cost_usd: Number(entry.totalCostUSD) || 0,
        input_tokens: inputTokens,
        output_tokens: outputTokens,
        lines_added: Number(entry.totalLinesAdded) || 0,
        lines_removed: Number(entry.totalLinesRemoved) || 0,
        api_duration_ms: Number(entry.totalAPIDuration) || 0,
      };
      modelBreakdown = Object.entries(modelUsage).map(([modelName, m]) => ({
        model_name: modelName,
        input_tokens: Number(m?.inputTokens) || 0,
        output_tokens: Number(m?.outputTokens) || 0,
        cost_usd: Number((m as { costUSD?: number } | undefined)?.costUSD) || 0,
      }));
    }

    if (typeof entry.surface === 'string') {
      if (entry.surface === 'cli' || entry.surface === 'desktop' || entry.surface === 'vscode') {
        surface = entry.surface;
      }
    }

    // Structured attachment events — skill/agent/MCP availability, loaded once
    // per harness listing refresh rather than parsed from free-text reminders.
    try {
      const attachment = (entry.attachment && typeof entry.attachment === 'object'
        ? entry.attachment
        : null) as Record<string, unknown> | null;
      if (attachment?.type === 'agent_listing_delta' && Array.isArray(attachment.addedTypes)) {
        for (const t of attachment.addedTypes) {
          if (typeof t === 'string' && t.trim()) availableAgents.add(t.trim());
        }
      } else if (attachment?.type === 'skill_listing' && typeof attachment.content === 'string') {
        for (const skillLine of attachment.content.split(/\r?\n/)) {
          const m = /^-\s*([\w:.-]+)/.exec(skillLine.trim());
          if (m) availableSkills.add(m[1]);
        }
      } else if (attachment?.type === 'deferred_tools_delta' && Array.isArray(attachment.addedNames)) {
        for (const n of attachment.addedNames) {
          if (typeof n === 'string' && n.trim() && n.startsWith('mcp__')) {
            availableMcpTools.add(n.trim());
          }
        }
      }
    } catch {
      // Attachment shape drift — never block the rest of the parse over this.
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
          if (block.type !== 'tool_use') continue;
          const toolName = String(block.name || '');
          const toolUseId = typeof block.id === 'string' ? block.id : '';
          const timestamp = typeof entry.timestamp === 'string' ? entry.timestamp : new Date().toISOString();

          if ((toolName === 'Agent' || toolName === 'Task') && toolUseId) {
            const input = (block.input && typeof block.input === 'object' ? block.input : {}) as Record<
              string,
              unknown
            >;
            const subagentType = typeof input.subagent_type === 'string' ? input.subagent_type : 'general-purpose';
            delegationMap.set(toolUseId, {
              tool_use_id: toolUseId,
              subagent_type: subagentType,
              description: typeof input.description === 'string' ? truncateText(input.description, 200) : '',
              dispatched_at: timestamp,
              duration_ms: null,
              subagent_tokens: null,
              tool_uses_count: null,
            });
            usedTools.push({ kind: 'agent', name: subagentType, at: timestamp });
          } else if (toolName === 'Skill') {
            const input = (block.input && typeof block.input === 'object' ? block.input : {}) as Record<
              string,
              unknown
            >;
            const skillName = typeof input.skill === 'string' ? input.skill : 'Skill';
            usedTools.push({ kind: 'skill', name: skillName, at: timestamp });
          } else if (toolName.startsWith('mcp__')) {
            usedTools.push({ kind: 'mcp_tool', name: toolName, at: timestamp });
          }

          if (block.input && typeof block.input === 'object') {
            const input = block.input as Record<string, unknown>;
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

  const realUserMessages = userMessages.filter((m) => !isSyntheticUserMessage(m));
  const firstRealUserMessage = realUserMessages[0];
  const objective = firstRealUserMessage
    ? truncateText(firstRealUserMessage, 240)
    : 'Imported Claude Code session transcript';
  const title = firstRealUserMessage
    ? truncateText(firstRealUserMessage.replace(/^(please|can you|help me)\s+/i, ''), 64)
    : `Imported Session ${claudeId.slice(0, 8)}`;
  const lastAssistant = assistantMessages[assistantMessages.length - 1] ?? '';
  const summary = lastAssistant
    ? truncateText(lastAssistant, 260)
    : `Parsed ${parsedCount} JSONL records with ${fileMap.size} tracked file references.`;

  // Second pass: join each dispatch to its completion "<usage>" echo by tool-use-id.
  // This is Claude Code's internal task-notification text, not a documented schema —
  // regex, bounded, and wrapped so a format change just leaves duration/tokens null.
  try {
    const completionRe =
      /<tool-use-id>([^<]+)<\/tool-use-id>[\s\S]{0,20000}?<usage><subagent_tokens>(\d+)<\/subagent_tokens><tool_uses>(\d+)<\/tool_uses><duration_ms>(\d+)<\/duration_ms><\/usage>/g;
    let m: RegExpExecArray | null;
    while ((m = completionRe.exec(raw)) !== null) {
      const delegation = delegationMap.get(m[1].trim());
      if (delegation) {
        delegation.subagent_tokens = Number(m[2]) || null;
        delegation.tool_uses_count = Number(m[3]) || null;
        delegation.duration_ms = Number(m[4]) || null;
      }
    }
  } catch {
    // Dispatches still get returned below with null duration/tokens.
  }

  const toolInventory: ParsedToolInventory = {
    available: {
      agent: Array.from(availableAgents),
      skill: Array.from(availableSkills),
      mcp_tool: Array.from(availableMcpTools),
    },
    used: usedTools,
  };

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
    usage,
    modelBreakdown,
    delegations: Array.from(delegationMap.values()),
    toolInventory,
  };
}
