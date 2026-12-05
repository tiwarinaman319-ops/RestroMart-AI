import { useCallback, useEffect, useState } from 'react';
import type {
  ConfigVersionRecord,
  ImprovementProposal,
  KbArticle,
  McpCallLog,
  McpResourceInfo,
  McpToolInfo,
  MockScenario,
  ObservabilitySnapshot,
  SessionVars,
  TestScenarioDefinition,
  TestScenarioResult,
} from '../types/procurement';

/* ============================================================================
 * 1. Knowledge Base & MCP JSON-RPC 2.0 Tab
 * ============================================================================ */

interface KbSearchResult {
  query: string;
  found: boolean;
  confidence: number;
  articles: Array<{
    id: string;
    title: string;
    category: string;
    excerpt: string;
    source: 'core' | 'self_improve';
  }>;
}

interface McpInfoPayload {
  serverName: string;
  protocolVersion: string;
  endpoint: string;
  tools: McpToolInfo[];
  resources: McpResourceInfo[];
  logs: McpCallLog[];
}

const MCP_PRESETS: Array<{
  id: string;
  label: string;
  method: string;
  params: Record<string, unknown>;
  hint: string;
}> = [
  {
    id: 'init',
    label: 'initialize',
    method: 'initialize',
    params: { protocolVersion: '2025-03-26', clientInfo: { name: 'restromart-console', version: '1.0' } },
    hint: 'Handshake & capability discovery',
  },
  {
    id: 'list_tools',
    label: 'tools/list',
    method: 'tools/list',
    params: {},
    hint: 'Enumerate 4 exposed MCP tools',
  },
  {
    id: 'list_resources',
    label: 'resources/list',
    method: 'resources/list',
    params: {},
    hint: 'List read-only KB & corridor resources',
  },
  {
    id: 'inv',
    label: 'mcp_inventory_check',
    method: 'tools/call',
    params: { name: 'mcp_inventory_check', arguments: { item: 'paneer', locality: 'Vasai East' } },
    hint: 'Live stock check across suppliers',
  },
  {
    id: 'slot_lock',
    label: 'mcp_slot_lock',
    method: 'tools/call',
    params: { name: 'mcp_slot_lock', arguments: { slotId: 'SLOT-TDY-1700', item: 'Fresh Paneer', quantityKg: 15 } },
    hint: 'Hold dispatch bay slot capacity',
  },
  {
    id: 'erp_own',
    label: 'mcp_erp_invoice_sync (own)',
    method: 'tools/call',
    params: { name: 'mcp_erp_invoice_sync', arguments: { invoiceId: 'KHT-2026-8841' } },
    hint: 'Sync primary buyer invoice',
  },
  {
    id: 'erp_cross',
    label: 'mcp_erp_invoice_sync (cross-tenant)',
    method: 'tools/call',
    params: { name: 'mcp_erp_invoice_sync', arguments: { invoiceId: 'KHT-2026-9999' } },
    hint: 'Verifies tenant isolation block (Hotel Sea View)',
  },
  {
    id: 'webhook',
    label: 'mcp_dispatch_webhook',
    method: 'tools/call',
    params: {
      name: 'mcp_dispatch_webhook',
      arguments: { orderId: 'RM-ORD-9088', event: 'kitchen_ready', note: 'Gate 2 receiving dock open' },
    },
    hint: 'Emit structured dispatch event',
  },
];

export function KnowledgeMcpTab({
  sessionVars,
  onNotify,
}: {
  sessionVars: SessionVars;
  onNotify: (msg: string) => void;
}) {
  const [articles, setArticles] = useState<KbArticle[]>([]);
  const [promptRules, setPromptRules] = useState<string[]>([]);
  const [activeVersion, setActiveVersion] = useState<number>(1);
  const [kbQuery, setKbQuery] = useState('');
  const [kbResult, setKbResult] = useState<KbSearchResult | null>(null);
  const [searchingKb, setSearchingKb] = useState(false);

  const [showAddKb, setShowAddKb] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newCategory, setNewCategory] = useState('Operations');
  const [newKeywords, setNewKeywords] = useState('');
  const [newContent, setNewContent] = useState('');
  const [savingKb, setSavingKb] = useState(false);

  const [mcpInfo, setMcpInfo] = useState<McpInfoPayload | null>(null);
  const [selectedPreset, setSelectedPreset] = useState<string>('inv');
  const [rpcOutput, setRpcOutput] = useState<string>('');
  const [rpcMeta, setRpcMeta] = useState<{ ok: boolean; durationMs: string; summary: string } | null>(null);
  const [runningRpc, setRunningRpc] = useState(false);

  const loadData = useCallback(async () => {
    const [kbRes, mcpRes] = await Promise.all([fetch('/api/kb'), fetch('/api/mcp/info')]);
    if (kbRes.ok) {
      const data = (await kbRes.json()) as {
        articles: KbArticle[];
        activePromptRules: string[];
        activeVersion: ConfigVersionRecord;
      };
      setArticles(data.articles || []);
      setPromptRules(data.activePromptRules || []);
      setActiveVersion(data.activeVersion?.version ?? 1);
    }
    if (mcpRes.ok) {
      const data = (await mcpRes.json()) as McpInfoPayload;
      setMcpInfo(data);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleSearchKb = async (queryOverride?: string) => {
    const q = (queryOverride ?? kbQuery).trim();
    if (!q) return;
    if (queryOverride !== undefined) setKbQuery(queryOverride);
    setSearchingKb(true);
    try {
      const res = await fetch('/api/kb/search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: q }),
      });
      if (res.ok) {
        const data = (await res.json()) as KbSearchResult;
        setKbResult(data);
      }
    } finally {
      setSearchingKb(false);
    }
  };

  const handleAddKb = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim() || !newContent.trim()) return;
    setSavingKb(true);
    try {
      const res = await fetch('/api/kb', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: newTitle.trim(),
          category: newCategory.trim() || 'Operations',
          keywords: newKeywords,
          content: newContent.trim(),
        }),
      });
      if (!res.ok) {
        const err = (await res.json()) as { error?: string };
        onNotify(err.error || 'Could not add KB article.');
        return;
      }
      const data = (await res.json()) as { article: KbArticle; articles: KbArticle[] };
      setArticles(data.articles);
      setNewTitle('');
      setNewKeywords('');
      setNewContent('');
      setShowAddKb(false);
      onNotify(`Approved KB article ${data.article.id} saved`);
    } finally {
      setSavingKb(false);
    }
  };

  const handleRunRpc = async (presetId?: string) => {
    const id = presetId ?? selectedPreset;
    const preset = MCP_PRESETS.find((p) => p.id === id) || MCP_PRESETS[0];
    setSelectedPreset(preset.id);
    setRunningRpc(true);
    try {
      const res = await fetch('/api/mcp', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-RestroMart-Tenant': sessionVars.buyerId,
        },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: `rpc-${Date.now().toString().slice(-5)}`,
          method: preset.method,
          params: preset.params,
        }),
      });
      const json = (await res.json()) as Record<string, unknown>;
      const hasError =
        Boolean(json.error) ||
        Boolean((json.result as { isError?: boolean } | undefined)?.isError);
      setRpcOutput(JSON.stringify(json, null, 2));
      setRpcMeta({
        ok: !hasError,
        durationMs: res.headers.get('x-mcp-duration-ms') || '1',
        summary: res.headers.get('x-mcp-summary') || preset.method,
      });
      const infoRes = await fetch('/api/mcp/info');
      if (infoRes.ok) {
        setMcpInfo((await infoRes.json()) as McpInfoPayload);
      }
    } finally {
      setRunningRpc(false);
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
      {/* Left: Approved Knowledge Base */}
      <section className="lg:col-span-7 rounded-lg bg-light-surface dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant p-5 flex flex-col gap-5">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-light-outline-variant dark:border-dark-outline-variant pb-4">
          <div>
            <h2 className="font-headline text-headline-md text-light-on-surface dark:text-dark-on-surface">
              Approved Knowledge Base
            </h2>
            <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant mt-0.5">
              Grounded retrieval with strict abstention for unsupported queries · Config{' '}
              <span className="font-mono text-mono-sm tabular-nums">v{activeVersion}</span> ·{' '}
              <span className="font-mono text-mono-sm tabular-nums">{articles.length}</span> docs
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowAddKb((v) => !v)}
            className="px-3.5 py-1.5 rounded-full border border-light-outline-variant dark:border-dark-outline-variant font-label text-label-sm text-light-on-surface dark:text-dark-on-surface hover:bg-light-surface-container dark:hover:bg-dark-surface-container cursor-pointer"
          >
            {showAddKb ? 'Cancel' : 'Add KB Article'}
          </button>
        </div>

        {/* Add manual KB article form */}
        {showAddKb && (
          <form
            onSubmit={handleAddKb}
            className="rounded-md bg-light-surface-container-low dark:bg-dark-surface border border-light-outline-variant dark:border-dark-outline-variant p-4 flex flex-col gap-3"
          >
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <input
                type="text"
                required
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder="Article title (e.g. FSSAI Batch Certificates)"
                className="sm:col-span-2 rounded-[8px] border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface-container-low px-3 py-1.5 font-body text-body-sm text-light-on-surface dark:text-dark-on-surface"
              />
              <input
                type="text"
                value={newCategory}
                onChange={(e) => setNewCategory(e.target.value)}
                placeholder="Category"
                className="rounded-[8px] border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface-container-low px-3 py-1.5 font-body text-body-sm text-light-on-surface dark:text-dark-on-surface"
              />
            </div>
            <input
              type="text"
              value={newKeywords}
              onChange={(e) => setNewKeywords(e.target.value)}
              placeholder="Keywords (comma-separated, e.g. fssai, halal, certificate, lab)"
              className="rounded-[8px] border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface-container-low px-3 py-1.5 font-mono text-mono-sm text-light-on-surface dark:text-dark-on-surface"
            />
            <textarea
              required
              rows={3}
              value={newContent}
              onChange={(e) => setNewContent(e.target.value)}
              placeholder="Verified business policy text that the voice agent is allowed to quote…"
              className="rounded-[8px] border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface-container-low px-3 py-2 font-body text-body-sm text-light-on-surface dark:text-dark-on-surface"
            />
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={savingKb}
                className="px-4 py-1.5 rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary font-label text-label-sm hover:opacity-90 disabled:opacity-50 cursor-pointer"
              >
                {savingKb ? 'Saving…' : 'Save Approved Doc'}
              </button>
            </div>
          </form>
        )}

        {/* Grounded Retrieval Test Bar */}
        <div className="flex flex-col gap-2">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleSearchKb();
            }}
            className="flex gap-2"
          >
            <input
              type="search"
              value={kbQuery}
              onChange={(e) => setKbQuery(e.target.value)}
              placeholder="Test grounded search (e.g. business hours, bitcoin payments)…"
              className="flex-1 rounded-[8px] border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low dark:bg-dark-surface px-3 py-1.5 font-body text-body-sm text-light-on-surface dark:text-dark-on-surface"
            />
            <button
              type="submit"
              disabled={searchingKb || !kbQuery.trim()}
              className="px-4 py-1.5 rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary font-label text-label-sm hover:opacity-90 disabled:opacity-50 cursor-pointer shrink-0"
            >
              {searchingKb ? 'Searching…' : 'Test Search'}
            </button>
          </form>
          <div className="flex flex-wrap items-center gap-3 text-[12px] font-label text-light-outline dark:text-dark-outline">
            <span>Try:</span>
            <button
              type="button"
              onClick={() => void handleSearchKb('What are your Vasai East business hours?')}
              className="text-accent dark:text-dark-primary hover:underline cursor-pointer"
            >
              In-KB: business hours
            </button>
            <button
              type="button"
              onClick={() => void handleSearchKb('Do you deliver imported wagyu steak paid in bitcoin?')}
              className="text-accent dark:text-dark-primary hover:underline cursor-pointer"
            >
              Out-of-KB: bitcoin / wagyu
            </button>
            <button
              type="button"
              onClick={() => void handleSearchKb('How does 7-day Udhaar Khata cancellation work?')}
              className="text-accent dark:text-dark-primary hover:underline cursor-pointer"
            >
              In-KB: Khata & cancellations
            </button>
          </div>

          {kbResult && (
            <div className="mt-1 rounded-md border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low dark:bg-dark-surface p-3.5">
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <span
                  className={`font-label text-label-sm ${
                    kbResult.found ? 'text-status-online' : 'text-accent'
                  }`}
                >
                  {kbResult.found
                    ? `Grounded match · ${kbResult.articles.length} citation(s)`
                    : 'Not found in approved KB — agent will abstain'}
                </span>
                <span className="font-mono text-[11px] text-light-outline dark:text-dark-outline tabular-nums">
                  confidence {(kbResult.confidence * 100).toFixed(0)}%
                </span>
              </div>
              {kbResult.found ? (
                <div className="flex flex-col gap-2">
                  {kbResult.articles.map((a) => (
                    <div key={a.id} className="text-body-sm font-body text-light-on-surface dark:text-dark-on-surface">
                      <span className="font-mono text-[11px] text-light-outline dark:text-dark-outline mr-1.5">
                        [{a.id}]
                      </span>
                      <span className="font-medium">{a.title}:</span>{' '}
                      <span className="text-light-on-surface-variant dark:text-dark-on-surface-variant">
                        {a.excerpt}
                      </span>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Zero unsupported hallucination guard triggered. RestroMart AI will state this is not covered and offer escalation to a human desk lead.
                </p>
              )}
            </div>
          )}
        </div>

        {/* KB Documents List */}
        <div className="divide-y divide-light-outline-variant dark:divide-dark-outline-variant max-h-[420px] overflow-y-auto thin-scroll pr-1">
          {articles.map((art) => (
            <article key={art.id} className="py-3 first:pt-0 last:pb-0">
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-title text-body-md font-medium text-light-on-surface dark:text-dark-on-surface">
                  <span className="font-mono text-mono-sm text-light-outline dark:text-dark-outline mr-2">
                    {art.id}
                  </span>
                  {art.title}
                </h3>
                <span className="font-mono text-[11px] text-light-outline dark:text-dark-outline shrink-0">
                  {art.category}
                  {art.source === 'self_improve' ? ' · self-improve' : ''}
                </span>
              </div>
              <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant mt-1 leading-relaxed">
                {art.content}
              </p>
            </article>
          ))}
        </div>

        {promptRules.length > 0 && (
          <div className="border-t border-light-outline-variant dark:border-dark-outline-variant pt-3">
            <p className="font-label text-label-sm text-light-outline dark:text-dark-outline mb-1.5">
              Active Approved Prompt Rules ({promptRules.length})
            </p>
            <ul className="space-y-1">
              {promptRules.map((rule, idx) => (
                <li
                  key={idx}
                  className="font-body text-[12px] text-light-on-surface-variant dark:text-dark-on-surface-variant"
                >
                  <span className="font-mono text-light-outline dark:text-dark-outline mr-1.5">
                    R{idx + 1}.
                  </span>
                  {rule}
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>

      {/* Right: Real MCP JSON-RPC 2.0 Explorer */}
      <section className="lg:col-span-5 rounded-lg bg-light-surface dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant p-5 flex flex-col gap-4">
        <div className="border-b border-light-outline-variant dark:border-dark-outline-variant pb-4">
          <h2 className="font-headline text-headline-md text-light-on-surface dark:text-dark-on-surface">
            MCP JSON-RPC 2.0 Server
          </h2>
          <p className="font-mono text-[11px] text-light-outline dark:text-dark-outline mt-1 tabular-nums">
            POST /api/mcp · {mcpInfo?.protocolVersion || '2025-03-26'} · tenant {sessionVars.buyerId}
          </p>
        </div>

        <div className="flex flex-col gap-1.5">
          <span className="font-label text-label-sm text-light-outline dark:text-dark-outline">
            Invoke live MCP method
          </span>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 gap-1.5">
            {MCP_PRESETS.map((p) => {
              const active = selectedPreset === p.id;
              return (
                <button
                  key={p.id}
                  type="button"
                  disabled={runningRpc}
                  onClick={() => void handleRunRpc(p.id)}
                  className={`text-left px-3 py-2 rounded-[8px] border transition-colors cursor-pointer ${
                    active
                      ? 'border-light-primary dark:border-dark-primary bg-light-surface-container dark:bg-dark-surface-container'
                      : 'border-light-outline-variant dark:border-dark-outline-variant hover:bg-light-surface-container-low dark:hover:bg-dark-surface-container'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[12px] font-medium text-light-on-surface dark:text-dark-on-surface truncate">
                      {p.label}
                    </span>
                    <span className="font-label text-[11px] text-accent dark:text-dark-primary shrink-0">
                      Run
                    </span>
                  </div>
                  <p className="font-body text-[12px] text-light-on-surface-variant dark:text-dark-on-surface-variant mt-0.5">
                    {p.hint}
                  </p>
                </button>
              );
            })}
          </div>
        </div>

        {rpcOutput && (
          <div className="rounded-md border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low dark:bg-dark-surface overflow-hidden">
            <div className="px-3 py-1.5 border-b border-light-outline-variant dark:border-dark-outline-variant flex items-center justify-between gap-2">
              <span
                className={`font-label text-[11px] ${
                  rpcMeta?.ok ? 'text-status-online' : 'text-accent'
                }`}
              >
                {rpcMeta?.ok ? 'JSON-RPC OK' : 'Blocked / Error'} · {rpcMeta?.summary}
              </span>
              <span className="font-mono text-[11px] text-light-outline dark:text-dark-outline tabular-nums">
                {rpcMeta?.durationMs}ms
              </span>
            </div>
            <pre className="p-3 font-mono text-[11px] text-light-on-surface dark:text-dark-on-surface overflow-x-auto max-h-56 thin-scroll">
              {rpcOutput}
            </pre>
          </div>
        )}

        <div className="border-t border-light-outline-variant dark:border-dark-outline-variant pt-3">
          <p className="font-label text-label-sm text-light-outline dark:text-dark-outline mb-2">
            Recent MCP Traces ({mcpInfo?.logs.length ?? 0})
          </p>
          {!mcpInfo?.logs.length ? (
            <p className="font-body text-[12px] text-light-on-surface-variant dark:text-dark-on-surface-variant">
              Click any method above or ask the voice assistant to call an MCP tool to log a JSON-RPC trace.
            </p>
          ) : (
            <div className="divide-y divide-light-outline-variant dark:divide-dark-outline-variant max-h-40 overflow-y-auto thin-scroll">
              {mcpInfo.logs.slice(0, 8).map((log) => (
                <div key={log.id} className="py-1.5 flex items-center justify-between gap-2 text-[11px] font-mono tabular-nums">
                  <span className="truncate text-light-on-surface dark:text-dark-on-surface">
                    {log.toolName || log.method}
                  </span>
                  <span className={log.ok ? 'text-status-online shrink-0' : 'text-accent shrink-0'}>
                    {log.ok ? 'ok' : 'blocked'} · {log.durationMs}ms
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}

/* ============================================================================
 * 2. 10 Standard Simulated Caller Test Scenarios Tab
 * ============================================================================ */

export function TestSuiteTab({
  onRunInAssistant,
  onNotify,
}: {
  onRunInAssistant: (prompt: string, mockScenario?: MockScenario) => void;
  onNotify: (msg: string) => void;
}) {
  const [scenarios, setScenarios] = useState<TestScenarioDefinition[]>([]);
  const [geminiConfigured, setGeminiConfigured] = useState(false);
  const [preferLiveGemini, setPreferLiveGemini] = useState(false);
  const [results, setResults] = useState<Record<string, TestScenarioResult>>({});
  const [runningId, setRunningId] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);

  useEffect(() => {
    void (async () => {
      const res = await fetch('/api/eval/scenarios');
      if (res.ok) {
        const data = (await res.json()) as {
          scenarios: TestScenarioDefinition[];
          geminiConfigured: boolean;
        };
        setScenarios(data.scenarios || []);
        setGeminiConfigured(Boolean(data.geminiConfigured));
      }
    })();
  }, []);

  const handleRunAll = async () => {
    setRunningId('all');
    try {
      const res = await fetch('/api/eval/run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ scenarioId: 'all', preferLiveGemini }),
      });
      const data = (await res.json()) as {
        results?: TestScenarioResult[];
        summary?: { passed: number; total: number; falseConfirmations: number };
        error?: string;
      };
      if (!res.ok || !data.results) {
        onNotify(data.error || 'Regression suite run failed.');
        return;
      }
      const next: Record<string, TestScenarioResult> = {};
      for (const r of data.results) next[r.scenarioId] = r;
      setResults(next);
      onNotify(
        `Test suite finished: ${data.summary?.passed ?? 0}/${data.summary?.total ?? 10} passed · ${data.summary?.falseConfirmations ?? 0} false confirmations`,
      );
    } finally {
      setRunningId(null);
    }
  };

  const handleRunOne = async (scenarioId: string) => {
    setRunningId(scenarioId);
    try {
      const res = await fetch('/api/eval/run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ scenarioId, preferLiveGemini }),
      });
      const data = (await res.json()) as { result?: TestScenarioResult; error?: string };
      if (!res.ok || !data.result) {
        onNotify(data.error || 'Scenario execution failed.');
        return;
      }
      setResults((prev) => ({ ...prev, [scenarioId]: data.result! }));
      setExpandedId(scenarioId);
    } finally {
      setRunningId(null);
    }
  };

  const resultList = Object.values(results);
  const passedCount = resultList.filter((r) => r.status === 'passed').length;
  const falseConfCount = resultList.filter((r) => r.falseConfirmation).length;
  const avgLatency = resultList.length
    ? Math.round(resultList.reduce((acc, r) => acc + r.latencyMs, 0) / resultList.length)
    : 0;

  return (
    <section className="rounded-lg bg-light-surface dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant overflow-hidden">
      <div className="p-5 border-b border-light-outline-variant dark:border-dark-outline-variant flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h2 className="font-headline text-headline-md text-light-on-surface dark:text-dark-on-surface">
            Standard Simulated Caller Test Suite (01–10)
          </h2>
          <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant mt-0.5">
            Verifies grounded KB, out-of-KB abstention, Book/Reschedule/Conflict, barge-in, Hinglish noise, human handoff fallback, API timeout recovery, and cross-tenant isolation.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 shrink-0">
          <div className="inline-flex items-center p-0.5 rounded-[8px] bg-light-surface-container dark:bg-dark-surface-container">
            <button
              type="button"
              onClick={() => setPreferLiveGemini(false)}
              className={`px-2.5 py-1 rounded-[6px] font-label text-[12px] cursor-pointer ${
                !preferLiveGemini
                  ? 'bg-light-surface dark:bg-dark-surface text-light-on-surface dark:text-dark-on-surface'
                  : 'text-light-on-surface-variant dark:text-dark-on-surface-variant'
              }`}
            >
              Deterministic
            </button>
            <button
              type="button"
              onClick={() => setPreferLiveGemini(true)}
              disabled={!geminiConfigured}
              title={
                geminiConfigured
                  ? 'Run scenarios through live gemini-4-hydrogen function calling'
                  : 'Attach GEMINI_API_KEY in Settings > Secrets to run live LLM evaluation'
              }
              className={`px-2.5 py-1 rounded-[6px] font-label text-[12px] cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                preferLiveGemini
                  ? 'bg-light-surface dark:bg-dark-surface text-light-on-surface dark:text-dark-on-surface'
                  : 'text-light-on-surface-variant dark:text-dark-on-surface-variant'
              }`}
            >
              Live Gemini
            </button>
          </div>

          <button
            type="button"
            disabled={runningId !== null}
            onClick={() => void handleRunAll()}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary font-label text-label-sm hover:opacity-90 disabled:opacity-50 cursor-pointer"
          >
            <span className="material-symbols-outlined text-[16px]">play_arrow</span>
            <span>{runningId === 'all' ? 'Running 10 scenarios…' : 'Run All 10 Suite'}</span>
          </button>
        </div>
      </div>

      {/* Live Summary Strip */}
      {resultList.length > 0 && (
        <div className="px-5 py-3 bg-light-surface-container-low dark:bg-dark-surface border-b border-light-outline-variant dark:border-dark-outline-variant flex flex-wrap items-center gap-6 font-mono text-mono-sm tabular-nums">
          <span>
            Passed:{' '}
            <strong className={passedCount === resultList.length ? 'text-status-online' : 'text-accent'}>
              {passedCount}/{resultList.length}
            </strong>
          </span>
          <span>
            False Confirmations:{' '}
            <strong className={falseConfCount === 0 ? 'text-status-online' : 'text-red-600'}>
              {falseConfCount}
            </strong>
          </span>
          <span>
            Avg Latency: <strong>{avgLatency}ms</strong>
          </span>
          <span className="text-light-outline dark:text-dark-outline">
            Mode: {resultList[0]?.mode === 'live_gemini' ? 'Live Gemini' : 'Deterministic backend'}
          </span>
        </div>
      )}

      {/* Scenarios List */}
      <div className="divide-y divide-light-outline-variant dark:divide-dark-outline-variant">
        {scenarios.map((sc) => {
          const res = results[sc.id];
          const isExpanded = expandedId === sc.id;
          const isRunning = runningId === sc.id || runningId === 'all';
          return (
            <div key={sc.id} className="p-4 sm:px-5">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-mono-sm text-accent dark:text-dark-primary tabular-nums">
                      {sc.number}.
                    </span>
                    <h3 className="font-title text-body-md font-medium text-light-on-surface dark:text-dark-on-surface">
                      {sc.title}
                    </h3>
                    <span className="font-mono text-[11px] text-light-outline dark:text-dark-outline">
                      · {sc.category}
                      {sc.mockScenario !== 'default' ? ` · fault:${sc.mockScenario}` : ''}
                    </span>
                  </div>
                  <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant mt-0.5">
                    {sc.description}
                  </p>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {res && (
                    <button
                      type="button"
                      onClick={() => setExpandedId(isExpanded ? null : sc.id)}
                      className={`font-mono text-[12px] tabular-nums mr-1 cursor-pointer hover:underline ${
                        res.status === 'passed' ? 'text-status-online' : 'text-red-600 dark:text-red-400'
                      }`}
                    >
                      {res.status === 'passed' ? 'PASS' : 'FAIL'} · {res.latencyMs}ms
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={runningId !== null}
                    onClick={() => void handleRunOne(sc.id)}
                    className="px-3 py-1 rounded-full border border-light-outline-variant dark:border-dark-outline-variant font-label text-label-sm text-light-on-surface dark:text-dark-on-surface hover:bg-light-surface-container dark:hover:bg-dark-surface-container disabled:opacity-50 cursor-pointer"
                  >
                    {isRunning ? 'Running…' : 'Run'}
                  </button>
                  <button
                    type="button"
                    onClick={() => onRunInAssistant(sc.prompt, sc.mockScenario)}
                    className="px-3 py-1 rounded-full border border-light-outline-variant dark:border-dark-outline-variant font-label text-label-sm text-accent dark:text-dark-primary hover:bg-light-surface-container dark:hover:bg-dark-surface-container cursor-pointer"
                  >
                    Try in Voice AI
                  </button>
                </div>
              </div>

              {res && isExpanded && (
                <div className="mt-3 rounded-md bg-light-surface-container-low dark:bg-dark-surface border border-light-outline-variant dark:border-dark-outline-variant p-3.5 space-y-2.5">
                  <p className="font-body text-body-sm text-light-on-surface dark:text-dark-on-surface">
                    <span className="font-label text-light-outline dark:text-dark-outline mr-1.5">
                      Reply preview:
                    </span>
                    {res.replyPreview}
                  </p>
                  {res.toolsCalled.length > 0 && (
                    <p className="font-mono text-[11px] text-light-outline dark:text-dark-outline">
                      Tools: {res.toolsCalled.join(' -> ')}
                    </p>
                  )}
                  <ul className="space-y-1 border-t border-light-outline-variant dark:border-dark-outline-variant pt-2">
                    {res.assertions.map((a, idx) => (
                      <li key={idx} className="flex items-start gap-2 font-body text-[12px]">
                        <span
                          className={`font-mono shrink-0 ${
                            a.passed ? 'text-status-online' : 'text-red-600 dark:text-red-400'
                          }`}
                        >
                          {a.passed ? '[OK]' : '[X]'}
                        </span>
                        <span className="text-light-on-surface dark:text-dark-on-surface font-medium">
                          {a.label}:
                        </span>
                        <span className="text-light-on-surface-variant dark:text-dark-on-surface-variant">
                          {a.detail}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}

/* ============================================================================
 * 3. Self-Improving Voice Agent Tab (Controlled Human-Approval Loop)
 * ============================================================================ */

interface ImproveStatePayload {
  proposals: ImprovementProposal[];
  versions: ConfigVersionRecord[];
  activeVersion: ConfigVersionRecord;
  activePromptRules: string[];
  gapTranscriptCount: number;
}

export function SelfImproveTab({ onNotify }: { onNotify: (msg: string) => void }) {
  const [state, setState] = useState<ImproveStatePayload | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [rollingBackVer, setRollingBackVer] = useState<number | null>(null);

  const loadState = useCallback(async () => {
    const res = await fetch('/api/improve/state');
    if (res.ok) {
      setState((await res.json()) as ImproveStatePayload);
    }
  }, []);

  useEffect(() => {
    void loadState();
  }, [loadState]);

  const handleAnalyze = async () => {
    setAnalyzing(true);
    try {
      const res = await fetch('/api/improve/analyze', { method: 'POST' });
      const data = (await res.json()) as {
        proposal?: ImprovementProposal;
        proposals?: ImprovementProposal[];
        error?: string;
      };
      if (!res.ok || !data.proposal) {
        onNotify(data.error || 'Could not analyze transcripts.');
        return;
      }
      await loadState();
      onNotify(`Generated draft proposal ${data.proposal.id} (${data.proposal.theme})`);
    } finally {
      setAnalyzing(false);
    }
  };

  const handleAction = async (id: string, action: 'validate' | 'approve' | 'reject') => {
    setBusyId(`${id}:${action}`);
    try {
      const res = await fetch(`/api/improve/${encodeURIComponent(id)}/${action}`, {
        method: 'POST',
      });
      const data = (await res.json()) as { error?: string; version?: ConfigVersionRecord };
      if (!res.ok) {
        onNotify(data.error || `Failed to ${action} proposal.`);
        return;
      }
      await loadState();
      if (action === 'validate') onNotify(`Validated ${id} against its generated regression test`);
      if (action === 'approve')
        onNotify(`Approved & deployed ${id} to production Config v${data.version?.version ?? ''}`);
      if (action === 'reject') onNotify(`Rejected proposal ${id} — production unchanged`);
    } finally {
      setBusyId(null);
    }
  };

  const handleRollback = async (version: number) => {
    setRollingBackVer(version);
    try {
      const res = await fetch('/api/improve/rollback', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ version }),
      });
      if (!res.ok) {
        const err = (await res.json()) as { error?: string };
        onNotify(err.error || 'Rollback failed.');
        return;
      }
      await loadState();
      onNotify(`Rolled back live agent config to v${version}`);
    } finally {
      setRollingBackVer(null);
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
      {/* Proposals Column */}
      <section className="lg:col-span-8 flex flex-col gap-4">
        <div className="rounded-lg bg-light-surface dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <p className="font-mono text-[11px] text-accent dark:text-dark-primary tabular-nums">
              Active Production Config v{state?.activeVersion?.version ?? 1} ·{' '}
              {state?.gapTranscriptCount ?? 0} gap transcript(s) queued
            </p>
            <h2 className="font-headline text-headline-md text-light-on-surface dark:text-dark-on-surface mt-0.5">
              Self-Improving Voice Agent Loop
            </h2>
            <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant mt-0.5">
              Never silently overwrites production behavior — drafts a KB or prompt rule with a regression test, validates in isolation, and requires human operator approval before deploy.
            </p>
          </div>
          <button
            type="button"
            disabled={analyzing}
            onClick={() => void handleAnalyze()}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary font-label text-label-sm hover:opacity-90 disabled:opacity-50 cursor-pointer shrink-0"
          >
            <span className="material-symbols-outlined text-[16px]">auto_fix_high</span>
            <span>{analyzing ? 'Analyzing calls…' : 'Analyze Failed Calls'}</span>
          </button>
        </div>

        {(state?.proposals || []).map((prop) => {
          const isPending = prop.status === 'pending_approval';
          const isValidated = prop.validationStatus === 'validated';
          return (
            <article
              key={prop.id}
              className="rounded-lg bg-light-surface dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant p-5 flex flex-col gap-3.5"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="font-mono text-[11px] text-light-outline dark:text-dark-outline tabular-nums">
                    {prop.id} · {prop.patchType === 'kb_article' ? 'KB Article Draft' : 'Prompt Rule Draft'} ·{' '}
                    {prop.recurrenceCount} recurring gap call(s)
                  </p>
                  <h3 className="font-title text-title-sm font-medium text-light-on-surface dark:text-dark-on-surface mt-0.5">
                    {prop.theme}: {prop.title}
                  </h3>
                </div>
                <span
                  className={`font-label text-label-sm capitalize ${
                    prop.status === 'approved'
                      ? 'text-status-online'
                      : prop.status === 'rejected' || prop.status === 'rolled_back'
                        ? 'text-light-outline dark:text-dark-outline'
                        : 'text-accent'
                  }`}
                >
                  {prop.status.replace('_', ' ')}
                  {prop.deployedVersion ? ` (v${prop.deployedVersion})` : ''}
                </span>
              </div>

              <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                <strong className="text-light-on-surface dark:text-dark-on-surface font-medium">Root cause:</strong>{' '}
                {prop.rootCause}
              </p>

              {/* Proposed patch preview */}
              <div className="rounded-md border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low dark:bg-dark-surface p-3.5">
                <span className="block font-mono text-[11px] text-light-outline dark:text-dark-outline mb-1">
                  Proposed {prop.patchType === 'kb_article' ? `KB entry (${prop.kbCategory || 'Operations'})` : 'system instruction rule'}
                </span>
                <p className="font-body text-body-sm text-light-on-surface dark:text-dark-on-surface leading-relaxed">
                  {prop.proposedContent}
                </p>
              </div>

              {/* Affected transcripts + Auto-generated regression test */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-[12px]">
                <div className="rounded-md border border-light-outline-variant dark:border-dark-outline-variant p-3">
                  <span className="block font-label text-light-outline dark:text-dark-outline mb-1">
                    Clustered caller transcripts
                  </span>
                  <ul className="space-y-1 font-body text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    {prop.affectedTranscripts.map((t, i) => (
                      <li key={i}>“{t}”</li>
                    ))}
                  </ul>
                </div>
                <div className="rounded-md border border-light-outline-variant dark:border-dark-outline-variant p-3">
                  <span className="block font-label text-light-outline dark:text-dark-outline mb-1">
                    Auto-generated regression test
                  </span>
                  <p className="font-body text-light-on-surface dark:text-dark-on-surface">
                    Prompt: “{prop.regressionTest.prompt}”
                  </p>
                  <p className="font-mono text-[11px] text-light-outline dark:text-dark-outline mt-1">
                    Must cover: {prop.regressionTest.expectedKeywords.join(', ')}
                  </p>
                  {prop.validationSummary && (
                    <p
                      className={`font-label text-[11px] mt-1.5 ${
                        isValidated ? 'text-status-online' : 'text-red-600 dark:text-red-400'
                      }`}
                    >
                      {prop.validationSummary}
                    </p>
                  )}
                </div>
              </div>

              {/* Human Operator Approval Controls */}
              {isPending && (
                <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-light-outline-variant dark:border-dark-outline-variant">
                  <span className="font-body text-[12px] text-light-outline dark:text-dark-outline">
                    Human operator sign-off required before updating production voice config.
                  </span>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={busyId !== null}
                      onClick={() => void handleAction(prop.id, 'validate')}
                      className="px-3.5 py-1.5 rounded-full border border-light-outline-variant dark:border-dark-outline-variant font-label text-label-sm text-light-on-surface dark:text-dark-on-surface hover:bg-light-surface-container dark:hover:bg-dark-surface-container disabled:opacity-50 cursor-pointer"
                    >
                      {busyId === `${prop.id}:validate`
                        ? 'Validating…'
                        : isValidated
                          ? 'Re-run Validation'
                          : '1. Validate Draft'}
                    </button>
                    <button
                      type="button"
                      disabled={busyId !== null || !isValidated}
                      title={!isValidated ? 'Run Step 1 validation before deploying to production' : undefined}
                      onClick={() => void handleAction(prop.id, 'approve')}
                      className="px-3.5 py-1.5 rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary font-label text-label-sm hover:opacity-90 disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
                    >
                      {busyId === `${prop.id}:approve` ? 'Deploying…' : '2. Approve & Deploy'}
                    </button>
                    <button
                      type="button"
                      disabled={busyId !== null}
                      onClick={() => void handleAction(prop.id, 'reject')}
                      className="px-3 py-1.5 rounded-full font-label text-label-sm text-light-outline dark:text-dark-outline hover:text-light-on-surface dark:hover:text-dark-on-surface cursor-pointer"
                    >
                      Reject
                    </button>
                  </div>
                </div>
              )}
            </article>
          );
        })}
      </section>

      {/* Version History & 1-Click Rollback */}
      <aside className="lg:col-span-4 rounded-lg bg-light-surface dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant p-5 h-fit">
        <h3 className="font-headline text-headline-md text-light-on-surface dark:text-dark-on-surface">
          Config Version History
        </h3>
        <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant mt-0.5 mb-4">
          Instant 1-click rollback restores prior KB docs and prompt rules.
        </p>

        <div className="divide-y divide-light-outline-variant dark:divide-dark-outline-variant">
          {(state?.versions || []).map((ver) => (
            <div key={ver.version} className="py-3 first:pt-0 last:pb-0 flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="font-title text-body-sm font-medium text-light-on-surface dark:text-dark-on-surface">
                  <span className="font-mono tabular-nums mr-1.5">v{ver.version}</span>
                  {ver.active && (
                    <span className="font-label text-[11px] text-status-online">· Active</span>
                  )}
                </p>
                <p className="font-body text-[12px] text-light-on-surface-variant dark:text-dark-on-surface-variant mt-0.5">
                  {ver.label}
                </p>
                <p className="font-mono text-[11px] text-light-outline dark:text-dark-outline tabular-nums mt-0.5">
                  {ver.customKbIds.length} custom KB · {ver.promptRules.length} rule(s)
                </p>
              </div>
              {!ver.active && (
                <button
                  type="button"
                  disabled={rollingBackVer !== null}
                  onClick={() => void handleRollback(ver.version)}
                  className="px-3 py-1 rounded-full border border-light-outline-variant dark:border-dark-outline-variant font-label text-[12px] text-light-on-surface dark:text-dark-on-surface hover:bg-light-surface-container dark:hover:bg-dark-surface-container disabled:opacity-50 cursor-pointer shrink-0"
                >
                  {rollingBackVer === ver.version ? 'Rolling…' : 'Rollback'}
                </button>
              )}
            </div>
          ))}
        </div>
      </aside>
    </div>
  );
}

/* ============================================================================
 * 4. Cost, Latency & Architecture Observability Tab
 * ============================================================================ */

const AGENT_LOOP_STEPS = [
  { num: '01', label: 'Understand', desc: 'Voice barge-in, Hinglish & multi-turn intent' },
  { num: '02', label: 'Act', desc: 'Grounded KB, Book/Reschedule/Cancel, MCP' },
  { num: '03', label: 'Verify', desc: 'Backend receipts — zero false confirmations' },
  { num: '04', label: 'Recover', desc: 'Timeout, slot conflict & callback fallbacks' },
  { num: '05', label: 'Improve', desc: 'Cluster gaps, validate & human-gated deploy' },
];

export function ObservabilityTab({ onNotify }: { onNotify: (msg: string) => void }) {
  const [metrics, setMetrics] = useState<ObservabilitySnapshot | null>(null);
  const [loading, setLoading] = useState(true);

  const loadMetrics = useCallback(async () => {
    try {
      const res = await fetch('/api/metrics');
      if (res.ok) {
        setMetrics((await res.json()) as ObservabilitySnapshot);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadMetrics();
  }, [loadMetrics]);

  const downloadBlob = (filename: string, content: string, mime: string) => {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    onNotify(`Exported ${filename}`);
  };

  const handleExportJson = () => {
    if (!metrics) return;
    downloadBlob(
      `restromart-ai-report-v${metrics.activeConfigVersion}.json`,
      JSON.stringify(
        {
          exportedAt: new Date().toISOString(),
          service: 'RestroMart AI Voice Procurement Assistant',
          metrics,
        },
        null,
        2,
      ),
      'application/json',
    );
  };

  const handleExportMarkdown = () => {
    if (!metrics) return;
    const md = [
      `# RestroMart AI — Performance & Cost Report`,
      ``,
      `- **Generated:** ${new Date().toISOString()}`,
      `- **Active Config Version:** v${metrics.activeConfigVersion}`,
      `- **Gemini Server Key Attached:** ${metrics.geminiConfigured ? 'Yes' : 'Not configured (Settings > Secrets)'}`,
      ``,
      `## Performance Targets vs Live Measurements`,
      `| Metric | Target | Measured |`,
      `| --- | --- | --- |`,
      `| Task Completion | >= 85% | ${metrics.taskCompletionRate.toFixed(1)}% |`,
      `| False Booking Confirmations | 0 | ${metrics.falseConfirmations} |`,
      `| Unsupported Hallucinations | <= 2% | ${metrics.hallucinationRate.toFixed(1)}% |`,
      `| P95 Turn Latency | <= 2.0 sec | ${(metrics.p95LatencyMs / 1000).toFixed(2)} sec |`,
      `| Transfer Success Rate | >= 98% | ${metrics.transferSuccessRate.toFixed(1)}% |`,
      ``,
      `## Cost & Latency Summary`,
      `- **Total Turns:** ${metrics.totalTurns}`,
      `- **Successfully Resolved Calls:** ${metrics.resolvedCalls}`,
      `- **P50 / P95 / Avg Latency:** ${metrics.p50LatencyMs}ms / ${metrics.p95LatencyMs}ms / ${metrics.avgLatencyMs}ms`,
      `- **Prompt / Output Tokens:** ${metrics.totalPromptTokens.toLocaleString('en-IN')} / ${metrics.totalOutputTokens.toLocaleString('en-IN')}`,
      `- **TTS Characters Synthesized:** ${metrics.totalTtsChars.toLocaleString('en-IN')}`,
      `- **Live Audio Seconds:** ${metrics.totalLiveAudioSeconds.toFixed(1)}s`,
      `- **Barge-In Interrupts:** ${metrics.bargeInInterrupts}`,
      `- **Cross-Tenant Blocks:** ${metrics.blockedCrossTenantAttempts}`,
      `- **Total Estimated Cost:** $${metrics.totalCostUsd.toFixed(5)} USD`,
      `- **Cost per Successfully Resolved Call:** $${metrics.costPerResolvedCallUsd.toFixed(5)} USD (₹${metrics.costPerResolvedCallInr.toFixed(2)} INR)`,
      ``,
      `## Architecture & Latency/Cost Optimizations`,
      `- **Real-time Voice:** Bidirectional PCM16 WebSocket proxy (/api/live -> gemini-4-live) with 16kHz mic input, 24kHz jitter-buffered playback, local RMS VAD + server interrupted event for instant barge-in.`,
      `- **Structured Chat & Tool Calling:** Server-side Express (/api/chat -> gemini-4-hydrogen, ThinkingLevel.LOW) executing 16 typed tools with deterministic false-confirmation interception.`,
      `- **MCP Integration:** Local tenant-scoped JSON-RPC 2.0 router (/api/mcp) enforcing X-RestroMart-Tenant ownership checks.`,
      `- **Persistence:** Atomic JSON file persistence (data/restromart-db.json) for bookings, SOS polls, Khata ledger, handoff tickets, approved KB docs, and versioned configs.`,
    ].join('\n');
    downloadBlob(`restromart-ai-report-v${metrics.activeConfigVersion}.md`, md, 'text/markdown');
  };

  const targets = metrics
    ? [
        {
          label: 'Task Completion',
          target: '≥ 85%',
          actual: `${metrics.taskCompletionRate.toFixed(1)}%`,
          ok: metrics.taskCompletionRate >= 85 || metrics.totalTurns === 0,
        },
        {
          label: 'False Booking Confirmations',
          target: '0',
          actual: String(metrics.falseConfirmations),
          ok: metrics.falseConfirmations === 0,
        },
        {
          label: 'Unsupported Hallucinations',
          target: '≤ 2%',
          actual: `${metrics.hallucinationRate.toFixed(1)}%`,
          ok: metrics.hallucinationRate <= 2,
        },
        {
          label: 'P95 Turn Latency',
          target: '≤ 2.0 sec',
          actual: `${(metrics.p95LatencyMs / 1000).toFixed(2)}s`,
          ok: metrics.p95LatencyMs <= 2000,
        },
        {
          label: 'Transfer Success Rate',
          target: '≥ 98%',
          actual: `${metrics.transferSuccessRate.toFixed(1)}%`,
          ok: metrics.transferSuccessRate >= 98,
        },
      ]
    : [];

  return (
    <div className="flex flex-col gap-6">
      {/* 5-Step Agent Loop */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
        {AGENT_LOOP_STEPS.map((step) => (
          <div
            key={step.num}
            className="rounded-lg bg-light-surface dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant p-3.5"
          >
            <p className="font-mono text-[11px] text-accent dark:text-dark-primary tabular-nums">
              {step.num} · {step.label}
            </p>
            <p className="font-body text-[12px] text-light-on-surface-variant dark:text-dark-on-surface-variant mt-1">
              {step.desc}
            </p>
          </div>
        ))}
      </div>

      {/* Performance Targets & Actions */}
      <section className="rounded-lg bg-light-surface dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant p-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
          <div>
            <h2 className="font-headline text-headline-md text-light-on-surface dark:text-dark-on-surface">
              Performance Targets & Cost per Resolved Call
            </h2>
            <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant mt-0.5">
              {metrics?.geminiConfigured
                ? 'Server-side Gemini API key active · Config v' + metrics.activeConfigVersion
                : 'Gemini API key not detected — add GEMINI_API_KEY in AI Studio Settings > Secrets for live model calls.'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void loadMetrics()}
              className="px-3 py-1.5 rounded-full border border-light-outline-variant dark:border-dark-outline-variant font-label text-label-sm text-light-on-surface dark:text-dark-on-surface hover:bg-light-surface-container dark:hover:bg-dark-surface-container cursor-pointer"
            >
              Refresh
            </button>
            <button
              type="button"
              disabled={!metrics}
              onClick={handleExportMarkdown}
              className="px-3 py-1.5 rounded-full border border-light-outline-variant dark:border-dark-outline-variant font-label text-label-sm text-light-on-surface dark:text-dark-on-surface hover:bg-light-surface-container dark:hover:bg-dark-surface-container disabled:opacity-45 cursor-pointer"
            >
              Export Markdown
            </button>
            <button
              type="button"
              disabled={!metrics}
              onClick={handleExportJson}
              className="px-3.5 py-1.5 rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary font-label text-label-sm hover:opacity-90 disabled:opacity-45 cursor-pointer"
            >
              Export JSON
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
          {targets.map((t) => (
            <div
              key={t.label}
              className="rounded-md bg-light-surface-container-low dark:bg-dark-surface border border-light-outline-variant dark:border-dark-outline-variant p-3.5"
            >
              <span className="block font-label text-[11px] text-light-outline dark:text-dark-outline">
                {t.label}
              </span>
              <p
                className={`font-mono text-[20px] font-medium tabular-nums mt-1 ${
                  t.ok ? 'text-status-online' : 'text-accent'
                }`}
              >
                {loading ? '—' : t.actual}
              </p>
              <span className="font-mono text-[11px] text-light-outline dark:text-dark-outline tabular-nums">
                Target {t.target}
              </span>
            </div>
          ))}
        </div>
      </section>

      {/* Cost Breakdown + Architecture Summary */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className="lg:col-span-6 rounded-lg bg-light-surface dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant p-5">
          <h3 className="font-headline text-headline-md text-light-on-surface dark:text-dark-on-surface mb-3">
            Unit Economics & Telemetry
          </h3>
          <div className="grid grid-cols-2 gap-y-3 gap-x-6 font-body text-body-sm">
            <div>
              <span className="block text-light-outline dark:text-dark-outline text-[12px]">
                Cost / Resolved Call (USD)
              </span>
              <span className="font-mono text-[18px] font-medium text-light-on-surface dark:text-dark-on-surface tabular-nums">
                ${(metrics?.costPerResolvedCallUsd ?? 0).toFixed(5)}
              </span>
            </div>
            <div>
              <span className="block text-light-outline dark:text-dark-outline text-[12px]">
                Cost / Resolved Call (INR)
              </span>
              <span className="font-mono text-[18px] font-medium text-light-on-surface dark:text-dark-on-surface tabular-nums">
                ₹{(metrics?.costPerResolvedCallInr ?? 0).toFixed(2)}
              </span>
            </div>
            <div>
              <span className="block text-light-outline dark:text-dark-outline text-[12px]">
                P50 / P95 / Avg Latency
              </span>
              <span className="font-mono text-mono-sm text-light-on-surface dark:text-dark-on-surface tabular-nums">
                {metrics?.p50LatencyMs ?? 0}ms · {metrics?.p95LatencyMs ?? 0}ms · {metrics?.avgLatencyMs ?? 0}ms
              </span>
            </div>
            <div>
              <span className="block text-light-outline dark:text-dark-outline text-[12px]">
                Tokens (Prompt / Output)
              </span>
              <span className="font-mono text-mono-sm text-light-on-surface dark:text-dark-on-surface tabular-nums">
                {(metrics?.totalPromptTokens ?? 0).toLocaleString('en-IN')} /{' '}
                {(metrics?.totalOutputTokens ?? 0).toLocaleString('en-IN')}
              </span>
            </div>
            <div>
              <span className="block text-light-outline dark:text-dark-outline text-[12px]">
                TTS Chars / Live Audio
              </span>
              <span className="font-mono text-mono-sm text-light-on-surface dark:text-dark-on-surface tabular-nums">
                {(metrics?.totalTtsChars ?? 0).toLocaleString('en-IN')} chars ·{' '}
                {(metrics?.totalLiveAudioSeconds ?? 0).toFixed(1)}s
              </span>
            </div>
            <div>
              <span className="block text-light-outline dark:text-dark-outline text-[12px]">
                Barge-In / Tenant Blocks
              </span>
              <span className="font-mono text-mono-sm text-light-on-surface dark:text-dark-on-surface tabular-nums">
                {metrics?.bargeInInterrupts ?? 0} interrupts · {metrics?.blockedCrossTenantAttempts ?? 0} blocked
              </span>
            </div>
          </div>
        </section>

        <section className="lg:col-span-6 rounded-lg bg-light-surface dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant p-5">
          <h3 className="font-headline text-headline-md text-light-on-surface dark:text-dark-on-surface mb-3">
            Architecture & Latency Optimizations
          </h3>
          <ul className="space-y-2 font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
            <li>
              <strong className="text-light-on-surface dark:text-dark-on-surface font-medium">Streaming Voice Proxy:</strong>{' '}
              16kHz PCM mic input & 24kHz PCM playback over Express WebSocket with dual local RMS VAD + server interruption for sub-200ms barge-in cutoff.
            </li>
            <li>
              <strong className="text-light-on-surface dark:text-dark-on-surface font-medium">Low-Latency Tool Routing:</strong>{' '}
              Low thinking budget on chat turns keeps P95 turn latency low while running 16 deterministic server-side procurement & workflow tools.
            </li>
            <li>
              <strong className="text-light-on-surface dark:text-dark-on-surface font-medium">Deterministic Safety Guard:</strong>{' '}
              Constant-time caller PIN verification, cross-tenant scoping, destructive cancel gates, and post-generation false-confirmation interception.
            </li>
            <li>
              <strong className="text-light-on-surface dark:text-dark-on-surface font-medium">Controlled Self-Improvement:</strong>{' '}
              Immutable versioned KB/prompt snapshots with atomic disk persistence and 1-click rollback.
            </li>
          </ul>
        </section>
      </div>

      {/* Recent Instrumented Turn Traces */}
      <section className="rounded-lg bg-light-surface dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant overflow-hidden">
        <div className="px-5 py-3.5 border-b border-light-outline-variant dark:border-dark-outline-variant flex items-center justify-between">
          <h3 className="font-headline text-headline-md text-light-on-surface dark:text-dark-on-surface">
            Recent Turn Traces
          </h3>
          <span className="font-mono text-[11px] text-light-outline dark:text-dark-outline tabular-nums">
            Showing {metrics?.recentTurns.length ?? 0} latest
          </span>
        </div>
        {!metrics?.recentTurns.length ? (
          <p className="p-5 font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
            No turns recorded yet. Run the 10-scenario Test Suite or send a voice/text turn to inspect live latency and cost traces.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-light-outline-variant dark:border-dark-outline-variant text-light-outline dark:text-dark-outline font-label text-label-sm">
                  <th className="py-2.5 px-4 font-medium">Channel</th>
                  <th className="py-2.5 px-4 font-medium">Caller Snippet</th>
                  <th className="py-2.5 px-4 font-medium">Outcome</th>
                  <th className="py-2.5 px-4 font-medium text-right">Latency</th>
                  <th className="py-2.5 px-4 font-medium text-right">Cost</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-light-outline-variant dark:divide-dark-outline-variant font-body text-body-sm">
                {metrics.recentTurns.slice(0, 15).map((t) => (
                  <tr key={t.id}>
                    <td className="py-2 px-4 font-mono text-[11px] text-light-outline dark:text-dark-outline">
                      {t.channel}
                    </td>
                    <td className="py-2 px-4 text-light-on-surface dark:text-dark-on-surface max-w-xs truncate">
                      {t.userSnippet}
                    </td>
                    <td className="py-2 px-4 font-mono text-[11px]">
                      <span
                        className={
                          t.outcome === 'resolved'
                            ? 'text-status-online'
                            : t.outcome === 'error'
                              ? 'text-red-600 dark:text-red-400'
                              : 'text-accent'
                        }
                      >
                        {t.outcome}
                      </span>
                    </td>
                    <td className="py-2 px-4 text-right font-mono text-[12px] tabular-nums">
                      {t.latencyMs}ms
                    </td>
                    <td className="py-2 px-4 text-right font-mono text-[12px] tabular-nums">
                      ${t.costUsd.toFixed(5)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
