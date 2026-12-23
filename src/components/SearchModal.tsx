import { useEffect, useRef, useState } from 'react';
import { CornerDownLeft, Search, X } from 'lucide-react';
import { api } from '../api.ts';
import type { SearchResult } from '../types.ts';
import { SessionStatusTag } from './StatusLabel.tsx';

interface SearchModalProps {
  open: boolean;
  onClose: () => void;
  onSelectSession: (sessionId: string) => void;
}

const QUICK_CHIPS = ['redis', 'lua', 'sqlite', 'benchmark', 'webhook', 'auth', 'tailwind'];

function HighlightedText({ text, terms }: { text: string; terms: string[] }) {
  if (!terms.length || !text) return <>{text}</>;
  const escaped = terms
    .filter((t) => t.length >= 2)
    .map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  if (!escaped.length) return <>{text}</>;
  const regex = new RegExp(`(${escaped.join('|')})`, 'gi');
  const parts = text.split(regex);
  return (
    <>
      {parts.map((part, i) =>
        i % 2 === 1 ? (
          <mark
            key={i}
            className="bg-[#7c6ef6]/30 text-indigo-100 rounded px-0.5"
          >
            {part}
          </mark>
        ) : (
          <span key={i}>{part}</span>
        )
      )}
    </>
  );
}

export function SearchModal({ open, onClose, onSelectSession }: SearchModalProps) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<SearchResult[]>([]);
  const [latencyMs, setLatencyMs] = useState<number | null>(null);
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    const timer = setTimeout(() => inputRef.current?.focus(), 20);
    return () => clearTimeout(timer);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    let active = true;
    const timer = setTimeout(() => {
      api
        .search(query)
        .then((res) => {
          if (!active) return;
          setResults(res.results);
          setLatencyMs(res.latency_ms);
          setActiveIndex(0);
        })
        .catch(() => {});
    }, 60);

    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [open, query]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActiveIndex((prev) => Math.min(Math.max(0, results.length - 1), prev + 1));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setActiveIndex((prev) => Math.max(0, prev - 1));
      } else if (e.key === 'Enter' && results[activeIndex]) {
        e.preventDefault();
        onSelectSession(results[activeIndex].session_id);
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, results, activeIndex, onClose, onSelectSession]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center pt-[10vh] px-4">
      <div
        className="fixed inset-0 bg-black/65 backdrop-blur-[1px]"
        onClick={onClose}
        aria-hidden="true"
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Global FTS5 search"
        className="animate-modal-in relative w-full max-w-2xl rounded-xl bg-[#111620] border border-white/[0.12] overflow-hidden shadow-2xl"
      >
        {/* Search Input */}
        <div className="flex items-center gap-3 px-4 py-3.5 border-b border-white/[0.08]">
          <Search className="w-4 h-4 text-slate-400 shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search titles, decisions, file paths, or transcripts…"
            className="flex-1 bg-transparent text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none"
          />
          {latencyMs !== null && (
            <span className="font-mono text-[11px] text-slate-500 whitespace-nowrap tabular-nums">
              {latencyMs}ms
            </span>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Close search"
            className="p-1 text-slate-400 hover:text-slate-200"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Quick-query chips */}
        <div className="flex flex-wrap items-center gap-1.5 px-4 py-2.5 border-b border-white/[0.06] bg-[#0e131c]">
          <span className="text-[11px] text-slate-500 mr-1">Quick queries:</span>
          {QUICK_CHIPS.map((chip) => (
            <button
              key={chip}
              type="button"
              onClick={() => setQuery(chip)}
              className={`px-2 py-0.5 text-[11px] font-mono rounded border transition-colors ${
                query.toLowerCase() === chip
                  ? 'border-[#7c6ef6]/60 bg-[#7c6ef6]/20 text-indigo-100'
                  : 'border-white/[0.08] bg-[#161c28] text-slate-300 hover:border-white/[0.2]'
              }`}
            >
              {chip}
            </button>
          ))}
        </div>

        {/* Results */}
        <div className="max-h-[55vh] overflow-y-auto divide-y divide-white/[0.05]">
          {results.length === 0 ? (
            <div className="px-6 py-10 text-center text-xs text-slate-400">
              No SQLite FTS5 matches found for <span className="font-mono text-slate-200">"{query}"</span>.
            </div>
          ) : (
            results.map((item, idx) => {
              const selected = idx === activeIndex;
              return (
                <button
                  key={item.session_id}
                  type="button"
                  onMouseEnter={() => setActiveIndex(idx)}
                  onClick={() => {
                    onSelectSession(item.session_id);
                    onClose();
                  }}
                  className={`w-full text-left px-4 py-3.5 transition-colors flex flex-col gap-1 ${
                    selected ? 'bg-[#1a2232]' : 'hover:bg-[#161c28]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-baseline gap-2 min-w-0">
                      <span className="font-mono text-xs text-slate-400 shrink-0">
                        {item.session_id}
                      </span>
                      <span className="text-sm font-medium text-slate-100 truncate">
                        <HighlightedText text={item.title} terms={item.highlight_terms} />
                      </span>
                    </div>
                    <SessionStatusTag status={item.status} />
                  </div>
                  <div className="text-xs text-slate-400 line-clamp-2 leading-relaxed">
                    <span className="text-slate-500 mr-1.5 font-mono text-[11px]">
                      {item.matched_field}:
                    </span>
                    <HighlightedText text={item.snippet_text} terms={item.highlight_terms} />
                  </div>
                  <div className="text-[11px] text-slate-500">
                    {item.project_name || 'Unassigned'} · {item.surface}
                  </div>
                </button>
              );
            })
          )}
        </div>

        {/* Footer keyboard hints */}
        <div className="flex items-center justify-between px-4 py-2.5 border-t border-white/[0.06] bg-[#0b0e14] text-[11px] text-slate-500">
          <div className="flex items-center gap-3">
            <span>↑↓ Navigate</span>
            <span className="inline-flex items-center gap-1">
              <CornerDownLeft className="w-3 h-3" /> Open session
            </span>
            <span>Esc Close</span>
          </div>
          <span>SQLite FTS5 index</span>
        </div>
      </div>
    </div>
  );
}
