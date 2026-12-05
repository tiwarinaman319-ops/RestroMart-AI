import { useEffect, useState } from 'react';
import { VOICE_PRESETS } from '../types/procurement';
import type {
  ActiveDrawer,
  ArchitectGuardrails,
  CallerIdentityState,
  HubTab,
  MockScenario,
  SavedSession,
  SessionVars,
  ToolTraceEntry,
  VoiceSettings,
} from '../types/procurement';

interface WorkspaceDrawersProps {
  activeDrawer: ActiveDrawer;
  onClose: () => void;
  onOpenHubTab: (tab: HubTab) => void;
  // Identity
  identity: CallerIdentityState;
  onResetIdentity: () => void;
  onQuickVerifyIdentity: () => void;
  // History
  sessions: SavedSession[];
  onRestoreSession: (session: SavedSession) => void;
  onDeleteSession: (id: string) => void;
  // Debugger & Mock tools
  traces: ToolTraceEntry[];
  onClearTraces: () => void;
  mockToolsOn: boolean;
  mockScenario: MockScenario;
  onToggleMockTools: () => void;
  onChangeMockScenario: (scenario: MockScenario) => void;
  // Session Vars
  sessionVars: SessionVars;
  onUpdateSessionVars: (next: SessionVars) => void;
  // Voice settings
  voiceSettings: VoiceSettings;
  audioDevices: MediaDeviceInfo[];
  onUpdateVoiceSettings: (patch: Partial<VoiceSettings>) => void;
  onRefreshDevices: () => void;
  // Architect
  guardrails: ArchitectGuardrails;
  onUpdateGuardrails: (patch: Partial<ArchitectGuardrails>) => void;
  languageLabel: string;
}

const SCENARIOS: Array<{ id: MockScenario; label: string; desc: string }> = [
  { id: 'default', label: 'Standard corridor', desc: 'Normal mandi rates, open slots, live human desk' },
  { id: 'slot_conflict', label: 'Slot unavailable conflict', desc: 'Scenario 04 · Race condition before booking commit' },
  { id: 'api_timeout', label: 'API timeout (0 false confirm)', desc: 'Scenario 09 · Upstream gateway timeout recovery' },
  { id: 'transfer_failed', label: 'Human transfer unavailable', desc: 'Scenario 08 · Schedules fallback callback ticket' },
  { id: 'bid_war', label: 'Instant 3-vendor bid war', desc: 'Streams 3 competitive SOS quotes via SSE' },
  { id: 'price_spike', label: 'Mandi rain spike (+18%)', desc: 'Simulates sudden wholesale rate jump' },
  { id: 'low_stock', label: 'Low stock / stockout', desc: 'Tests zero-inventory fallback handling' },
];

export function WorkspaceDrawers({
  activeDrawer,
  onClose,
  onOpenHubTab,
  identity,
  onResetIdentity,
  onQuickVerifyIdentity,
  sessions,
  onRestoreSession,
  onDeleteSession,
  traces,
  onClearTraces,
  mockToolsOn,
  mockScenario,
  onToggleMockTools,
  onChangeMockScenario,
  sessionVars,
  onUpdateSessionVars,
  voiceSettings,
  audioDevices,
  onUpdateVoiceSettings,
  onRefreshDevices,
  guardrails,
  onUpdateGuardrails,
  languageLabel,
}: WorkspaceDrawersProps) {
  const [historySearch, setHistorySearch] = useState('');
  const [draftVars, setDraftVars] = useState<SessionVars>(sessionVars);
  const [expandedTraceId, setExpandedTraceId] = useState<string | null>(null);

  useEffect(() => {
    setDraftVars(sessionVars);
  }, [sessionVars, activeDrawer]);

  if (!activeDrawer) return null;

  const isLeftSide = activeDrawer === 'history' || activeDrawer === 'debugger';

  const titles: Record<Exclude<ActiveDrawer, null>, { title: string; subtitle: string }> = {
    history: {
      title: 'Voice & Order History',
      subtitle: `${sessionVars.businessName} · ${sessionVars.buyerId}`,
    },
    debugger: {
      title: 'Function Call Debugger',
      subtitle: 'Live Gemini tool traces, MCP RPCs & fault injection',
    },
    vars: {
      title: 'Session Variables',
      subtitle: 'Tenant-scoped context injected into every Gemini turn',
    },
    voice: {
      title: 'Voice Settings',
      subtitle: 'Gemini Live audio, barge-in VAD & TTS playback',
    },
    architect: {
      title: 'Architect Guardrails',
      subtitle: 'Identity checks, safe-write gates & self-improvement loop',
    },
  };

  const filteredSessions = sessions.filter((s) =>
    `${s.title} ${s.language}`.toLowerCase().includes(historySearch.trim().toLowerCase()),
  );

  const handleSaveVars = (e: React.FormEvent) => {
    e.preventDefault();
    onUpdateSessionVars(draftVars);
    onClose();
  };

  return (
    <div className="fixed inset-0 top-14 z-40 flex">
      <button
        type="button"
        aria-label="Close panel"
        onClick={onClose}
        className="fixed inset-0 top-14 bg-black/15 dark:bg-black/45 cursor-default"
      />

      <div
        role="dialog"
        aria-label={titles[activeDrawer].title}
        className={`relative z-10 w-full max-w-md bg-light-surface dark:bg-dark-surface border-light-outline-variant dark:border-dark-outline-variant h-full flex flex-col shadow-sm ${
          isLeftSide ? 'mr-auto border-r' : 'ml-auto border-l'
        }`}
      >
        <header className="px-5 py-4 border-b border-light-outline-variant dark:border-dark-outline-variant flex items-start justify-between gap-3 shrink-0">
          <div>
            <h2 className="font-headline text-headline-md text-light-on-surface dark:text-dark-on-surface">
              {titles[activeDrawer].title}
            </h2>
            <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant mt-0.5 tabular-nums">
              {titles[activeDrawer].subtitle}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close drawer"
            className="p-1.5 rounded-[8px] text-light-on-surface-variant dark:text-dark-on-surface-variant hover:bg-light-surface-container dark:hover:bg-dark-surface-container cursor-pointer"
          >
            <span className="material-symbols-outlined text-[18px]">close</span>
          </button>
        </header>

        <div className="flex-1 overflow-y-auto thin-scroll p-5">
          {/* HISTORY */}
          {activeDrawer === 'history' && (
            <div className="flex flex-col gap-4">
              <input
                type="search"
                value={historySearch}
                onChange={(e) => setHistorySearch(e.target.value)}
                placeholder="Search past transcripts or languages…"
                className="w-full rounded-[8px] border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low dark:bg-dark-surface-container-low px-3 py-2 font-body text-body-sm text-light-on-surface dark:text-dark-on-surface focus:outline-none focus:ring-2 focus:ring-accent/30"
              />
              {filteredSessions.length === 0 ? (
                <p className="font-body text-body-sm text-light-outline dark:text-dark-outline py-6 text-center">
                  No saved conversations match your search.
                </p>
              ) : (
                <div className="divide-y divide-light-outline-variant dark:divide-dark-outline-variant">
                  {filteredSessions.map((sess) => (
                    <div key={sess.id} className="py-3 first:pt-0 flex items-start justify-between gap-3">
                      <button
                        type="button"
                        onClick={() => {
                          onRestoreSession(sess);
                          onClose();
                        }}
                        className="text-left flex-1 min-w-0 group cursor-pointer"
                      >
                        <p className="font-title text-body-md font-medium text-light-on-surface dark:text-dark-on-surface group-hover:text-accent dark:group-hover:text-dark-primary transition-colors truncate">
                          {sess.title}
                        </p>
                        <p className="font-body text-[12px] text-light-on-surface-variant dark:text-dark-on-surface-variant mt-0.5 tabular-nums">
                          {sess.updatedAt} · {sess.language} · {sess.messageCount} turns
                        </p>
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteSession(sess.id)}
                        aria-label={`Delete ${sess.title}`}
                        className="p-1 text-light-outline dark:text-dark-outline hover:text-light-error dark:hover:text-dark-error cursor-pointer"
                      >
                        <span className="material-symbols-outlined text-[16px]">delete</span>
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* DEBUGGER */}
          {activeDrawer === 'debugger' && (
            <div className="flex flex-col gap-5">
              {/* Quick shortcuts into Eval, MCP, Observability */}
              <div className="flex flex-wrap gap-2">
                {(
                  [
                    { tab: 'tests', label: '10-Test Suite' },
                    { tab: 'observability', label: 'Cost & Latency' },
                    { tab: 'knowledge_mcp', label: 'KB & MCP' },
                    { tab: 'improve', label: 'Self-Improve' },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.tab}
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenHubTab(item.tab);
                    }}
                    className="px-3 py-1 rounded-full border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low dark:bg-dark-surface-container-low font-label text-label-sm text-light-on-surface dark:text-dark-on-surface hover:bg-light-surface-container dark:hover:bg-dark-surface-container cursor-pointer"
                  >
                    {item.label} →
                  </button>
                ))}
              </div>

              {/* Mock tools & fault injection selector */}
              <div className="rounded-lg border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low dark:bg-dark-surface-container-low p-3.5">
                <div className="flex items-center justify-between gap-2 mb-2">
                  <span className="font-title text-title-sm text-light-on-surface dark:text-dark-on-surface">
                    Fault Injection & Scenarios
                  </span>
                  <button
                    type="button"
                    onClick={onToggleMockTools}
                    className={`px-2.5 py-0.5 rounded-[6px] font-label text-label-sm cursor-pointer ${
                      mockToolsOn
                        ? 'bg-accent text-white'
                        : 'bg-light-surface-container dark:bg-dark-surface-container text-light-on-surface-variant dark:text-dark-on-surface-variant'
                    }`}
                  >
                    {mockToolsOn ? 'Mock On' : 'Mock Off'}
                  </button>
                </div>
                <div className="flex flex-col gap-1">
                  {SCENARIOS.map((sc) => (
                    <label
                      key={sc.id}
                      className={`flex items-start gap-2.5 p-2 rounded-[6px] cursor-pointer transition-colors ${
                        mockToolsOn && mockScenario === sc.id
                          ? 'bg-light-surface dark:bg-dark-surface border border-light-outline-variant dark:border-dark-outline-variant'
                          : 'hover:bg-light-surface-container/60 dark:hover:bg-dark-surface-container/60'
                      }`}
                    >
                      <input
                        type="radio"
                        name="mockScenario"
                        checked={mockScenario === sc.id}
                        onChange={() => {
                          onChangeMockScenario(sc.id);
                          if (!mockToolsOn) onToggleMockTools();
                        }}
                        className="mt-0.5 text-accent focus:ring-accent"
                      />
                      <div>
                        <span className="block font-label text-body-sm text-light-on-surface dark:text-dark-on-surface">
                          {sc.label}
                        </span>
                        <span className="block font-body text-[12px] text-light-on-surface-variant dark:text-dark-on-surface-variant">
                          {sc.desc}
                        </span>
                      </div>
                    </label>
                  ))}
                </div>
              </div>

              {/* Trace list */}
              <div>
                <div className="flex items-center justify-between mb-2">
                  <span className="font-title text-title-sm text-light-on-surface dark:text-dark-on-surface tabular-nums">
                    Execution Traces ({traces.length})
                  </span>
                  {traces.length > 0 && (
                    <button
                      type="button"
                      onClick={onClearTraces}
                      className="font-label text-label-sm text-light-outline dark:text-dark-outline hover:text-light-on-surface dark:hover:text-dark-on-surface cursor-pointer"
                    >
                      Clear
                    </button>
                  )}
                </div>

                {traces.length === 0 ? (
                  <p className="font-body text-body-sm text-light-outline dark:text-dark-outline py-6 text-center">
                    No function calls recorded yet.
                  </p>
                ) : (
                  <div className="divide-y divide-light-outline-variant dark:divide-dark-outline-variant">
                    {traces.map((tr) => {
                      const isOpen = expandedTraceId === tr.id;
                      return (
                        <div key={tr.id} className="py-2.5">
                          <button
                            type="button"
                            onClick={() => setExpandedTraceId(isOpen ? null : tr.id)}
                            className="w-full text-left flex items-center justify-between gap-2 cursor-pointer"
                          >
                            <div className="min-w-0">
                              <span className="font-mono text-mono-sm text-light-on-surface dark:text-dark-on-surface block truncate">
                                {tr.toolName}()
                              </span>
                              <span className="font-mono text-[11px] text-light-outline dark:text-dark-outline tabular-nums">
                                {tr.timestamp} · {tr.source} · {tr.durationMs}ms
                                {tr.receiptId ? ` · ${tr.receiptId}` : ''}
                                {tr.gated ? ' · gated' : ''}
                                {tr.mocked ? ' · mock' : ''}
                              </span>
                            </div>
                            <span
                              className={`font-mono text-[11px] shrink-0 ${
                                tr.status === 'ok'
                                  ? 'text-status-online'
                                  : tr.status === 'blocked'
                                  ? 'text-accent'
                                  : 'text-light-error dark:text-dark-error'
                              }`}
                            >
                              {tr.status === 'ok' ? '200 OK' : tr.status === 'blocked' ? 'BLOCKED' : 'ERR'}
                            </span>
                          </button>
                          {isOpen && (
                            <div className="mt-2 flex flex-col gap-2">
                              <pre className="rounded-[6px] bg-light-surface-container dark:bg-dark-surface-container p-2.5 font-mono text-[11px] text-light-on-surface dark:text-dark-on-surface overflow-x-auto">
                                {`args: ${JSON.stringify(tr.args, null, 2)}`}
                              </pre>
                              <pre className="rounded-[6px] bg-light-surface-container dark:bg-dark-surface-container p-2.5 font-mono text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant overflow-x-auto">
                                {`result: ${JSON.stringify(tr.result, null, 2)}`}
                              </pre>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* SESSION VARS */}
          {activeDrawer === 'vars' && (
            <form onSubmit={handleSaveVars} className="flex flex-col gap-4">
              {/* Caller Identity Status */}
              <div className="rounded-lg border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low dark:bg-dark-surface-container-low p-3.5 flex items-center justify-between gap-3">
                <div>
                  <span className="font-title text-body-sm font-medium text-light-on-surface dark:text-dark-on-surface block">
                    Caller Identity: {identity.verified ? 'Verified' : 'Unverified'}
                  </span>
                  <span className="font-mono text-[11px] text-light-outline dark:text-dark-outline tabular-nums">
                    {identity.verified
                      ? `Verified ${identity.verifiedAt} (${identity.method})`
                      : 'PIN 2408 · Mobile last-4 8842'}
                  </span>
                </div>
                {identity.verified ? (
                  <button
                    type="button"
                    onClick={onResetIdentity}
                    className="px-3 py-1 rounded-full border border-light-outline-variant dark:border-dark-outline-variant font-label text-label-sm text-light-on-surface dark:text-dark-on-surface cursor-pointer"
                  >
                    Lock
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={onQuickVerifyIdentity}
                    className="px-3 py-1 rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary font-label text-label-sm cursor-pointer"
                  >
                    Verify
                  </button>
                )}
              </div>

              <label className="flex flex-col gap-1">
                <span className="font-mono text-mono-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  role
                </span>
                <select
                  value={draftVars.role}
                  onChange={(e) =>
                    setDraftVars({ ...draftVars, role: e.target.value as 'BUYER' | 'SUPPLIER' })
                  }
                  className="rounded-[8px] border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low dark:bg-dark-surface-container-low px-3 py-2 font-body text-body-sm text-light-on-surface dark:text-dark-on-surface"
                >
                  <option value="BUYER">BUYER (Restaurant / Hotel Kitchen)</option>
                  <option value="SUPPLIER">SUPPLIER (Verified Mandi / Dispatch Vendor)</option>
                </select>
              </label>

              <label className="flex flex-col gap-1">
                <span className="font-mono text-mono-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  business_name
                </span>
                <input
                  type="text"
                  value={draftVars.businessName}
                  onChange={(e) => setDraftVars({ ...draftVars, businessName: e.target.value })}
                  className="rounded-[8px] border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low dark:bg-dark-surface-container-low px-3 py-2 font-body text-body-sm text-light-on-surface dark:text-dark-on-surface"
                />
              </label>

              <label className="flex flex-col gap-1">
                <span className="font-mono text-mono-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  buyer_id (tenant scope)
                </span>
                <input
                  type="text"
                  value={draftVars.buyerId}
                  onChange={(e) => setDraftVars({ ...draftVars, buyerId: e.target.value })}
                  className="rounded-[8px] border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low dark:bg-dark-surface-container-low px-3 py-2 font-mono text-body-sm text-light-on-surface dark:text-dark-on-surface"
                />
              </label>

              <div className="grid grid-cols-2 gap-3">
                <label className="flex flex-col gap-1">
                  <span className="font-mono text-mono-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    locality
                  </span>
                  <input
                    type="text"
                    value={draftVars.locality}
                    onChange={(e) => setDraftVars({ ...draftVars, locality: e.target.value })}
                    className="rounded-[8px] border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low dark:bg-dark-surface-container-low px-3 py-2 font-body text-body-sm text-light-on-surface dark:text-dark-on-surface"
                  />
                </label>

                <label className="flex flex-col gap-1">
                  <span className="font-mono text-mono-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    radius
                  </span>
                  <input
                    type="text"
                    value={draftVars.radiusKm}
                    onChange={(e) => setDraftVars({ ...draftVars, radiusKm: e.target.value })}
                    className="rounded-[8px] border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low dark:bg-dark-surface-container-low px-3 py-2 font-mono text-body-sm text-light-on-surface dark:text-dark-on-surface"
                  />
                </label>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <label className="flex flex-col gap-1">
                  <span className="font-mono text-mono-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    target_sla_mins
                  </span>
                  <input
                    type="number"
                    min={10}
                    max={180}
                    value={draftVars.deliverySlaMins}
                    onChange={(e) =>
                      setDraftVars({ ...draftVars, deliverySlaMins: Number(e.target.value) || 35 })
                    }
                    className="rounded-[8px] border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low dark:bg-dark-surface-container-low px-3 py-2 font-mono text-body-sm text-light-on-surface dark:text-dark-on-surface tabular-nums"
                  />
                </label>

                <label className="flex flex-col gap-1">
                  <span className="font-mono text-mono-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    khata_limit_inr
                  </span>
                  <input
                    type="number"
                    step={5000}
                    min={10000}
                    value={draftVars.creditLimitInr}
                    onChange={(e) =>
                      setDraftVars({ ...draftVars, creditLimitInr: Number(e.target.value) || 75000 })
                    }
                    className="rounded-[8px] border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low dark:bg-dark-surface-container-low px-3 py-2 font-mono text-body-sm text-light-on-surface dark:text-dark-on-surface tabular-nums"
                  />
                </label>
              </div>

              <div className="pt-2 flex items-center gap-2">
                <button
                  type="submit"
                  className="px-4 py-2 rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary font-label text-label-sm hover:opacity-90 cursor-pointer"
                >
                  Apply to session
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 rounded-full border border-light-outline-variant dark:border-dark-outline-variant font-label text-label-sm text-light-on-surface dark:text-dark-on-surface hover:bg-light-surface-container dark:hover:bg-dark-surface-container cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            </form>
          )}

          {/* VOICE SETTINGS */}
          {activeDrawer === 'voice' && (
            <div className="flex flex-col gap-5">
              <div>
                <h3 className="font-title text-title-sm text-light-on-surface dark:text-dark-on-surface mb-2">
                  Gemini Voice Profile
                </h3>
                <div className="divide-y divide-light-outline-variant dark:divide-dark-outline-variant border border-light-outline-variant dark:border-dark-outline-variant rounded-lg">
                  {VOICE_PRESETS.map((v) => {
                    const active = voiceSettings.voiceName === v.id;
                    return (
                      <button
                        key={v.id}
                        type="button"
                        onClick={() => onUpdateVoiceSettings({ voiceName: v.id })}
                        className={`w-full text-left px-3.5 py-2.5 flex items-center justify-between gap-2 transition-colors cursor-pointer first:rounded-t-lg last:rounded-b-lg ${
                          active
                            ? 'bg-light-surface-container dark:bg-dark-surface-container'
                            : 'hover:bg-light-surface-container-low dark:hover:bg-dark-surface-container-low'
                        }`}
                      >
                        <div>
                          <span className="block font-label text-label-lg text-light-on-surface dark:text-dark-on-surface">
                            {v.name}
                          </span>
                          <span className="block font-body text-[12px] text-light-on-surface-variant dark:text-dark-on-surface-variant">
                            {v.tone}
                          </span>
                        </div>
                        {active && (
                          <span className="material-symbols-outlined text-[16px] text-accent dark:text-dark-primary">
                            check
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <span className="font-title text-title-sm text-light-on-surface dark:text-dark-on-surface">
                    Microphone Input
                  </span>
                  <button
                    type="button"
                    onClick={onRefreshDevices}
                    className="font-label text-label-sm text-accent dark:text-dark-primary hover:underline cursor-pointer"
                  >
                    Refresh
                  </button>
                </div>
                <select
                  value={voiceSettings.inputDeviceId}
                  onChange={(e) => onUpdateVoiceSettings({ inputDeviceId: e.target.value })}
                  className="w-full rounded-[8px] border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low dark:bg-dark-surface-container-low px-3 py-2 font-body text-body-sm text-light-on-surface dark:text-dark-on-surface"
                >
                  <option value="">Default Kitchen Mic</option>
                  {audioDevices.map((d, i) => (
                    <option key={d.deviceId || i} value={d.deviceId}>
                      {d.label || `Microphone ${i + 1}`}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex flex-col gap-3 border-t border-light-outline-variant dark:border-dark-outline-variant pt-4">
                <label className="flex items-center justify-between gap-3 cursor-pointer">
                  <div>
                    <span className="block font-label text-label-lg text-light-on-surface dark:text-dark-on-surface">
                      Instant barge-in (VAD)
                    </span>
                    <span className="block font-body text-[12px] text-light-on-surface-variant dark:text-dark-on-surface-variant">
                      Halt playback immediately when caller speaks
                    </span>
                  </div>
                  <input
                    type="checkbox"
                    checked={voiceSettings.bargeInEnabled}
                    onChange={(e) => onUpdateVoiceSettings({ bargeInEnabled: e.target.checked })}
                    className="rounded border-light-outline-variant text-accent focus:ring-accent"
                  />
                </label>

                <label className="flex items-center justify-between gap-3 cursor-pointer">
                  <div>
                    <span className="block font-label text-label-lg text-light-on-surface dark:text-dark-on-surface">
                      Auto-speak text replies
                    </span>
                    <span className="block font-body text-[12px] text-light-on-surface-variant dark:text-dark-on-surface-variant">
                      Synthesize replies aloud via Gemini 3.8 TTS
                    </span>
                  </div>
                  <input
                    type="checkbox"
                    checked={voiceSettings.autoSpeakReplies}
                    onChange={(e) => onUpdateVoiceSettings({ autoSpeakReplies: e.target.checked })}
                    className="rounded border-light-outline-variant text-accent focus:ring-accent"
                  />
                </label>

                <label className="flex items-center justify-between gap-3 cursor-pointer">
                  <div>
                    <span className="block font-label text-label-lg text-light-on-surface dark:text-dark-on-surface">
                      Kitchen noise suppression
                    </span>
                    <span className="block font-body text-[12px] text-light-on-surface-variant dark:text-dark-on-surface-variant">
                      Reduces exhaust hood and tawa ambient noise
                    </span>
                  </div>
                  <input
                    type="checkbox"
                    checked={voiceSettings.noiseSuppression}
                    onChange={(e) => onUpdateVoiceSettings({ noiseSuppression: e.target.checked })}
                    className="rounded border-light-outline-variant text-accent focus:ring-accent"
                  />
                </label>

                <label className="flex items-center justify-between gap-3 cursor-pointer">
                  <div>
                    <span className="block font-label text-label-lg text-light-on-surface dark:text-dark-on-surface">
                      Echo cancellation
                    </span>
                    <span className="block font-body text-[12px] text-light-on-surface-variant dark:text-dark-on-surface-variant">
                      Prevents barge-in feedback on speakerphone
                    </span>
                  </div>
                  <input
                    type="checkbox"
                    checked={voiceSettings.echoCancellation}
                    onChange={(e) => onUpdateVoiceSettings({ echoCancellation: e.target.checked })}
                    className="rounded border-light-outline-variant text-accent focus:ring-accent"
                  />
                </label>
              </div>

              <div className="border-t border-light-outline-variant dark:border-dark-outline-variant pt-4 flex items-center justify-between gap-3">
                <div>
                  <span className="block font-label text-label-lg text-light-on-surface dark:text-dark-on-surface">
                    Appearance
                  </span>
                  <span className="block font-body text-[12px] text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    Light acoustic studio or espresso dark mode
                  </span>
                </div>
                <div className="inline-flex rounded-[8px] bg-light-surface-container dark:bg-dark-surface-container p-0.5">
                  {(['light', 'dark'] as const).map((t) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => onUpdateVoiceSettings({ theme: t })}
                      className={`px-2.5 py-1 rounded-[6px] font-label text-label-sm capitalize cursor-pointer ${
                        voiceSettings.theme === t
                          ? 'bg-light-surface dark:bg-dark-surface text-light-on-surface dark:text-dark-on-surface shadow-xs'
                          : 'text-light-on-surface-variant dark:text-dark-on-surface-variant'
                      }`}
                    >
                      {t}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* ARCHITECT GUARDRAILS */}
          {activeDrawer === 'architect' && (
            <div className="flex flex-col gap-5">
              <div className="flex flex-col divide-y divide-light-outline-variant dark:divide-dark-outline-variant border border-light-outline-variant dark:border-dark-outline-variant rounded-lg">
                {(
                  [
                    {
                      key: 'requireIdentityForMutations',
                      title: 'Verify Caller Identity First',
                      desc: 'Require 4-digit PIN (2408) or mobile last-4 (8842) before booking, rescheduling, cancelling, or settling invoices.',
                    },
                    {
                      key: 'confirmOrderCancellation',
                      title: 'Confirm Order Cancellations',
                      desc: 'Hold destructive cancel_delivery_order() behind an inline buyer confirmation card.',
                    },
                    {
                      key: 'confirmSosBroadcast',
                      title: 'Confirm Urgent SOS Broadcasts',
                      desc: 'Hold broadcast_sos_poll() behind an editable inline confirmation card.',
                    },
                    {
                      key: 'confirmKhataSettlement',
                      title: 'Confirm UPI Khata Settlements',
                      desc: 'Require explicit tap on Confirm UPI before marking 7-day Udhaar invoices paid.',
                    },
                    {
                      key: 'confirmHandoverPin',
                      title: 'Verify 4-Digit Handover PIN',
                      desc: 'Gate delivery acknowledgement behind OTP verification card.',
                    },
                    {
                      key: 'confirmDealChat',
                      title: 'Confirm 1-on-1 Deal Offers',
                      desc: 'Allow buyer to review or adjust offer ₹ price before opening vendor chat.',
                    },
                  ] as const
                ).map((item) => (
                  <label
                    key={item.key}
                    className="flex items-start justify-between gap-3 p-3.5 cursor-pointer"
                  >
                    <div>
                      <span className="block font-title text-body-sm font-medium text-light-on-surface dark:text-dark-on-surface">
                        {item.title}
                      </span>
                      <span className="block font-body text-[12px] text-light-on-surface-variant dark:text-dark-on-surface-variant mt-0.5">
                        {item.desc}
                      </span>
                    </div>
                    <input
                      type="checkbox"
                      checked={guardrails[item.key]}
                      onChange={(e) => onUpdateGuardrails({ [item.key]: e.target.checked })}
                      className="mt-1 rounded border-light-outline-variant text-architect-blue focus:ring-architect-blue"
                    />
                  </label>
                ))}
              </div>

              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenHubTab('improve');
                }}
                className="w-full px-4 py-2.5 rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary font-label text-label-sm hover:opacity-90 cursor-pointer"
              >
                Open Self-Improving Agent Loop →
              </button>

              <div>
                <h3 className="font-title text-title-sm text-light-on-surface dark:text-dark-on-surface mb-2">
                  Active Context Snapshot
                </h3>
                <pre className="rounded-lg bg-light-surface-container dark:bg-dark-surface-container p-3 font-mono text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant whitespace-pre-wrap leading-relaxed">
{`model_chat: gemini-4-hydrogen
model_live: gemini-4-live (v1beta)
model_tts:  gemini-3.8-flash-lite-tts
mcp_server: POST /api/mcp (JSON-RPC 2.0)
language:   ${languageLabel}
tenant:     ${sessionVars.buyerId} (strict isolation)
verified:   ${identity.verified ? 'YES' : 'NO'}
false_conf: ZERO-TRUST VERIFIER ACTIVE`}
                </pre>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
