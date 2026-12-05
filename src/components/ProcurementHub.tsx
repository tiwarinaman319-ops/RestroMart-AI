import { useCallback, useEffect, useState } from 'react';
import type {
  AuthUser,
  CallerIdentityState,
  DeliveryBooking,
  DeliverySlot,
  HandoverOrder,
  HandoffTicket,
  HubTab,
  KhataInvoice,
  MandiQuoteItem,
  MockScenario,
  PaymentOrderRecord,
  RazorpayStatusInfo,
  SessionVars,
  SosPollCardData,
} from '../types/procurement';
import {
  KnowledgeMcpTab,
  ObservabilityTab,
  SelfImproveTab,
  TestSuiteTab,
} from './EvalAndImproveTabs';
import { VendorsTab } from './VendorsTab';

interface HubSnapshot {
  polls: SosPollCardData[];
  orders: HandoverOrder[];
  bookings: DeliveryBooking[];
  slots: DeliverySlot[];
  invoices: KhataInvoice[];
  handoffs: HandoffTicket[];
  totalOutstandingInr: number;
  mandiSnapshot: MandiQuoteItem[];
  activeConfigVersion: number;
  geminiConfigured?: boolean;
}

interface ProcurementHubProps {
  activeTab: HubTab;
  onTabChange: (tab: HubTab) => void;
  sessionId: string;
  sessionVars: SessionVars;
  identity: CallerIdentityState;
  authUser: AuthUser | null;
  authToken: string | null;
  onOpenAuth: (mode: 'signin' | 'signup', role?: 'BUYER' | 'SUPPLIER') => void;
  onVerifyIdentity: (code: string) => Promise<{ verified: boolean; message: string; verifiedAt?: string }>;
  onReturnToAssistant: (prefillPrompt?: string) => void;
  onRunScenarioInAssistant: (prompt: string, mockScenario?: MockScenario) => void;
  onSettleInvoice: (invoiceId: string) => Promise<void>;
  onOpenRazorpay: (opts?: {
    orderId?: string;
    invoiceId?: string;
    amountInr?: number;
    vendorName?: string;
    vendorUpi?: string;
    description?: string;
    copyOnly?: boolean;
    forceDemo?: boolean;
  }) => Promise<PaymentOrderRecord | null>;
  paymentRefreshSeq?: number;
  onNotify: (msg: string) => void;
}

const HUB_TABS: Array<{ id: HubTab; label: string }> = [
  { id: 'overview', label: 'Deliveries & SOS' },
  { id: 'vendors', label: 'Vendors' },
  { id: 'mandi', label: 'Mandi Rates' },
  { id: 'khata', label: 'Khata & Pay' },
  { id: 'knowledge_mcp', label: 'KB & MCP' },
  { id: 'tests', label: 'Test Suite (10)' },
  { id: 'improve', label: 'Self-Improve' },
  { id: 'observability', label: 'Observability' },
];

export function ProcurementHub({
  activeTab,
  onTabChange,
  sessionId,
  sessionVars,
  identity,
  authUser,
  authToken,
  onOpenAuth,
  onVerifyIdentity,
  onReturnToAssistant,
  onRunScenarioInAssistant,
  onSettleInvoice,
  onOpenRazorpay,
  paymentRefreshSeq = 0,
  onNotify,
}: ProcurementHubProps) {
  const [snapshot, setSnapshot] = useState<HubSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [settlingId, setSettlingId] = useState<string | null>(null);

  // Booking workflow UI state
  const [showBookForm, setShowBookForm] = useState(false);
  const [bookItem, setBookItem] = useState('Fresh Malai Paneer');
  const [bookQty, setBookQty] = useState('15');
  const [bookUnit, setBookUnit] = useState('kg');
  const [bookSlotId, setBookSlotId] = useState('');
  const [bookingBusy, setBookingBusy] = useState<string | null>(null);
  const [rescheduleTarget, setRescheduleTarget] = useState<string | null>(null);
  const [rescheduleSlotId, setRescheduleSlotId] = useState('');
  const [confirmCancelId, setConfirmCancelId] = useState<string | null>(null);
  const [pinInput, setPinInput] = useState('');
  const [verifyingPin, setVerifyingPin] = useState(false);

  // Direct Support Ticket form state
  const [showTicketForm, setShowTicketForm] = useState(false);
  const [ticketReason, setTicketReason] = useState('');
  const [ticketUrgency, setTicketUrgency] = useState<'normal' | 'high' | 'critical'>('normal');
  const [ticketSummary, setTicketSummary] = useState('');
  const [ticketCallbackOnly, setTicketCallbackOnly] = useState(false);
  const [ticketBusy, setTicketBusy] = useState(false);

  // Direct SOS Poll creation & live bid acceptance state
  const [showPollForm, setShowPollForm] = useState(false);
  const [pollItem, setPollItem] = useState('Fresh Malai Paneer');
  const [pollQty, setPollQty] = useState('20');
  const [pollUnit, setPollUnit] = useState('kg');
  const [pollTargetPrice, setPollTargetPrice] = useState('');
  const [pollBusyId, setPollBusyId] = useState<string | null>(null);

  // Razorpay demo payment link & transaction history state
  const [razorpayTxs, setRazorpayTxs] = useState<PaymentOrderRecord[]>([]);
  const [razorpayStatus, setRazorpayStatus] = useState<RazorpayStatusInfo | null>(null);
  const [showCustomPay, setShowCustomPay] = useState(false);
  const [demoVendor, setDemoVendor] = useState('Shree Ganesh Mandi');
  const [demoAmount, setDemoAmount] = useState('4850');
  const [demoDesc, setDemoDesc] = useState('Wholesale Fresh Produce & Malai Paneer (Demo)');
  const [lastPayLink, setLastPayLink] = useState<string | null>(null);
  const [payLinkBusy, setPayLinkBusy] = useState<string | null>(null);

  const loadSnapshot = useCallback(async () => {
    try {
      const qs = new URLSearchParams({
        buyerId: sessionVars.buyerId,
        sessionId,
      });
      const res = await fetch(`/api/state?${qs.toString()}`);
      if (res.ok) {
        const data = (await res.json()) as HubSnapshot;
        setSnapshot(data);
        const firstOpen = data.slots?.find((s) => s.status === 'available');
        if (firstOpen) {
          setBookSlotId((prev) => prev || firstOpen.id);
        }
      }
    } finally {
      setLoading(false);
    }
  }, [sessionVars.buyerId, sessionId]);

  const loadRazorpayTxs = useCallback(async () => {
    try {
      const qs = new URLSearchParams({ buyerId: sessionVars.buyerId, limit: '15' });
      const res = await fetch(`/api/payments/razorpay/transactions?${qs.toString()}`);
      if (res.ok) {
        const data = (await res.json()) as {
          transactions?: PaymentOrderRecord[];
          status?: RazorpayStatusInfo;
        };
        if (Array.isArray(data.transactions)) setRazorpayTxs(data.transactions);
        if (data.status) setRazorpayStatus(data.status);
      }
    } catch {
      // Keep previous list on transient network error
    }
  }, [sessionVars.buyerId]);

  useEffect(() => {
    void loadSnapshot();
  }, [loadSnapshot, activeTab, paymentRefreshSeq]);

  useEffect(() => {
    if (activeTab === 'khata') {
      void loadRazorpayTxs();
    }
  }, [activeTab, paymentRefreshSeq, loadRazorpayTxs]);

  // Auto-refresh arriving vendor bids while any SOS poll is live on overview or vendors tab
  const hasLivePoll = (snapshot?.polls || []).some((p) => p.status === 'live');
  useEffect(() => {
    if ((activeTab !== 'overview' && activeTab !== 'vendors') || !hasLivePoll) return;
    const timer = setInterval(() => {
      void loadSnapshot();
    }, 2500);
    return () => clearInterval(timer);
  }, [activeTab, hasLivePoll, loadSnapshot]);

  const handleSettle = async (invoiceId: string) => {
    setSettlingId(invoiceId);
    try {
      await onSettleInvoice(invoiceId);
      await loadSnapshot();
    } finally {
      setSettlingId(null);
    }
  };

  const handleQuickVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pinInput.trim()) return;
    setVerifyingPin(true);
    try {
      const res = await onVerifyIdentity(pinInput.trim());
      if (res.verified) {
        setPinInput('');
      }
      onNotify(res.message);
    } finally {
      setVerifyingPin(false);
    }
  };

  const handleBookSlot = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!identity.verified) {
      onNotify('Verify caller identity (PIN 2408 or mobile last-4 8842) before booking.');
      return;
    }
    setBookingBusy('new');
    try {
      const res = await fetch('/api/bookings/book', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sessionId,
          buyerId: sessionVars.buyerId,
          item: bookItem.trim(),
          quantity: Number(bookQty) || 10,
          unit: bookUnit.trim() || 'kg',
          slotId: bookSlotId || undefined,
          locality: sessionVars.locality,
        }),
      });
      const data = (await res.json()) as {
        confirmed?: boolean;
        booking?: DeliveryBooking;
        message?: string;
      };
      if (!res.ok || !data.confirmed || !data.booking) {
        onNotify(data.message || 'Booking could not be confirmed.');
        return;
      }
      setShowBookForm(false);
      await loadSnapshot();
      onNotify(`Booked ${data.booking.bookingId} · Receipt ${data.booking.receiptId}`);
    } finally {
      setBookingBusy(null);
    }
  };

  const handleReschedule = async (bookingId: string) => {
    if (!rescheduleSlotId) return;
    setBookingBusy(bookingId);
    try {
      const res = await fetch('/api/bookings/reschedule', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sessionId,
          buyerId: sessionVars.buyerId,
          bookingId,
          newSlotId: rescheduleSlotId,
        }),
      });
      const data = (await res.json()) as {
        confirmed?: boolean;
        booking?: DeliveryBooking;
        message?: string;
      };
      if (!res.ok || !data.confirmed || !data.booking) {
        onNotify(data.message || 'Reschedule failed.');
        return;
      }
      setRescheduleTarget(null);
      await loadSnapshot();
      onNotify(`Rescheduled ${bookingId} to ${data.booking.slotLabel} · ${data.booking.receiptId}`);
    } finally {
      setBookingBusy(null);
    }
  };

  const handleCancelBooking = async (bookingId: string) => {
    setBookingBusy(bookingId);
    try {
      const res = await fetch('/api/bookings/cancel', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sessionId,
          buyerId: sessionVars.buyerId,
          bookingId,
          reason: 'Cancelled by verified operator in Procurement Desk',
        }),
      });
      const data = (await res.json()) as {
        confirmed?: boolean;
        booking?: DeliveryBooking;
        message?: string;
      };
      if (!res.ok || !data.confirmed) {
        onNotify(data.message || 'Cancellation failed.');
        return;
      }
      setConfirmCancelId(null);
      await loadSnapshot();
      onNotify(`Cancelled ${bookingId} · Slot capacity released`);
    } finally {
      setBookingBusy(null);
    }
  };

  const handleRaiseTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanReason = ticketReason.trim();
    const cleanSummary = ticketSummary.trim();
    if (!cleanReason) {
      onNotify('Enter a short reason/subject for the ticket.');
      return;
    }
    setTicketBusy(true);
    try {
      const res = await fetch('/api/handoff', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sessionId,
          buyerId: sessionVars.buyerId,
          businessName: sessionVars.businessName,
          reason: cleanReason,
          urgency: ticketUrgency,
          summary: cleanSummary || `${cleanReason} — logged from Procurement Desk for ${sessionVars.businessName}.`,
          simulateTransferFailure: ticketCallbackOnly,
        }),
      });
      const data = (await res.json()) as { ticket?: HandoffTicket; error?: string };
      if (!res.ok || !data.ticket) {
        onNotify(data.error || 'Could not create ticket.');
        return;
      }
      setTicketReason('');
      setTicketSummary('');
      setTicketUrgency('normal');
      setTicketCallbackOnly(false);
      setShowTicketForm(false);
      await loadSnapshot();
      onNotify(
        `Ticket ${data.ticket.ticketId} saved (${data.ticket.status === 'callback_scheduled' ? `callback SLA ${data.ticket.callbackSlaMins}m` : data.ticket.agentName || data.ticket.queue})`,
      );
    } finally {
      setTicketBusy(false);
    }
  };

  const handleCreatePoll = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanItem = pollItem.trim();
    const qty = Number(pollQty);
    if (!cleanItem || !Number.isFinite(qty) || qty <= 0) {
      onNotify('Enter a valid item and positive quantity for the SOS poll.');
      return;
    }
    setPollBusyId('new');
    try {
      const res = await fetch('/api/sos/broadcast', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          item: cleanItem,
          quantity: qty,
          unit: pollUnit.trim() || undefined,
          targetPrice: pollTargetPrice.trim() ? Number(pollTargetPrice) : undefined,
          locality: sessionVars.locality,
          radiusLabel: sessionVars.radiusKm.replace('-', '–'),
          ttlMinutes: 30,
        }),
      });
      const data = (await res.json()) as { poll?: SosPollCardData; error?: string };
      if (!res.ok || !data.poll) {
        onNotify(data.error || 'Could not create SOS poll.');
        return;
      }
      setShowPollForm(false);
      setPollTargetPrice('');
      await loadSnapshot();
      onNotify(
        `SOS Poll ${data.poll.pollId} is live (${data.poll.quantity} ${data.poll.unit} ${data.poll.item} @ ₹${data.poll.targetPrice.toFixed(2)}/${data.poll.unit})`,
      );
    } finally {
      setPollBusyId(null);
    }
  };

  const handleLaunchDraftPoll = async (poll: SosPollCardData) => {
    setPollBusyId(poll.pollId);
    try {
      const res = await fetch('/api/sos/broadcast', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          pollId: poll.pollId,
          item: poll.item,
          quantity: poll.quantity,
          unit: poll.unit,
          targetPrice: poll.targetPrice,
          locality: poll.locality,
          radiusLabel: poll.radiusLabel,
          ttlMinutes: poll.ttlMinutes,
        }),
      });
      if (!res.ok) {
        onNotify('Could not broadcast draft SOS poll.');
        return;
      }
      await loadSnapshot();
      onNotify(`Draft ${poll.pollId} broadcasted — awaiting live supplier bids.`);
    } finally {
      setPollBusyId(null);
    }
  };

  const handleAcceptHubBid = async (pollId: string, bidId: string) => {
    setPollBusyId(bidId);
    try {
      const res = await fetch(`/api/sos/${encodeURIComponent(pollId)}/accept`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ bidId, buyerId: sessionVars.buyerId }),
      });
      const data = (await res.json()) as { order?: HandoverOrder; error?: string };
      if (!res.ok || !data.order) {
        onNotify(data.error || 'Could not accept bid.');
        return;
      }
      await loadSnapshot();
      onNotify(`Order ${data.order.orderId} dispatched · Handover PIN ${data.order.pin}`);
    } finally {
      setPollBusyId(null);
    }
  };

  const filteredMandi = (snapshot?.mandiSnapshot || []).filter((q) =>
    `${q.item} ${q.vendorName} ${q.grade}`.toLowerCase().includes(search.trim().toLowerCase()),
  );

  const activeBookings = (snapshot?.bookings || []).filter((b) => b.status !== 'cancelled');
  const openSlots = (snapshot?.slots || []).filter((s) => s.status === 'available');
  const activeOrders = (snapshot?.orders || []).filter((o) => o.status !== 'delivered');
  const livePolls = (snapshot?.polls || []).filter((p) => p.status === 'live');
  const availableCredit = Math.max(
    0,
    sessionVars.creditLimitInr - (snapshot?.totalOutstandingInr ?? 0),
  );

  return (
    <main className="flex-1 bg-light-surface-container-low dark:bg-dark-background overflow-y-auto">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8 flex flex-col gap-7">
        {/* Page Header */}
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-light-outline-variant dark:border-dark-outline-variant pb-6">
          <div>
            <p className="font-mono text-mono-sm text-light-outline dark:text-dark-outline tabular-nums">
              {sessionVars.buyerId} · {sessionVars.locality} ({sessionVars.radiusKm}) · Config v
              {snapshot?.activeConfigVersion ?? 1}
            </p>
            <h1 className="font-headline text-headline-lg text-light-on-surface dark:text-dark-on-surface mt-1">
              {sessionVars.businessName} Procurement Desk
            </h1>
          </div>

          <button
            type="button"
            onClick={() => onReturnToAssistant()}
            className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary font-label text-label-lg hover:opacity-90 transition-opacity cursor-pointer shrink-0"
          >
            <span className="material-symbols-outlined text-[18px]">graphic_eq</span>
            <span>Open Voice Assistant</span>
          </button>
        </div>

        {/* KPI Row */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="rounded-lg bg-light-surface dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant p-4">
            <span className="font-label text-label-sm text-light-outline dark:text-dark-outline">
              Scheduled Bookings
            </span>
            <p className="font-mono text-[22px] font-medium text-light-on-surface dark:text-dark-on-surface tabular-nums mt-1">
              {loading ? '—' : activeBookings.length}
            </p>
          </div>
          <div className="rounded-lg bg-light-surface dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant p-4">
            <span className="font-label text-label-sm text-light-outline dark:text-dark-outline">
              Active SOS / Incoming
            </span>
            <p className="font-mono text-[22px] font-medium text-light-on-surface dark:text-dark-on-surface tabular-nums mt-1">
              {loading ? '—' : `${livePolls.length} · ${activeOrders.length}`}
            </p>
          </div>
          <div className="rounded-lg bg-light-surface dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant p-4">
            <span className="font-label text-label-sm text-light-outline dark:text-dark-outline">
              7-Day Khata Due
            </span>
            <p className="font-mono text-[22px] font-medium text-light-on-surface dark:text-dark-on-surface tabular-nums mt-1">
              {loading ? '—' : `₹${(snapshot?.totalOutstandingInr ?? 0).toLocaleString('en-IN')}`}
            </p>
          </div>
          <div className="rounded-lg bg-light-surface dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant p-4">
            <span className="font-label text-label-sm text-light-outline dark:text-dark-outline">
              Available Credit
            </span>
            <p className="font-mono text-[22px] font-medium text-status-online tabular-nums mt-1">
              {loading ? '—' : `₹${availableCredit.toLocaleString('en-IN')}`}
            </p>
          </div>
        </div>

        {/* Segmented Filter Bar */}
        <div className="overflow-x-auto thin-scroll pb-1">
          <div className="inline-flex items-center gap-1 p-1 rounded-[10px] bg-light-surface-container dark:bg-dark-surface-container">
            {HUB_TABS.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => onTabChange(item.id)}
                className={`px-3.5 py-1.5 rounded-[7px] font-label text-label-sm transition-colors cursor-pointer whitespace-nowrap ${
                  activeTab === item.id
                    ? 'bg-light-surface dark:bg-dark-surface text-light-on-surface dark:text-dark-on-surface shadow-xs'
                    : 'text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>

        {/* Tab: Overview (Bookings + Handoffs + Arriving Orders + SOS Polls) */}
        {activeTab === 'overview' && (
          <div className="flex flex-col gap-6">
            {/* Scheduled Delivery Slot Bookings (Book / Reschedule / Cancel) */}
            <section className="rounded-lg bg-light-surface dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant p-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
                <div>
                  <h2 className="font-headline text-headline-md text-light-on-surface dark:text-dark-on-surface">
                    Scheduled Delivery Slot Bookings
                  </h2>
                  <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant mt-0.5">
                    Persisted Book, Reschedule & Cancel workflows with verified backend receipt IDs.
                  </p>
                </div>
                <div className="flex items-center gap-3 shrink-0">
                  <span
                    className={`font-mono text-[11px] ${
                      identity.verified ? 'text-status-online' : 'text-accent'
                    }`}
                  >
                    {identity.verified ? 'Caller Verified' : 'PIN Required for Writes'}
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowBookForm((v) => !v)}
                    className="px-3.5 py-1.5 rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary font-label text-label-sm hover:opacity-90 cursor-pointer"
                  >
                    {showBookForm ? 'Close' : 'Book Delivery Slot'}
                  </button>
                </div>
              </div>

              {!identity.verified && (
                <form
                  onSubmit={handleQuickVerify}
                  className="mb-4 rounded-md bg-light-surface-container-low dark:bg-dark-surface border border-light-outline-variant dark:border-dark-outline-variant px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-3"
                >
                  <span className="font-body text-[12px] text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    Verify identity before mutating bookings (demo PIN{' '}
                    <span className="font-mono text-light-on-surface dark:text-dark-on-surface">2408</span> or phone last-4{' '}
                    <span className="font-mono text-light-on-surface dark:text-dark-on-surface">
                      {identity.phoneLast4Hint}
                    </span>
                    ).
                  </span>
                  <div className="flex items-center gap-2">
                    <input
                      type="password"
                      inputMode="numeric"
                      maxLength={4}
                      value={pinInput}
                      onChange={(e) => setPinInput(e.target.value.replace(/\D/g, '').slice(0, 4))}
                      placeholder="4-digit PIN"
                      className="w-28 rounded-[8px] border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface-container-low px-2.5 py-1 font-mono text-mono-sm text-light-on-surface dark:text-dark-on-surface"
                    />
                    <button
                      type="submit"
                      disabled={verifyingPin || pinInput.length < 4}
                      className="px-3 py-1 rounded-full border border-light-outline-variant dark:border-dark-outline-variant font-label text-label-sm text-light-on-surface dark:text-dark-on-surface hover:bg-light-surface-container dark:hover:bg-dark-surface-container disabled:opacity-45 cursor-pointer"
                    >
                      {verifyingPin ? 'Checking…' : 'Verify'}
                    </button>
                  </div>
                </form>
              )}

              {showBookForm && (
                <form
                  onSubmit={handleBookSlot}
                  className="mb-4 rounded-md bg-light-surface-container-low dark:bg-dark-surface border border-light-outline-variant dark:border-dark-outline-variant p-4 grid grid-cols-1 sm:grid-cols-12 gap-3"
                >
                  <input
                    type="text"
                    required
                    value={bookItem}
                    onChange={(e) => setBookItem(e.target.value)}
                    placeholder="Item name"
                    className="sm:col-span-4 rounded-[8px] border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface-container-low px-3 py-1.5 font-body text-body-sm text-light-on-surface dark:text-dark-on-surface"
                  />
                  <input
                    type="number"
                    min={1}
                    required
                    value={bookQty}
                    onChange={(e) => setBookQty(e.target.value)}
                    className="sm:col-span-2 rounded-[8px] border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface-container-low px-3 py-1.5 font-mono text-mono-sm text-light-on-surface dark:text-dark-on-surface"
                  />
                  <input
                    type="text"
                    value={bookUnit}
                    onChange={(e) => setBookUnit(e.target.value)}
                    className="sm:col-span-1 rounded-[8px] border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface-container-low px-2 py-1.5 font-mono text-mono-sm text-light-on-surface dark:text-dark-on-surface"
                  />
                  <select
                    value={bookSlotId}
                    onChange={(e) => setBookSlotId(e.target.value)}
                    className="sm:col-span-3 rounded-[8px] border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface-container-low px-2.5 py-1.5 font-body text-body-sm text-light-on-surface dark:text-dark-on-surface"
                  >
                    {openSlots.map((slot) => (
                      <option key={slot.id} value={slot.id}>
                        {slot.label} ({slot.capacityLeft} left)
                      </option>
                    ))}
                  </select>
                  <button
                    type="submit"
                    disabled={bookingBusy !== null}
                    className="sm:col-span-2 px-3 py-1.5 rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary font-label text-label-sm hover:opacity-90 disabled:opacity-50 cursor-pointer"
                  >
                    {bookingBusy === 'new' ? 'Booking…' : 'Confirm'}
                  </button>
                </form>
              )}

              <div className="divide-y divide-light-outline-variant dark:divide-dark-outline-variant">
                {(snapshot?.bookings || []).map((bk) => {
                  const isCancelled = bk.status === 'cancelled';
                  const isRescheduling = rescheduleTarget === bk.bookingId;
                  const isConfirmingCancel = confirmCancelId === bk.bookingId;
                  return (
                    <div key={bk.bookingId} className="py-3 first:pt-0 last:pb-0 flex flex-col gap-2">
                      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                        <div className="min-w-0">
                          <p className="font-title text-body-md font-medium text-light-on-surface dark:text-dark-on-surface">
                            {bk.quantity} {bk.unit} {bk.item} ·{' '}
                            <span className="font-mono text-mono-sm text-light-outline dark:text-dark-outline">
                              {bk.bookingId}
                            </span>
                          </p>
                          <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                            {bk.vendorName} · {bk.slotLabel} · ₹{bk.totalInr.toLocaleString('en-IN')}
                          </p>
                          <p className="font-mono text-[11px] text-light-outline dark:text-dark-outline tabular-nums mt-0.5">
                            Receipt {bk.receiptId} ·{' '}
                            <span
                              className={
                                isCancelled
                                  ? 'text-light-outline dark:text-dark-outline'
                                  : 'text-status-online'
                              }
                            >
                              {bk.status}
                            </span>
                          </p>
                        </div>

                        {!isCancelled && (
                          <div className="flex items-center gap-2 shrink-0">
                            <button
                              type="button"
                              disabled={!identity.verified || bookingBusy !== null}
                              onClick={() => {
                                setConfirmCancelId(null);
                                setRescheduleTarget(isRescheduling ? null : bk.bookingId);
                                const alt = openSlots.find((s) => s.id !== bk.slotId);
                                setRescheduleSlotId(alt?.id || openSlots[0]?.id || '');
                              }}
                              className="px-3 py-1 rounded-full border border-light-outline-variant dark:border-dark-outline-variant font-label text-label-sm text-light-on-surface dark:text-dark-on-surface hover:bg-light-surface-container dark:hover:bg-dark-surface-container disabled:opacity-45 cursor-pointer"
                            >
                              Reschedule
                            </button>
                            <button
                              type="button"
                              disabled={!identity.verified || bookingBusy !== null}
                              onClick={() => {
                                setRescheduleTarget(null);
                                setConfirmCancelId(isConfirmingCancel ? null : bk.bookingId);
                              }}
                              className="px-3 py-1 rounded-full border border-light-outline-variant dark:border-dark-outline-variant font-label text-label-sm text-accent hover:bg-light-surface-container dark:hover:bg-dark-surface-container disabled:opacity-45 cursor-pointer"
                            >
                              Cancel
                            </button>
                          </div>
                        )}
                      </div>

                      {isRescheduling && (
                        <div className="flex flex-wrap items-center gap-2 pl-0 md:pl-2 pt-1">
                          <select
                            value={rescheduleSlotId}
                            onChange={(e) => setRescheduleSlotId(e.target.value)}
                            className="rounded-[8px] border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low dark:bg-dark-surface px-2.5 py-1 font-body text-body-sm text-light-on-surface dark:text-dark-on-surface"
                          >
                            {openSlots
                              .filter((s) => s.id !== bk.slotId)
                              .map((s) => (
                                <option key={s.id} value={s.id}>
                                  {s.label} ({s.capacityLeft} left)
                                </option>
                              ))}
                          </select>
                          <button
                            type="button"
                            disabled={bookingBusy !== null}
                            onClick={() => void handleReschedule(bk.bookingId)}
                            className="px-3 py-1 rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary font-label text-label-sm cursor-pointer"
                          >
                            Save New Slot
                          </button>
                        </div>
                      )}

                      {isConfirmingCancel && (
                        <div className="flex flex-wrap items-center justify-between gap-2 rounded-[8px] bg-light-surface-container-low dark:bg-dark-surface border border-light-outline-variant dark:border-dark-outline-variant px-3 py-2">
                          <span className="font-body text-[12px] text-light-on-surface dark:text-dark-on-surface">
                            Confirm cancellation of <strong>{bk.bookingId}</strong>? Slot capacity will be released immediately.
                          </span>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => setConfirmCancelId(null)}
                              className="px-2.5 py-1 rounded-full font-label text-[12px] text-light-outline dark:text-dark-outline cursor-pointer"
                            >
                              Keep
                            </button>
                            <button
                              type="button"
                              disabled={bookingBusy !== null}
                              onClick={() => void handleCancelBooking(bk.bookingId)}
                              className="px-3 py-1 rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary font-label text-[12px] cursor-pointer"
                            >
                              Confirm Cancel
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>

            {/* Arriving Orders & Recent SOS Polls */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <section className="rounded-lg bg-light-surface dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant p-5">
                <div className="flex items-center justify-between mb-4">
                  <h2 className="font-headline text-headline-md text-light-on-surface dark:text-dark-on-surface">
                    Arriving Orders & Handover PINs
                  </h2>
                  <button
                    type="button"
                    onClick={() => onReturnToAssistant('Verify my arriving delivery handover PIN')}
                    className="font-label text-label-sm text-accent dark:text-dark-primary hover:underline cursor-pointer"
                  >
                    Verify by voice
                  </button>
                </div>
                <div className="divide-y divide-light-outline-variant dark:divide-dark-outline-variant">
                  {(snapshot?.orders || []).map((ord) => (
                    <div
                      key={ord.orderId}
                      className="py-3 first:pt-0 last:pb-0 flex items-center justify-between gap-4"
                    >
                      <div className="min-w-0">
                        <p className="font-title text-body-md font-medium text-light-on-surface dark:text-dark-on-surface truncate">
                          {ord.vendorName} ·{' '}
                          <span className="font-mono text-mono-sm text-light-outline dark:text-dark-outline">
                            {ord.orderId}
                          </span>
                        </p>
                        <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant truncate">
                          {ord.itemSummary}
                        </p>
                        <p className="font-mono text-[11px] text-light-outline dark:text-dark-outline tabular-nums mt-0.5">
                          ₹{ord.totalInr.toLocaleString('en-IN')} ·{' '}
                          {ord.status === 'delivered'
                            ? `Delivered ${ord.verifiedAt || ''}`
                            : `ETA ${ord.etaMins} mins`}
                        </p>
                      </div>
                      <div className="text-right shrink-0">
                        <span
                          className={`block font-label text-[11px] capitalize ${
                            ord.status === 'delivered' ? 'text-status-online' : 'text-accent'
                          }`}
                        >
                          {ord.status}
                        </span>
                        <span className="font-mono text-title-sm tracking-widest text-light-on-surface dark:text-dark-on-surface tabular-nums">
                          {ord.pin}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </section>

              <section className="rounded-lg bg-light-surface dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant p-5">
                <div className="flex items-center justify-between gap-2 mb-4">
                  <h2 className="font-headline text-headline-md text-light-on-surface dark:text-dark-on-surface">
                    Recent Urgent SOS Polls
                  </h2>
                  <div className="flex items-center gap-3 shrink-0">
                    <button
                      type="button"
                      onClick={() => setShowPollForm((v) => !v)}
                      className="px-3 py-1 rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary font-label text-label-sm hover:opacity-90 cursor-pointer"
                    >
                      {showPollForm ? 'Close' : 'Create SOS poll'}
                    </button>
                  </div>
                </div>

                {showPollForm && (
                  <form
                    onSubmit={(e) => void handleCreatePoll(e)}
                    className="mb-4 p-3.5 rounded-[8px] border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low dark:bg-dark-surface flex flex-col gap-3"
                  >
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <label className="flex flex-col gap-1">
                        <span className="font-label text-[11px] text-light-outline dark:text-dark-outline">
                          Item name
                        </span>
                        <input
                          type="text"
                          required
                          value={pollItem}
                          onChange={(e) => setPollItem(e.target.value)}
                          placeholder="e.g. Fresh Malai Paneer"
                          className="rounded-[6px] border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface-container-low px-2.5 py-1.5 font-body text-body-sm text-light-on-surface dark:text-dark-on-surface"
                        />
                      </label>
                      <div className="grid grid-cols-3 gap-2">
                        <label className="flex flex-col gap-1">
                          <span className="font-label text-[11px] text-light-outline dark:text-dark-outline">
                            Qty
                          </span>
                          <input
                            type="number"
                            min={1}
                            required
                            value={pollQty}
                            onChange={(e) => setPollQty(e.target.value)}
                            className="rounded-[6px] border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface-container-low px-2 py-1.5 font-mono text-body-sm text-light-on-surface dark:text-dark-on-surface tabular-nums"
                          />
                        </label>
                        <label className="flex flex-col gap-1">
                          <span className="font-label text-[11px] text-light-outline dark:text-dark-outline">
                            Unit
                          </span>
                          <select
                            value={pollUnit}
                            onChange={(e) => setPollUnit(e.target.value)}
                            className="rounded-[6px] border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface-container-low px-1.5 py-1.5 font-body text-body-sm text-light-on-surface dark:text-dark-on-surface"
                          >
                            <option value="kg">kg</option>
                            <option value="pc">pc</option>
                            <option value="L">L</option>
                            <option value="tin">tin</option>
                            <option value="bunch">bunch</option>
                          </select>
                        </label>
                        <label className="flex flex-col gap-1">
                          <span className="font-label text-[11px] text-light-outline dark:text-dark-outline">
                            Target ₹
                          </span>
                          <input
                            type="number"
                            min={0.5}
                            step={0.1}
                            value={pollTargetPrice}
                            onChange={(e) => setPollTargetPrice(e.target.value)}
                            placeholder="Auto"
                            className="rounded-[6px] border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface-container-low px-2 py-1.5 font-mono text-body-sm text-light-on-surface dark:text-dark-on-surface tabular-nums"
                          />
                        </label>
                      </div>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-[11px] text-light-outline dark:text-dark-outline">
                        Leave Target ₹ blank to use live mandi benchmark
                      </span>
                      <button
                        type="submit"
                        disabled={pollBusyId === 'new'}
                        className="px-4 py-1.5 rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary font-label text-label-sm hover:opacity-90 disabled:opacity-50 cursor-pointer shrink-0"
                      >
                        {pollBusyId === 'new' ? 'Broadcasting…' : 'Broadcast Poll'}
                      </button>
                    </div>
                  </form>
                )}

                {!snapshot?.polls.length ? (
                  <div className="py-8 text-center">
                    <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant mb-3">
                      No SOS polls created yet. Broadcast one here or by voice.
                    </p>
                    <button
                      type="button"
                      onClick={() => setShowPollForm(true)}
                      className="px-4 py-1.5 rounded-full border border-light-outline-variant dark:border-dark-outline-variant font-label text-label-sm text-light-on-surface dark:text-dark-on-surface hover:bg-light-surface-container dark:hover:bg-dark-surface-container cursor-pointer"
                    >
                      Create first SOS poll
                    </button>
                  </div>
                ) : (
                  <div className="divide-y divide-light-outline-variant dark:divide-dark-outline-variant">
                    {snapshot.polls.map((poll) => (
                      <div key={poll.pollId} className="py-3 first:pt-0 last:pb-0 flex flex-col gap-2">
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <p className="font-title text-body-md font-medium text-light-on-surface dark:text-dark-on-surface tabular-nums truncate">
                              {poll.quantity} {poll.unit} {poll.item}
                            </p>
                            <p className="font-mono text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant tabular-nums">
                              {poll.pollId} · Target ₹{poll.targetPrice.toFixed(2)}/{poll.unit} ·{' '}
                              {poll.bids.length} bid(s)
                              {poll.status === 'accepted' && poll.orderId
                                ? ` · ${poll.orderId} · PIN ${poll.handoverPin}`
                                : ''}
                            </p>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            {poll.status === 'pending_confirmation' && (
                              <button
                                type="button"
                                disabled={pollBusyId !== null}
                                onClick={() => void handleLaunchDraftPoll(poll)}
                                className="px-2.5 py-1 rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary font-label text-[11px] hover:opacity-90 disabled:opacity-50 cursor-pointer"
                              >
                                {pollBusyId === poll.pollId ? 'Sending…' : 'Broadcast'}
                              </button>
                            )}
                            <span
                              className={`font-label text-label-sm capitalize ${
                                poll.status === 'live' || poll.status === 'accepted'
                                  ? 'text-status-online'
                                  : 'text-accent'
                              }`}
                            >
                              {poll.status.replace('_', ' ')}
                            </span>
                          </div>
                        </div>

                        {poll.status === 'live' && poll.bids.length > 0 && (
                          <div className="pl-3 border-l border-light-outline-variant dark:border-dark-outline-variant flex flex-col gap-1.5">
                            {poll.bids.map((bid) => (
                              <div key={bid.id} className="flex items-center justify-between gap-2 text-[12px]">
                                <span className="font-body text-light-on-surface-variant dark:text-dark-on-surface-variant truncate tabular-nums">
                                  <strong className="font-medium text-light-on-surface dark:text-dark-on-surface">
                                    {bid.vendorName}
                                  </strong>{' '}
                                  · ₹{bid.pricePerUnit.toFixed(2)}/{poll.unit} · {bid.etaMins}m ETA
                                </span>
                                <button
                                  type="button"
                                  disabled={pollBusyId !== null}
                                  onClick={() => void handleAcceptHubBid(poll.pollId, bid.id)}
                                  className="px-2.5 py-0.5 rounded-full border border-light-outline-variant dark:border-dark-outline-variant font-label text-[11px] text-light-on-surface dark:text-dark-on-surface hover:bg-light-surface-container dark:hover:bg-dark-surface-container disabled:opacity-50 cursor-pointer shrink-0"
                                >
                                  {pollBusyId === bid.id ? 'Locking…' : 'Accept bid'}
                                </button>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </div>

            {/* Support, Human Handoff & Priority Callback Tickets */}
            <section className="rounded-lg bg-light-surface dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant p-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
                <div>
                  <h2 className="font-headline text-headline-md text-light-on-surface dark:text-dark-on-surface">
                    Support & Handoff Tickets
                  </h2>
                  <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant mt-0.5 tabular-nums">
                    {snapshot?.handoffs?.length ?? 0} persisted ticket
                    {(snapshot?.handoffs?.length ?? 0) === 1 ? '' : 's'} for {sessionVars.buyerId}
                  </p>
                </div>
                <div className="flex items-center gap-3 shrink-0">
                  <button
                    type="button"
                    onClick={() => onReturnToAssistant('Read my recent support tickets')}
                    className="font-label text-label-sm text-accent dark:text-dark-primary hover:underline cursor-pointer"
                  >
                    Read by voice
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowTicketForm((v) => !v)}
                    className="px-3.5 py-1.5 rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary font-label text-label-sm hover:opacity-90 cursor-pointer"
                  >
                    {showTicketForm ? 'Close' : 'Raise ticket'}
                  </button>
                </div>
              </div>

              {showTicketForm && (
                <form
                  onSubmit={(e) => void handleRaiseTicket(e)}
                  className="mb-4 p-4 rounded-[8px] border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low dark:bg-dark-surface flex flex-col gap-3"
                >
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <label className="sm:col-span-2 flex flex-col gap-1">
                      <span className="font-label text-[11px] text-light-outline dark:text-dark-outline">
                        Subject / Reason
                      </span>
                      <input
                        type="text"
                        required
                        maxLength={180}
                        value={ticketReason}
                        onChange={(e) => setTicketReason(e.target.value)}
                        placeholder="e.g. Damaged tomato crate in RM-ORD-9088"
                        className="rounded-[6px] border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface-container-low px-3 py-1.5 font-body text-body-sm text-light-on-surface dark:text-dark-on-surface"
                      />
                    </label>
                    <label className="flex flex-col gap-1">
                      <span className="font-label text-[11px] text-light-outline dark:text-dark-outline">
                        Urgency
                      </span>
                      <select
                        value={ticketUrgency}
                        onChange={(e) =>
                          setTicketUrgency(e.target.value as 'normal' | 'high' | 'critical')
                        }
                        className="rounded-[6px] border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface-container-low px-2.5 py-1.5 font-body text-body-sm text-light-on-surface dark:text-dark-on-surface"
                      >
                        <option value="normal">Normal</option>
                        <option value="high">High</option>
                        <option value="critical">Critical</option>
                      </select>
                    </label>
                  </div>
                  <label className="flex flex-col gap-1">
                    <span className="font-label text-[11px] text-light-outline dark:text-dark-outline">
                      Issue details / summary
                    </span>
                    <textarea
                      rows={2}
                      maxLength={480}
                      value={ticketSummary}
                      onChange={(e) => setTicketSummary(e.target.value)}
                      placeholder="Include order/invoice ID, affected quantity, and requested action…"
                      className="rounded-[6px] border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface-container-low px-3 py-1.5 font-body text-body-sm text-light-on-surface dark:text-dark-on-surface resize-none"
                    />
                  </label>
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <label className="inline-flex items-center gap-2 font-body text-[12px] text-light-on-surface-variant dark:text-dark-on-surface-variant cursor-pointer">
                      <input
                        type="checkbox"
                        checked={ticketCallbackOnly}
                        onChange={(e) => setTicketCallbackOnly(e.target.checked)}
                        className="accent-accent"
                      />
                      <span>Schedule priority callback (CBK) instead of live transfer</span>
                    </label>
                    <button
                      type="submit"
                      disabled={ticketBusy}
                      className="px-4 py-1.5 rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary font-label text-label-sm hover:opacity-90 disabled:opacity-50 cursor-pointer"
                    >
                      {ticketBusy ? 'Saving ticket…' : 'Submit ticket'}
                    </button>
                  </div>
                </form>
              )}

              {!snapshot?.handoffs?.length ? (
                <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant py-4 text-center">
                  No support tickets raised yet. Click “Raise ticket” above or ask RestroMart AI by voice.
                </p>
              ) : (
                <div className="divide-y divide-light-outline-variant dark:divide-dark-outline-variant">
                  {snapshot.handoffs.map((tk) => (
                    <div
                      key={tk.ticketId}
                      className="py-3 first:pt-0 last:pb-0 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <p className="font-title text-body-sm font-medium text-light-on-surface dark:text-dark-on-surface">
                          <span className="font-mono text-mono-sm text-light-outline dark:text-dark-outline mr-2 tabular-nums">
                            {tk.ticketId}
                          </span>
                          {tk.reason}
                        </p>
                        <p className="font-body text-[12px] text-light-on-surface-variant dark:text-dark-on-surface-variant mt-0.5">
                          {tk.summary}
                        </p>
                        <p className="font-mono text-[11px] text-light-outline dark:text-dark-outline mt-0.5 tabular-nums">
                          {tk.urgency} urgency · {tk.createdAt}
                        </p>
                      </div>
                      <span
                        className={`font-mono text-[11px] shrink-0 tabular-nums ${
                          tk.status === 'transferred' ? 'text-status-online' : 'text-accent'
                        }`}
                      >
                        {tk.status === 'transferred'
                          ? `Assigned · ${tk.agentName || tk.queue}`
                          : `Callback SLA ${tk.callbackSlaMins ?? 12}m`}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        )}

        {/* Tab: Mandi Rates */}
        {activeTab === 'mandi' && (
          <section className="rounded-lg bg-light-surface dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant overflow-hidden">
            <div className="p-4 border-b border-light-outline-variant dark:border-dark-outline-variant flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <h2 className="font-headline text-headline-md text-light-on-surface dark:text-dark-on-surface">
                Live Wholesale Mandi Rates · {sessionVars.locality}
              </h2>
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Filter item or vendor…"
                className="sm:w-64 rounded-[8px] border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low dark:bg-dark-surface px-3 py-1.5 font-body text-body-sm text-light-on-surface dark:text-dark-on-surface"
              />
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-light-outline-variant dark:border-dark-outline-variant text-light-outline dark:text-dark-outline font-label text-label-sm">
                    <th className="py-2.5 px-4 font-medium">Item & Grade</th>
                    <th className="py-2.5 px-4 font-medium">Supplier</th>
                    <th className="py-2.5 px-4 font-medium text-right">Distance</th>
                    <th className="py-2.5 px-4 font-medium text-right">ETA</th>
                    <th className="py-2.5 px-4 font-medium text-right">Rate</th>
                    <th className="py-2.5 px-4 font-medium text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-light-outline-variant dark:divide-dark-outline-variant">
                  {filteredMandi.map((q) => (
                    <tr
                      key={q.id}
                      className="hover:bg-light-surface-container-low dark:hover:bg-dark-surface-container transition-colors"
                    >
                      <td className="py-2.5 px-4">
                        <span className="block font-title text-body-sm font-medium text-light-on-surface dark:text-dark-on-surface">
                          {q.item}
                        </span>
                        <span className="block font-body text-[12px] text-light-on-surface-variant dark:text-dark-on-surface-variant">
                          {q.grade}
                        </span>
                      </td>
                      <td className="py-2.5 px-4 font-body text-body-sm text-light-on-surface dark:text-dark-on-surface">
                        {q.vendorName}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono text-mono-sm text-light-on-surface-variant dark:text-dark-on-surface-variant tabular-nums">
                        {q.distanceKm} km
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono text-mono-sm text-light-on-surface-variant dark:text-dark-on-surface-variant tabular-nums">
                        {q.etaMins} min
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono text-body-sm font-medium text-light-on-surface dark:text-dark-on-surface tabular-nums">
                        ₹{q.pricePerUnit}/{q.unit}
                      </td>
                      <td className="py-2.5 px-4 text-right">
                        <button
                          type="button"
                          onClick={() =>
                            onReturnToAssistant(
                              `Open deal chat with ${q.vendorName} for ${q.minOrderQty} ${q.unit} ${q.item}`,
                            )
                          }
                          className="px-3 py-1 rounded-full border border-light-outline-variant dark:border-dark-outline-variant font-label text-label-sm text-light-on-surface dark:text-dark-on-surface hover:bg-light-surface-container dark:hover:bg-dark-surface-container cursor-pointer"
                        >
                          Ask AI
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}

        {/* Tab: Udhaar Khata & Razorpay Demo Payments */}
        {activeTab === 'khata' && (
          <div className="flex flex-col gap-5">
            {/* Razorpay Demo Payment & Shareable URL Showcase */}
            <section className="rounded-lg bg-light-surface dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant overflow-hidden">
              <div className="p-4 border-b border-light-outline-variant dark:border-dark-outline-variant flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2">
                    <h2 className="font-headline text-headline-md text-light-on-surface dark:text-dark-on-surface">
                      Razorpay Checkout &amp; Payment URL
                    </h2>
                    <span className="px-2 py-0.5 rounded-[4px] bg-[#072654] text-white font-mono text-[10px] uppercase tracking-wider">
                      {razorpayStatus?.liveSdkConfigured ? 'Live SDK' : 'Demo Mode'}
                    </span>
                  </div>
                  <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant mt-0.5">
                    Launch an interactive Razorpay demo payment or copy a shareable payment link (UPI QR, test cards, netbanking, wallets).
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() =>
                      void onOpenRazorpay({
                        amountInr: 4850,
                        vendorName: 'Shree Ganesh Mandi',
                        vendorUpi: 'ganeshmandi@okhdfcbank',
                        description: 'Demo Wholesale Order · Fresh Produce & Malai Paneer',
                      })
                    }
                    className="px-3.5 py-2 rounded-[8px] bg-[#0B5ED7] hover:bg-[#094DB2] text-white font-label text-label-sm inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                      payments
                    </span>
                    Open Demo Payment (₹4,850)
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      const demoUrl = `${window.location.origin}/pay/demo`;
                      setLastPayLink(demoUrl);
                      try {
                        await navigator.clipboard.writeText(demoUrl);
                        onNotify('Copied shareable demo payment URL (/pay/demo)');
                      } catch {
                        onNotify(demoUrl);
                      }
                    }}
                    className="px-3 py-2 rounded-[8px] border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low dark:bg-dark-surface text-light-on-surface dark:text-dark-on-surface hover:bg-light-surface-container font-label text-label-sm inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                      link
                    </span>
                    Copy /pay/demo URL
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowCustomPay((v) => !v)}
                    className="px-3 py-2 rounded-[8px] border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface-variant dark:text-dark-on-surface-variant hover:bg-light-surface-container font-label text-label-sm cursor-pointer"
                  >
                    {showCustomPay ? 'Hide builder' : 'Custom link'}
                  </button>
                </div>
              </div>

              {showCustomPay && (
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    setPayLinkBusy('custom-launch');
                    try {
                      await onOpenRazorpay({
                        amountInr: Number(demoAmount) || 4850,
                        vendorName: demoVendor.trim() || 'Shree Ganesh Mandi',
                        description: demoDesc.trim() || 'Custom wholesale payment (Demo)',
                      });
                    } finally {
                      setPayLinkBusy(null);
                    }
                  }}
                  className="p-4 border-b border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low/60 dark:bg-dark-surface grid grid-cols-1 sm:grid-cols-12 gap-3 items-end"
                >
                  <label className="sm:col-span-4 flex flex-col gap-1">
                    <span className="font-label text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant">
                      Vendor / Payee
                    </span>
                    <input
                      type="text"
                      required
                      value={demoVendor}
                      onChange={(e) => setDemoVendor(e.target.value)}
                      className="rounded-[8px] border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface-container-low px-3 py-2 text-body-sm text-light-on-surface dark:text-dark-on-surface"
                    />
                  </label>
                  <label className="sm:col-span-2 flex flex-col gap-1">
                    <span className="font-label text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant">
                      Amount (₹)
                    </span>
                    <input
                      type="number"
                      min={1}
                      max={500000}
                      required
                      value={demoAmount}
                      onChange={(e) => setDemoAmount(e.target.value)}
                      className="rounded-[8px] border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface-container-low px-3 py-2 font-mono text-body-sm text-light-on-surface dark:text-dark-on-surface"
                    />
                  </label>
                  <label className="sm:col-span-6 flex flex-col gap-1">
                    <span className="font-label text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant">
                      Order / Invoice note
                    </span>
                    <input
                      type="text"
                      value={demoDesc}
                      onChange={(e) => setDemoDesc(e.target.value)}
                      className="rounded-[8px] border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface-container-low px-3 py-2 text-body-sm text-light-on-surface dark:text-dark-on-surface"
                    />
                  </label>
                  <div className="sm:col-span-12 flex flex-wrap items-center gap-2">
                    <button
                      type="submit"
                      disabled={payLinkBusy !== null}
                      className="px-3.5 py-1.5 rounded-[8px] bg-[#0B5ED7] text-white font-label text-label-sm hover:opacity-95 disabled:opacity-50 cursor-pointer"
                    >
                      {payLinkBusy === 'custom-launch' ? 'Opening…' : 'Launch Checkout'}
                    </button>
                    <button
                      type="button"
                      disabled={payLinkBusy !== null}
                      onClick={async () => {
                        setPayLinkBusy('custom-copy');
                        try {
                          const order = await onOpenRazorpay({
                            amountInr: Number(demoAmount) || 4850,
                            vendorName: demoVendor.trim() || 'Shree Ganesh Mandi',
                            description: demoDesc.trim() || 'Custom wholesale payment (Demo)',
                            copyOnly: true,
                          });
                          if (order) {
                            const url = `${window.location.origin}/pay/${encodeURIComponent(order.orderId)}`;
                            setLastPayLink(url);
                            try {
                              await navigator.clipboard.writeText(url);
                              onNotify(`Generated & copied payment URL for ₹${order.amountInr}`);
                            } catch {
                              onNotify(url);
                            }
                          }
                        } finally {
                          setPayLinkBusy(null);
                        }
                      }}
                      className="px-3 py-1.5 rounded-[8px] border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface-container-low font-label text-label-sm text-light-on-surface dark:text-dark-on-surface hover:bg-light-surface-container disabled:opacity-50 cursor-pointer"
                    >
                      {payLinkBusy === 'custom-copy' ? 'Creating…' : 'Create & Copy Payment Link'}
                    </button>
                  </div>
                </form>
              )}

              {lastPayLink && (
                <div className="px-4 py-2.5 bg-[#F1F5FA] dark:bg-dark-surface-container flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-[12px]">
                  <div className="min-w-0">
                    <span className="font-label text-[11px] uppercase tracking-wider text-[#0B5ED7] block">
                      Active Shareable Payment URL
                    </span>
                    <span className="font-mono text-[11.5px] text-light-on-surface dark:text-dark-on-surface break-all">
                      {lastPayLink}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        await navigator.clipboard.writeText(lastPayLink);
                        onNotify('Copied payment URL');
                      } catch {
                        onNotify(lastPayLink);
                      }
                    }}
                    className="px-2.5 py-1 rounded-[6px] border border-light-outline-variant dark:border-dark-outline-variant bg-white dark:bg-dark-surface font-label text-[11px] text-light-on-surface dark:text-dark-on-surface cursor-pointer shrink-0"
                  >
                    Copy link
                  </button>
                </div>
              )}
            </section>

            {/* 7-Day Udhaar Khata Ledger */}
            <section className="rounded-lg bg-light-surface dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant overflow-hidden">
              <div className="p-4 border-b border-light-outline-variant dark:border-dark-outline-variant flex items-center justify-between">
                <h2 className="font-headline text-headline-md text-light-on-surface dark:text-dark-on-surface">
                  7-Day Udhaar Khata Ledger
                </h2>
                <span className="font-mono text-mono-sm text-light-outline dark:text-dark-outline tabular-nums">
                  Limit ₹{sessionVars.creditLimitInr.toLocaleString('en-IN')}
                </span>
              </div>
              <div className="divide-y divide-light-outline-variant dark:divide-dark-outline-variant">
                {(snapshot?.invoices || []).map((inv) => (
                  <div
                    key={inv.id}
                    className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <p className="font-title text-body-md font-medium text-light-on-surface dark:text-dark-on-surface">
                        {inv.vendorName} ·{' '}
                        <span className="font-mono text-mono-sm text-light-outline dark:text-dark-outline">
                          {inv.id}
                        </span>
                      </p>
                      <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant mt-0.5">
                        {inv.itemsSummary}
                      </p>
                      <p className="font-mono text-[11px] text-light-outline dark:text-dark-outline tabular-nums mt-0.5">
                        {inv.status === 'settled'
                          ? `Settled ${inv.settledAt} · ${inv.utrRef}`
                          : `Due ${inv.dueDate} (${inv.dueInDays}d left) · ${inv.upiId}`}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="font-mono text-body-md font-medium text-light-on-surface dark:text-dark-on-surface tabular-nums mr-1">
                        ₹{inv.amountInr.toLocaleString('en-IN')}
                      </span>
                      {inv.status === 'settled' ? (
                        <span className="px-2 py-0.5 rounded-[5px] bg-status-online/12 font-label text-label-sm text-status-online">
                          Settled
                        </span>
                      ) : (
                        <>
                          <button
                            type="button"
                            disabled={payLinkBusy !== null}
                            onClick={async () => {
                              setPayLinkBusy(`inv-${inv.id}`);
                              try {
                                const order = await onOpenRazorpay({
                                  invoiceId: inv.id,
                                  copyOnly: true,
                                });
                                if (order) {
                                  const url = `${window.location.origin}/pay/${encodeURIComponent(order.orderId)}`;
                                  setLastPayLink(url);
                                  try {
                                    await navigator.clipboard.writeText(url);
                                    onNotify(`Copied payment URL for ${inv.id}`);
                                  } catch {
                                    onNotify(url);
                                  }
                                }
                              } finally {
                                setPayLinkBusy(null);
                              }
                            }}
                            title="Create & copy shareable Razorpay payment URL"
                            className="px-2.5 py-1.5 rounded-[8px] border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low dark:bg-dark-surface text-light-on-surface dark:text-dark-on-surface hover:bg-light-surface-container font-label text-label-sm disabled:opacity-50 cursor-pointer"
                          >
                            {payLinkBusy === `inv-${inv.id}` ? '…' : 'Pay URL'}
                          </button>
                          <button
                            type="button"
                            disabled={settlingId !== null}
                            onClick={() => void handleSettle(inv.id)}
                            className="px-3.5 py-1.5 rounded-[8px] bg-[#0B5ED7] hover:bg-[#094DB2] text-white font-label text-label-sm disabled:opacity-50 cursor-pointer"
                          >
                            {settlingId === inv.id ? 'Opening…' : 'Pay Razorpay'}
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </section>

            {/* Recent Razorpay Transactions (Persisted in Neon PostgreSQL) */}
            <section className="rounded-lg bg-light-surface dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant overflow-hidden">
              <div className="p-4 border-b border-light-outline-variant dark:border-dark-outline-variant flex items-center justify-between">
                <h2 className="font-headline text-title-sm text-light-on-surface dark:text-dark-on-surface">
                  Recent Razorpay Transactions
                </h2>
                <span className="font-mono text-[11px] text-light-outline dark:text-dark-outline tabular-nums">
                  {razorpayTxs.length} recorded
                </span>
              </div>
              {razorpayTxs.length === 0 ? (
                <p className="p-4 font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  No Razorpay orders created yet. Click <strong>Open Demo Payment</strong> above or <strong>Pay Razorpay</strong> on any invoice to test checkout.
                </p>
              ) : (
                <div className="divide-y divide-light-outline-variant dark:divide-dark-outline-variant">
                  {razorpayTxs.map((tx) => (
                    <div
                      key={tx.orderId}
                      className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-title text-body-sm font-medium text-light-on-surface dark:text-dark-on-surface">
                            {tx.vendorName}
                          </span>
                          <span
                            className={`px-1.5 py-0.5 rounded-[4px] font-mono text-[10px] uppercase ${
                              tx.status === 'paid'
                                ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-400'
                                : tx.status === 'failed'
                                ? 'bg-red-500/12 text-red-700 dark:text-red-400'
                                : 'bg-amber-500/15 text-amber-800 dark:text-amber-300'
                            }`}
                          >
                            {tx.status === 'paid' ? 'Paid · Verified' : tx.status === 'failed' ? 'Failed' : 'Pending link'}
                          </span>
                          <span className="px-1.5 py-0.5 rounded-[4px] bg-light-surface-container dark:bg-dark-surface-container font-mono text-[10px] text-light-outline dark:text-dark-outline uppercase">
                            {tx.mode === 'demo' ? 'Demo' : 'SDK'}
                          </span>
                        </div>
                        <p className="font-mono text-[11px] text-light-outline dark:text-dark-outline truncate mt-0.5">
                          {tx.orderId}
                          {tx.razorpayPaymentId ? ` · ${tx.razorpayPaymentId}` : ''}
                          {tx.methodLabel ? ` · ${tx.methodLabel}` : ''}
                          {tx.utrRef ? ` · ${tx.utrRef}` : ''}
                        </p>
                      </div>
                      <div className="flex items-center gap-2.5 shrink-0">
                        <span className="font-mono text-body-sm font-semibold text-light-on-surface dark:text-dark-on-surface tabular-nums">
                          ₹{tx.amountInr.toLocaleString('en-IN')}
                        </span>
                        <button
                          type="button"
                          onClick={() => void onOpenRazorpay({ orderId: tx.orderId })}
                          className="px-2.5 py-1 rounded-[6px] border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface dark:text-dark-on-surface hover:bg-light-surface-container font-label text-[11px] cursor-pointer"
                        >
                          {tx.status === 'paid' ? 'Receipt' : 'Open pay page'}
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        )}

        {/* Tab: Verified Wholesale Vendors & Storefront Portal */}
        {activeTab === 'vendors' && (
          <VendorsTab
            authUser={authUser}
            authToken={authToken}
            livePolls={(snapshot?.polls || []).filter((p) => p.status === 'live')}
            onOpenAuth={onOpenAuth}
            onReturnToAssistant={onReturnToAssistant}
            onRefreshHub={loadSnapshot}
            onNotify={onNotify}
          />
        )}

        {/* New Production Agent Tabs */}
        {activeTab === 'knowledge_mcp' && (
          <KnowledgeMcpTab sessionVars={sessionVars} onNotify={onNotify} />
        )}
        {activeTab === 'tests' && (
          <TestSuiteTab onRunInAssistant={onRunScenarioInAssistant} onNotify={onNotify} />
        )}
        {activeTab === 'improve' && <SelfImproveTab onNotify={onNotify} />}
        {activeTab === 'observability' && <ObservabilityTab onNotify={onNotify} />}
      </div>
    </main>
  );
}
