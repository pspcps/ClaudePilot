import type {
  FileChangeType,
  FileType,
  ProjectStatus,
  SessionStatus,
  SessionSurface,
} from '../src/types.ts';

export interface SeedProject {
  id: string;
  name: string;
  root_path: string;
  status: ProjectStatus;
  architecture: string;
  createdOffsetHours: number;
}

export interface SeedSession {
  id: string;
  claude_id: string;
  project_id: string;
  surface: SessionSurface;
  title: string;
  status: SessionStatus;
  objective: string;
  summary: string;
  transcript_path: string;
  transcript_text: string;
  git_branch: string;
  git_commit: string;
  git_diff_stat: string;
  git_diff_preview: string;
  error_message: string | null;
  lastEventOffsetMins: number;
  createdOffsetHours: number;
  decisions: Array<{ decision: string; rationale: string }>;
  files: Array<{
    file_path: string;
    file_name: string;
    file_type: FileType;
    change_type: FileChangeType;
  }>;
  tasks: Array<{ description: string; is_done: number }>;
  events: Array<{ event_type: string; payload: Record<string, unknown>; offsetMins: number }>;
}

export const SEED_PROJECTS: SeedProject[] = [
  {
    id: 'osm-geocoding',
    name: 'OSM Reverse Geocoding',
    root_path: '~/dev/services/osm',
    status: 'active',
    architecture:
      'High-throughput reverse geocoding pipeline backed by Redis geospatial cells and atomic Lua polygon containment scripts. Geohash prefix sharding keeps P95 latency under 8ms without PostGIS round-trips on the hot path.',
    createdOffsetHours: 168,
  },
  {
    id: 'claudepilot-core',
    name: 'ClaudePilot Core',
    root_path: '~/dev/claudepilot',
    status: 'in_progress',
    architecture:
      'Local-first command center binding strictly to 127.0.0.1. Read-only JSONL transcript indexer feeds SQLite 3.45+ (WAL + FTS5) while fail-open hook forwarders stream Claude Code lifecycle events.',
    createdOffsetHours: 96,
  },
  {
    id: 'ledger-api',
    name: 'Payment Ledger API',
    root_path: '~/dev/services/ledger',
    status: 'in_progress',
    architecture:
      'Double-entry append-only ledger service using idempotency keys, serializable PostgreSQL transactions for settlement batches, and signed webhook delivery queues.',
    createdOffsetHours: 240,
  },
  {
    id: 'design-cli',
    name: 'Token Sync CLI',
    root_path: '~/dev/packages/token-sync',
    status: 'research',
    architecture:
      'Zero-dependency CLI compiler that converts W3C design tokens into CSS custom properties, Tailwind v4 @theme blocks, and SwiftUI asset catalogs.',
    createdOffsetHours: 120,
  },
];

export const SEED_SESSIONS: SeedSession[] = [
  {
    id: 'OSM-01',
    claude_id: '8f3c12a4-5b91-4e7d-9a02-71c8e4d90b12',
    project_id: 'osm-geocoding',
    surface: 'cli',
    title: 'Redis Lua Benchmark Analysis',
    status: 'completed',
    objective: 'Replace multi-hop PostGIS reverse lookup with atomic Redis Lua execution and benchmark throughput.',
    summary: 'Achieved 640 RPS (6.8ms P95) using atomic Lua lookup against prefix-bucketed Redis cell keys.',
    transcript_path: '~/.claude/projects/-Users-dev-services-osm/8f3c12a4-5b91-4e7d-9a02-71c8e4d90b12.jsonl',
    transcript_text: [
      'User: Benchmark reverse geocoding with Redis Lua scripts vs PostGIS point-in-polygon.',
      'Assistant: Inspected services/osm/lua/redis-lookup.lua and built a sustained load harness in benchmark.ts.',
      'Assistant: Compact key structure geo:{prefix}:{cell} cut memory footprint by 41% compared to full geohash members.',
      'Assistant: Executing ray-casting polygon containment directly inside Lua eliminated 3 network RTTs per request.',
      'Result: 640 RPS sustained, P50 3.1ms, P95 6.8ms, P99 11.4ms across 100k sampled European coordinates.',
    ].join('\n'),
    git_branch: 'feat/redis-lua-lookup',
    git_commit: 'a41e90c',
    git_diff_stat: '3 files changed, 284 insertions(+), 42 deletions(-)',
    git_diff_preview: [
      '--- a/services/osm/lua/redis-lookup.lua',
      '+++ b/services/osm/lua/redis-lookup.lua',
      '@@ -12,6 +12,18 @@ local prefix = ARGV[1]',
      '+local cell_key = "geo:" .. prefix .. ":" .. ARGV[2]',
      '+local candidates = redis.call("SMEMBERS", cell_key)',
      '+for _, id in ipairs(candidates) do',
      '+  if point_in_poly(lat, lng, id) then',
      '+    return id',
      '+  end',
      '+end',
    ].join('\n'),
    error_message: null,
    lastEventOffsetMins: 320,
    createdOffsetHours: 92,
    decisions: [
      {
        decision: 'Use compact Redis key structure (`geo:{prefix}:{cell}`).',
        rationale: 'Reduces keyspace overhead by 41% and improves L1 hash bucket locality during SMEMBERS scans.',
      },
      {
        decision: 'Execute polygon containment check inside Lua to eliminate network RTT.',
        rationale: 'Avoids transferring candidate polygon vertices to Node.js workers on every coordinate query.',
      },
    ],
    files: [
      {
        file_path: 'services/osm/scripts/benchmark.ts',
        file_name: 'benchmark.ts',
        file_type: 'source',
        change_type: 'created',
      },
      {
        file_path: 'services/osm/lua/redis-lookup.lua',
        file_name: 'redis-lookup.lua',
        file_type: 'source',
        change_type: 'modified',
      },
      {
        file_path: 'services/osm/docs/architecture.md',
        file_name: 'architecture.md',
        file_type: 'docs',
        change_type: 'modified',
      },
    ],
    tasks: [
      {
        description: 'Validate performance under 800 RPS sustained load with warm cluster replicas.',
        is_done: 0,
      },
      {
        description: 'Capture baseline PostGIS latency histogram for comparison.',
        is_done: 1,
      },
    ],
    events: [
      { event_type: 'SessionStart', payload: { surface: 'cli', cwd: '~/dev/services/osm' }, offsetMins: 380 },
      { event_type: 'PostToolUse', payload: { tool: 'Write', file: 'services/osm/scripts/benchmark.ts' }, offsetMins: 350 },
      { event_type: 'Stop', payload: { reason: 'turn_complete', rps: 640 }, offsetMins: 325 },
      { event_type: 'SessionEnd', payload: { wrapped_up: true }, offsetMins: 320 },
    ],
  },
  {
    id: 'OSM-02',
    claude_id: '3d9b41e2-1a7c-4f20-8e53-92b7f1c40a88',
    project_id: 'osm-geocoding',
    surface: 'vscode',
    title: 'Japan & UK Border Polygon Sharding',
    status: 'waiting_for_input',
    objective: 'Import admin_level=4 boundaries for Japan and UK without stalling Redis primary writes.',
    summary: 'Chunked pipeline loader ready; paused awaiting confirmation on coastal simplification tolerance (15m vs 25m).',
    transcript_path: '~/.claude/projects/-Users-dev-services-osm/3d9b41e2-1a7c-4f20-8e53-92b7f1c40a88.jsonl',
    transcript_text: [
      'User: Prepare multi-country boundary ingestion for Japan and UK admin regions.',
      'Assistant: Built streaming PBF-to-Redis chunk loader with pipeline batches of 500 cells.',
      'Assistant: High-resolution coastline islands inflate cell cardinality 4.2x.',
      'Assistant: Question — should we apply Douglas-Peucker simplification at 15m (better accuracy) or 25m (32% less RAM)?',
    ].join('\n'),
    git_branch: 'feat/multi-country-ingest',
    git_commit: 'e7821b4',
    git_diff_stat: '2 files changed, 196 insertions(+), 11 deletions(-)',
    git_diff_preview: [
      '--- /dev/null',
      '+++ b/services/osm/scripts/ingest-boundaries.ts',
      '@@ -0,0 +1,24 @@',
      '+export const BATCH_SIZE = 500;',
      '+export const SIMPLIFY_TOLERANCE_METERS = 15;',
      '+export async function flushCellBatch(pipe: Pipeline, cells: CellEntry[]) {',
      '+  for (const c of cells) pipe.sadd(`geo:${c.prefix}:${c.id}`, c.polyId);',
      '+  await pipe.exec();',
      '+}',
    ].join('\n'),
    error_message: null,
    lastEventOffsetMins: 4,
    createdOffsetHours: 14,
    decisions: [
      {
        decision: 'Stream PBF boundary imports in 500-cell Redis pipeline batches.',
        rationale: 'Prevents event loop blocking and keeps replica lag below 50ms during regional reloads.',
      },
    ],
    files: [
      {
        file_path: 'services/osm/scripts/ingest-boundaries.ts',
        file_name: 'ingest-boundaries.ts',
        file_type: 'source',
        change_type: 'created',
      },
      {
        file_path: 'services/osm/config/regions.json',
        file_name: 'regions.json',
        file_type: 'config',
        change_type: 'modified',
      },
    ],
    tasks: [
      {
        description: 'Confirm coastal simplification tolerance (15m vs 25m) and run dry-run import.',
        is_done: 0,
      },
      {
        description: 'Add cross-border fallback test cases for Northern Ireland and Gibraltar.',
        is_done: 0,
      },
    ],
    events: [
      { event_type: 'SessionStart', payload: { surface: 'vscode' }, offsetMins: 48 },
      { event_type: 'PostToolUse', payload: { tool: 'Write', file: 'services/osm/scripts/ingest-boundaries.ts' }, offsetMins: 16 },
      { event_type: 'Notification', payload: { kind: 'input_required', prompt: 'Choose 15m or 25m tolerance' }, offsetMins: 4 },
    ],
  },
  {
    id: 'CP-01',
    claude_id: '7c2e9f11-4d8a-41b3-90e5-18a4c6b22f01',
    project_id: 'claudepilot-core',
    surface: 'desktop',
    title: 'SQLite FTS5 Schema & Prefix Tokenizer',
    status: 'working',
    objective: 'Implement WAL-mode SQLite schema with FTS5 contentless indexing for sub-100ms session search.',
    summary: 'Schema migration and FTS5 prefix sanitizer verified on 1,000 synthetic transcripts with 4.2ms median query latency.',
    transcript_path: '~/.claude/projects/-Users-dev-claudepilot/7c2e9f11-4d8a-41b3-90e5-18a4c6b22f01.jsonl',
    transcript_text: [
      'User: Design schema.sql for local-first session storage with SQLite FTS5 search.',
      'Assistant: Enabled PRAGMA journal_mode = WAL and foreign_keys = ON.',
      'Assistant: Created sessions_fts virtual table indexing title, objective, summary, decisions_text, files_text, transcript_text.',
      'Assistant: Added query sanitizer to escape colons and braces in code paths like geo:{prefix}:{cell}.',
      'Assistant: Running final latency check against 1,000 indexed records...',
    ].join('\n'),
    git_branch: 'feat/sqlite-fts5-engine',
    git_commit: '9b44f12',
    git_diff_stat: '2 files changed, 172 insertions(+), 8 deletions(-)',
    git_diff_preview: [
      '--- /dev/null',
      '+++ b/claudepilot/sql/schema.sql',
      '@@ -0,0 +1,12 @@',
      '+PRAGMA journal_mode = WAL;',
      '+PRAGMA foreign_keys = ON;',
      '+CREATE VIRTUAL TABLE sessions_fts USING fts5(',
      '+  session_id UNINDEXED, title, objective, summary,',
      '+  decisions_text, files_text, transcript_text',
      '+);',
    ].join('\n'),
    error_message: null,
    lastEventOffsetMins: 1,
    createdOffsetHours: 18,
    decisions: [
      {
        decision: 'Use SQLite WAL mode with strict foreign keys enabled.',
        rationale: 'Allows concurrent dashboard reads while hook ingestion appends events without lock contention.',
      },
      {
        decision: 'Sanitize FTS5 MATCH queries into quoted prefix tokens.',
        rationale: 'Prevents syntax errors when developers search file paths, braces, or error codes.',
      },
    ],
    files: [
      {
        file_path: 'claudepilot/sql/schema.sql',
        file_name: 'schema.sql',
        file_type: 'database',
        change_type: 'created',
      },
      {
        file_path: 'claudepilot/src/search/fts.ts',
        file_name: 'fts.ts',
        file_type: 'source',
        change_type: 'modified',
      },
    ],
    tasks: [
      {
        description: 'Verify incremental byte-offset JSONL tailing avoids full transcript re-reads.',
        is_done: 0,
      },
    ],
    events: [
      { event_type: 'SessionStart', payload: { surface: 'desktop' }, offsetMins: 42 },
      { event_type: 'UserPromptSubmit', payload: { prompt: 'Benchmark FTS5 query sanitizer' }, offsetMins: 9 },
      { event_type: 'PostToolUse', payload: { tool: 'Bash', cmd: 'node --test fts.test.ts' }, offsetMins: 1 },
    ],
  },
  {
    id: 'CP-02',
    claude_id: '5e81d0a7-92f4-4c6e-a119-63b2d8e5f4c0',
    project_id: 'claudepilot-core',
    surface: 'cli',
    title: 'Fail-Open Hook Forwarder Script',
    status: 'idle_stopped',
    objective: 'Build ~/.claudepilot/hook-forward.mjs so Claude Code never stalls if the local server is stopped.',
    summary: 'Turn finished: wrote AbortController 1500ms timeout forwarder exiting 0 on network errors. Ready for end-to-end verification.',
    transcript_path: '~/.claude/projects/-Users-dev-claudepilot/5e81d0a7-92f4-4c6e-a119-63b2d8e5f4c0.jsonl',
    transcript_text: [
      'User: Create the fail-open hook forwarder script for ~/.claude/settings.json.',
      'Assistant: Implemented ~/.claudepilot/hook-forward.mjs reading stdin JSON and posting to 127.0.0.1:4310/api/hooks/event.',
      'Assistant: Wrapped fetch in try/catch with 1500ms AbortController timeout so errors are swallowed and exit code is always 0.',
      'Assistant: Updated hooks documentation with all 6 lifecycle events.',
    ].join('\n'),
    git_branch: 'feat/hook-forwarder',
    git_commit: 'c12d0a8',
    git_diff_stat: '2 files changed, 88 insertions(+), 0 deletions(-)',
    git_diff_preview: [
      '--- /dev/null',
      '+++ b/claudepilot/scripts/hook-forward.mjs',
      '+const controller = new AbortController();',
      '+const timer = setTimeout(() => controller.abort(), 1500);',
      '+try { await fetch("http://127.0.0.1:4310/api/hooks/event", ...); }',
      '+catch { /* Fail open so Claude never stalls */ }',
      '+process.exit(0);',
    ].join('\n'),
    error_message: null,
    lastEventOffsetMins: 26,
    createdOffsetHours: 24,
    decisions: [
      {
        decision: 'Map Stop hook to `idle_stopped` rather than `completed`.',
        rationale: 'Claude Code emits Stop at the end of a single turn, not when the engineering objective is wrapped up.',
      },
      {
        decision: 'Enforce 1500ms abort timeout and unconditional exit(0) in hook forwarder.',
        rationale: 'Guarantees CLI responsiveness even when the command center server is offline.',
      },
    ],
    files: [
      {
        file_path: 'claudepilot/scripts/hook-forward.mjs',
        file_name: 'hook-forward.mjs',
        file_type: 'source',
        change_type: 'created',
      },
      {
        file_path: 'claudepilot/config/settings.example.json',
        file_name: 'settings.example.json',
        file_type: 'config',
        change_type: 'created',
      },
    ],
    tasks: [
      {
        description: 'Test hook behavior with server stopped to confirm zero latency penalty.',
        is_done: 0,
      },
    ],
    events: [
      { event_type: 'SessionStart', payload: { surface: 'cli' }, offsetMins: 60 },
      { event_type: 'PostToolUse', payload: { tool: 'Write', file: 'hook-forward.mjs' }, offsetMins: 32 },
      { event_type: 'Stop', payload: { reason: 'turn_finished', mapped_status: 'idle_stopped' }, offsetMins: 26 },
    ],
  },
  {
    id: 'LED-01',
    claude_id: 'a94f2b3c-6e11-48d2-8c45-20f7e9d1a3b5',
    project_id: 'ledger-api',
    surface: 'vscode',
    title: 'Idempotent Webhook Retry Queue',
    status: 'error',
    objective: 'Implement exponential backoff retries for outbound settlement webhooks with HMAC signatures.',
    summary: 'Migration failed on duplicate unique constraint index idx_webhook_idempotency in staging seed script.',
    transcript_path: '~/.claude/projects/-Users-dev-services-ledger/a94f2b3c-6e11-48d2-8c45-20f7e9d1a3b5.jsonl',
    transcript_text: [
      'User: Add HMAC-SHA256 webhook signing and exponential backoff retries for payment settlements.',
      'Assistant: Implemented signature helper in webhooks/sign.ts and retry scheduler with jitter.',
      'Assistant: Running migration 004_webhook_attempts.sql failed: ERROR duplicate key value violates unique constraint idx_webhook_idempotency.',
    ].join('\n'),
    git_branch: 'fix/webhook-idempotency',
    git_commit: '4f88c21',
    git_diff_stat: '3 files changed, 215 insertions(+), 19 deletions(-)',
    git_diff_preview: [
      '--- a/services/ledger/migrations/004_webhook_attempts.sql',
      '+++ b/services/ledger/migrations/004_webhook_attempts.sql',
      '+CREATE UNIQUE INDEX idx_webhook_idempotency',
      '+  ON webhook_deliveries (merchant_id, idempotency_key);',
    ].join('\n'),
    error_message: 'ERROR 23505: duplicate key value violates unique constraint "idx_webhook_idempotency" during seed replay.',
    lastEventOffsetMins: 12,
    createdOffsetHours: 36,
    decisions: [
      {
        decision: 'Scope webhook idempotency keys per `(merchant_id, idempotency_key)`.',
        rationale: 'Prevents cross-tenant key collisions while guaranteeing exactly-once logical delivery per merchant.',
      },
    ],
    files: [
      {
        file_path: 'services/ledger/migrations/004_webhook_attempts.sql',
        file_name: '004_webhook_attempts.sql',
        file_type: 'database',
        change_type: 'created',
      },
      {
        file_path: 'services/ledger/src/webhooks/sign.ts',
        file_name: 'sign.ts',
        file_type: 'source',
        change_type: 'created',
      },
    ],
    tasks: [
      {
        description: 'Deduplicate staging seed rows before creating idx_webhook_idempotency.',
        is_done: 0,
      },
      {
        description: 'Rotate HMAC test secret in CI workflow environment variables.',
        is_done: 0,
      },
    ],
    events: [
      { event_type: 'SessionStart', payload: { surface: 'vscode' }, offsetMins: 55 },
      { event_type: 'PostToolUse', payload: { tool: 'Bash', cmd: 'npm run migrate:staging', exit_code: 1 }, offsetMins: 12 },
    ],
  },
  {
    id: 'LED-02',
    claude_id: '1b7d4e90-8c32-4a51-b71e-44d9a2c0f8e1',
    project_id: 'ledger-api',
    surface: 'cli',
    title: 'Auth Token Rotation Middleware',
    status: 'working',
    objective: 'Support dual active JWT signing keys during zero-downtime secret rotation.',
    summary: 'Added JWKS kid lookup with 5-minute in-memory cache; writing unit tests for expired key grace period.',
    transcript_path: '~/.claude/projects/-Users-dev-services-ledger/1b7d4e90-8c32-4a51-b71e-44d9a2c0f8e1.jsonl',
    transcript_text: [
      'User: Refactor auth middleware to accept both current and previous signing keys via kid header.',
      'Assistant: Updated src/middleware/auth.ts to resolve kid from JWKS keystore with TTL cache.',
      'Assistant: Currently adding regression tests for revoked kid rejection.',
    ].join('\n'),
    git_branch: 'feat/jwt-kid-rotation',
    git_commit: '71a92de',
    git_diff_stat: '2 files changed, 134 insertions(+), 28 deletions(-)',
    git_diff_preview: [
      '--- a/services/ledger/src/middleware/auth.ts',
      '+++ b/services/ledger/src/middleware/auth.ts',
      '+const signingKey = await keystore.resolveByKid(header.kid);',
      '+if (!signingKey || signingKey.revokedAt) {',
      '+  return res.status(401).json({ error: "Invalid signing key" });',
      '+}',
    ].join('\n'),
    error_message: null,
    lastEventOffsetMins: 3,
    createdOffsetHours: 8,
    decisions: [
      {
        decision: 'Cache JWKS public keys in memory for 300s with forced miss refresh.',
        rationale: 'Keeps auth verification sub-millisecond while tolerating immediate rotation rollouts.',
      },
    ],
    files: [
      {
        file_path: 'services/ledger/src/middleware/auth.ts',
        file_name: 'auth.ts',
        file_type: 'source',
        change_type: 'modified',
      },
      {
        file_path: 'services/ledger/docs/auth-rotation.md',
        file_name: 'auth-rotation.md',
        file_type: 'docs',
        change_type: 'created',
      },
    ],
    tasks: [
      {
        description: 'Document 24-hour key overlap runbook for on-call SRE rotation.',
        is_done: 0,
      },
    ],
    events: [
      { event_type: 'SessionStart', payload: { surface: 'cli' }, offsetMins: 22 },
      { event_type: 'UserPromptSubmit', payload: { prompt: 'Add revoked kid regression test' }, offsetMins: 3 },
    ],
  },
  {
    id: 'TOK-01',
    claude_id: 'c6f03a28-7e45-491b-92c4-80e1d5f7b3a9',
    project_id: 'design-cli',
    surface: 'desktop',
    title: 'Tailwind v4 @theme Output Adapter',
    status: 'completed',
    objective: 'Compile W3C design token JSON into Tailwind v4 @theme custom properties.',
    summary: 'Shipped deterministic emitter sorting primitives before semantic aliases with contrast ratio checks.',
    transcript_path: '~/.claude/projects/-Users-dev-packages-token-sync/c6f03a28-7e45-491b-92c4-80e1d5f7b3a9.jsonl',
    transcript_text: [
      'User: Build a Tailwind v4 @theme adapter for our W3C token compiler.',
      'Assistant: Created src/adapters/tailwind.ts emitting sorted CSS custom properties with semantic alias resolution.',
      'Assistant: Added automated WCAG AA contrast report during compile.',
    ].join('\n'),
    git_branch: 'main',
    git_commit: 'd09e55a',
    git_diff_stat: '2 files changed, 148 insertions(+), 14 deletions(-)',
    git_diff_preview: [
      '--- /dev/null',
      '+++ b/packages/token-sync/src/adapters/tailwind.ts',
      '+export function emitTailwindTheme(tokens: ResolvedToken[]): string {',
      '+  const lines = tokens.map(t => `  --color-${t.kebab}: ${t.value};`);',
      '+  return `@theme {\\n${lines.join("\\n")}\\n}`;',
      '+}',
    ].join('\n'),
    error_message: null,
    lastEventOffsetMins: 1420,
    createdOffsetHours: 72,
    decisions: [
      {
        decision: 'Sort primitive tokens before semantic aliases during emission.',
        rationale: 'Guarantees reproducible git diffs regardless of source JSON key ordering.',
      },
    ],
    files: [
      {
        file_path: 'packages/token-sync/src/adapters/tailwind.ts',
        file_name: 'tailwind.ts',
        file_type: 'source',
        change_type: 'created',
      },
      {
        file_path: 'packages/token-sync/docs/tailwind-v4.md',
        file_name: 'tailwind-v4.md',
        file_type: 'docs',
        change_type: 'analyzed',
      },
    ],
    tasks: [
      {
        description: 'Add SwiftUI ColorSet export flag for iOS companion app.',
        is_done: 1,
      },
    ],
    events: [
      { event_type: 'SessionStart', payload: { surface: 'desktop' }, offsetMins: 1500 },
      { event_type: 'SessionEnd', payload: { wrapped_up: true }, offsetMins: 1420 },
    ],
  },
];
