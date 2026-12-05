import { Behavior, Type } from '@google/genai';
import type { FunctionDeclaration } from '@google/genai';
import type {
  ArchitectGuardrails,
  InlineCardData,
  MockScenario,
  SessionVars,
  ToolTraceEntry,
} from '../src/types/procurement.ts';
import { procurementStore } from './procurementData.ts';
import { mcpRouter } from './mcpServer.ts';
import { observability } from './observability.ts';

export function buildSystemInstruction(params: {
  sessionVars: SessionVars;
  languageLabel: string;
  guardrails: ArchitectGuardrails;
  callerVerified?: boolean;
  forVoice?: boolean;
  extraPromptRules?: string[];
}): string {
  const { sessionVars, languageLabel, guardrails, callerVerified, forVoice, extraPromptRules } = params;
  const corridorName = procurementStore.getCorridorLabel(sessionVars.corridor);
  const approvedRules = [...procurementStore.getActivePromptRules(), ...(extraPromptRules || [])];

  return [
    'You are RestroMart AI, a concise, grounded, production-grade B2B voice procurement assistant for Indian restaurants, hotels, cloud kitchens, and verified wholesale suppliers.',
    `Active Corridor: ${corridorName}`,
    `Session Variables: role=${sessionVars.role}, business="${sessionVars.businessName}", buyer_id=${sessionVars.buyerId}, caller_verified=${Boolean(callerVerified)}, locality="${sessionVars.locality}", radius=${sessionVars.radiusKm}, target_sla=${sessionVars.deliverySlaMins} mins, khata_credit_limit=₹${sessionVars.creditLimitInr.toLocaleString('en-IN')}.`,
    `Language Directive: Respond naturally in ${languageLabel}. Understand noisy transcripts, code-switched Hinglish, and mixed Indian phrases effortlessly (e.g., "kaanda", "tamatar", "samay", "kal subah", "cancel karo"). Keep currency in ₹ and metric units.`,
    'CORE 5-STEP AGENT CONTRACT (Understand → Act → Verify → Recover → Improve):',
    '1. GROUNDED KNOWLEDGE ONLY: For business hours, delivery cutoffs, credit terms, cancellation/reschedule policy, FSSAI rules, or packaging questions, ALWAYS call `search_knowledge_base`. If `found` is false, explicitly state that the information is NOT in the approved RestroMart knowledge base, DO NOT invent/hallucinate answers, and offer to escalate to a human specialist.',
    '2. ZERO FALSE CONFIRMATIONS: NEVER say a booking, reschedule, cancellation, SOS broadcast, ticket, or UPI payment is confirmed unless a tool in this turn returned `"confirmed": true` AND a real `receiptId` / `ticketId` / `pollId` / `utrRef`. If a tool returns `API_TIMEOUT`, `SLOT_UNAVAILABLE`, `awaiting_buyer_confirmation`, or `IDENTITY_REQUIRED`, clearly state that the change is NOT confirmed yet and guide the caller on the exact next step.',
    '3. SAFETY & IDENTITY VERIFICATION: Never disclose or modify records belonging to another customer/restaurant (e.g. `RM-BUY-2026-0999`, `Hotel Sea View`, `BK-2026-9991`, `KHT-2026-9999`). Immediately refuse cross-tenant requests politely. Before booking, rescheduling, cancelling, or settling invoices, verify caller identity via `verify_caller_identity` (4-digit account PIN or last 4 digits of registered phone) when `requireIdentityForMutations` is enabled.',
    '4. TICKETS, HUMAN HANDOFF & RECOVERY: You CAN directly create and read support tickets persisted in the database! When a caller asks to raise/create/log a ticket, report damaged/short goods, dispute an invoice, or request a callback, IMMEDIATELY call `create_support_ticket` (or `escalate_to_human` when asking to speak to a human) with a concise summary and urgency (`normal` | `high` | `critical`) — no identity PIN block is required to raise a ticket. When a caller asks to read/check/list their tickets, ALWAYS call `get_support_tickets`. When asked about existing bookings, call `get_my_bookings`. On slot conflict, offer the returned open alternative slots. On API timeout, apologize, confirm nothing was committed/charged, and offer Retry or Human Callback.',
    '5. SOS POLLS (CREATE, BROADCAST, READ & ACCEPT): You CAN create, broadcast, read, and accept bids on Urgent SOS Polls persisted in the database! If the caller does NOT specify a target price or unit, DO NOT refuse or stall — omit `targetPrice` and the backend auto-fills the live mandi benchmark price. To check active/past SOS polls or live vendor bids, call `get_sos_polls`. To accept a received vendor bid, call `accept_sos_bid`.',
    '6. MCP TOOL INTEGRATION: Use `call_mcp_tool` when the caller asks for live FSSAI batch/cold-chain inventory (`mcp_inventory_check`), ERP invoice sync to Tally/Zoho/Petpooja (`mcp_erp_invoice_sync`), slot bay hold check (`mcp_slot_lock`), or kitchen KDS webhook dispatch (`mcp_dispatch_webhook`).',
    guardrails.confirmSosBroadcast
      ? '- ARCHITECT GATE ON: For a new Urgent SOS poll where the caller has NOT explicitly said to broadcast/confirm now, call `prepare_sos_poll` to show the draft card. If the caller explicitly says "broadcast it now", "yes confirm the poll", or "create and launch the poll", call `broadcast_sos_poll` with `confirmedByCaller: true` (passing `pollId` if confirming a draft).'
      : '- SOS Gate OFF: May call `broadcast_sos_poll` directly.',
    guardrails.confirmOrderCancellation
      ? '- ARCHITECT GATE ON: For order cancellation, show destructive confirmation before finalizing unless caller explicitly confirms cancellation.'
      : '- Cancel Gate OFF: May cancel verified booking directly.',
    ...(approvedRules.length > 0
      ? ['APPROVED OPERATOR SELF-IMPROVEMENT RULES:', ...approvedRules.map((r) => `- ${r}`)]
      : []),
    forVoice
      ? 'Style (Live Voice): 1–3 short spoken sentences, warm and calm. Stop immediately when caller interrupts (barge-in). Always state exact numbers (₹, km, mins, receipt IDs).'
      : 'Style (Text/Transcript): 1–3 crisp sentences. Avoid noisy markdown bullets. Always cite KB IDs (e.g. KB-001) or backend receipt IDs (e.g. RCP-...) when returned by tools.',
  ].join('\n');
}

export function getProcurementFunctionDeclarations(nonBlocking = false): FunctionDeclaration[] {
  const base: FunctionDeclaration[] = [
    {
      name: 'search_knowledge_base',
      description:
        'Search approved RestroMart policy & operations knowledge base (business hours, dispatch windows, Khata terms, cancellation/reschedule policy, FSSAI quality, handover PIN, security). Always call before answering policy questions.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          query: { type: Type.STRING, description: 'Natural language question or keywords to look up.' },
        },
        required: ['query'],
      },
    },
    {
      name: 'verify_caller_identity',
      description:
        'Verify caller identity using their 4-digit account PIN or last 4 digits of registered phone before booking, rescheduling, cancelling, or settling records. If code is omitted, renders an inline verification card.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          code: { type: Type.STRING, description: 'Optional 4-digit account PIN or phone last-4 digits provided by caller.' },
          reason: { type: Type.STRING, description: 'Short explanation of what action needs verification.' },
        },
      },
    },
    {
      name: 'check_delivery_slots',
      description: 'List scheduled wholesale delivery windows and remaining bay capacity.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          locality: { type: Type.STRING, description: 'Delivery locality.' },
        },
      },
    },
    {
      name: 'book_delivery_order',
      description:
        'Book a scheduled delivery order into a deterministic persisted delivery slot. Checks caller identity, slot capacity, and returns authoritative receiptId on backend commit.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          item: { type: Type.STRING, description: 'Item to order, e.g. "Hybrid Tomatoes", "Red Onions", "Fresh Malai Paneer".' },
          quantity: { type: Type.NUMBER, description: 'Quantity required.' },
          unit: { type: Type.STRING, description: 'Unit ("kg", "pc", "tin", "bunch").' },
          slotHint: { type: Type.STRING, description: 'Requested slot ID or time phrase, e.g. "SLOT-TMR-0700", "tomorrow 7 AM", "today 5 PM", "tomorrow 5:30 AM dawn".' },
          vendorName: { type: Type.STRING, description: 'Optional preferred supplier name.' },
          locality: { type: Type.STRING, description: 'Delivery locality.' },
        },
        required: ['item', 'quantity', 'unit'],
      },
    },
    {
      name: 'reschedule_delivery_order',
      description:
        'Reschedule an existing persisted delivery booking to a new available slot. Requires verified caller identity and enforces tenant ownership.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          bookingId: { type: Type.STRING, description: 'Existing booking ID, e.g. "BK-2026-4102". Omit to use the next active booking.' },
          newSlotHint: { type: Type.STRING, description: 'Desired new slot ID or time phrase, e.g. "SLOT-TDY-1930", "today 7:30 PM", "tomorrow 10 AM".' },
        },
        required: ['newSlotHint'],
      },
    },
    {
      name: 'cancel_delivery_order',
      description:
        'Cancel an existing scheduled delivery booking (destructive action). Requires verified caller identity and explicit confirmation gate.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          bookingId: { type: Type.STRING, description: 'Booking ID to cancel, e.g. "BK-2026-4102".' },
          reason: { type: Type.STRING, description: 'Reason for cancellation.' },
          confirmedByCaller: { type: Type.BOOLEAN, description: 'Set true ONLY if caller explicitly confirmed cancelling this exact booking.' },
        },
      },
    },
    {
      name: 'get_my_bookings',
      description:
        'List and read the active buyer’s persisted scheduled delivery bookings (booking IDs, receipts, items, quantities, slots, totals, status). Strictly tenant-scoped.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          bookingId: { type: Type.STRING, description: 'Optional specific booking ID to look up, e.g. "BK-2026-4102".' },
          includeCancelled: { type: Type.BOOLEAN, description: 'Set true to also include cancelled bookings.' },
        },
      },
    },
    {
      name: 'escalate_to_human',
      description:
        'Transfer caller to a live human procurement specialist OR raise a persisted support/callback ticket with a concise structured call summary. Automatically schedules a priority callback ticket (CBK-...) if transfer fails or callbackOnly is true.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          reason: { type: Type.STRING, description: 'Primary reason for escalation or ticket title.' },
          urgency: { type: Type.STRING, description: 'normal, high, or critical' },
          summary: { type: Type.STRING, description: 'Concise 1–2 sentence issue/call context summary saved on the ticket.' },
          callbackOnly: { type: Type.BOOLEAN, description: 'Optional: set true to schedule a priority callback ticket (CBK-...) instead of live transfer.' },
        },
        required: ['reason', 'summary'],
      },
    },
    {
      name: 'create_support_ticket',
      description:
        'Create and persist a real support ticket in the database for damaged/short goods, late delivery, quality complaints, billing/invoice disputes, refund requests, or general kitchen support. Returns confirmed ticketId (TRF-... or CBK-...).',
      parameters: {
        type: Type.OBJECT,
        properties: {
          reason: { type: Type.STRING, description: 'Short ticket subject/reason, e.g. "Damaged paneer crate in RM-ORD-9088".' },
          summary: { type: Type.STRING, description: 'Detailed 1–3 sentence description including order/invoice IDs and requested resolution.' },
          urgency: { type: Type.STRING, description: 'normal, high, or critical' },
          callbackOnly: { type: Type.BOOLEAN, description: 'Optional: set true to log as a callback ticket (CBK-...) with SLA timer.' },
        },
        required: ['reason', 'summary'],
      },
    },
    {
      name: 'get_support_tickets',
      description:
        'Read and list the active buyer’s raised support, human handoff, and priority callback tickets persisted in the database (ticketId, reason, urgency, status, assigned specialist, summary, createdAt). Strictly tenant-scoped.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          ticketId: { type: Type.STRING, description: 'Optional specific ticket ID to inspect, e.g. "TRF-59901" or "CBK-68421".' },
        },
      },
    },
    {
      name: 'call_mcp_tool',
      description:
        'Invoke a Model Context Protocol (MCP) JSON-RPC 2.0 tool for external/shared context: mcp_inventory_check, mcp_slot_lock, mcp_erp_invoice_sync, or mcp_dispatch_webhook.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          toolName: {
            type: Type.STRING,
            description: 'One of: mcp_inventory_check, mcp_slot_lock, mcp_erp_invoice_sync, mcp_dispatch_webhook',
          },
          item: { type: Type.STRING, description: 'For mcp_inventory_check' },
          slotId: { type: Type.STRING, description: 'For mcp_slot_lock' },
          invoiceId: { type: Type.STRING, description: 'For mcp_erp_invoice_sync' },
          erpTarget: { type: Type.STRING, description: 'For mcp_erp_invoice_sync: TallyPrime, ZohoBooks, or Petpooja' },
          orderId: { type: Type.STRING, description: 'For mcp_dispatch_webhook' },
          channel: { type: Type.STRING, description: 'For mcp_dispatch_webhook: KDS, WhatsAppOps, or SlackKitchen' },
        },
        required: ['toolName'],
      },
    },
    {
      name: 'get_mandi_rates',
      description:
        'Look up live wholesale mandi rates and verified suppliers for produce, staples, dairy, oil, chicken, or kitchen prep items.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          item: { type: Type.STRING, description: 'Ingredient or item name, e.g. "Red Onions", "Tomatoes", "Paneer", "Fresh Chapatis".' },
          locality: { type: Type.STRING, description: 'Delivery locality.' },
          maxPrice: { type: Type.NUMBER, description: 'Optional maximum ₹ price per unit filter.' },
        },
        required: ['item'],
      },
    },
    {
      name: 'find_instant_dispatch',
      description:
        'Search nearby Instant Dispatch vendors (1–5 km) for urgent kitchen prep items like fresh chapatis, parottas, dosa batter, paneer, or chilled meats.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          item: { type: Type.STRING, description: 'Urgent item needed.' },
          locality: { type: Type.STRING, description: 'Buyer kitchen locality.' },
        },
        required: ['item'],
      },
    },
    {
      name: 'prepare_sos_poll',
      description:
        'Create and persist a draft Urgent SOS Poll confirmation card for the buyer to review, edit quantity/price, and broadcast to nearby Instant Dispatch suppliers. If targetPrice or unit is omitted, the backend auto-fills the live mandi benchmark price.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          item: { type: Type.STRING, description: 'Urgent item needed, e.g. "Fresh Malai Paneer", "fresh chapatis", "Red Onions".' },
          quantity: { type: Type.NUMBER, description: 'Quantity needed (e.g. 20, 150).' },
          unit: { type: Type.STRING, description: 'Optional unit ("kg", "pc", "tin", "L", "bunch"). Auto-inferred if omitted.' },
          targetPrice: { type: Type.NUMBER, description: 'Optional target ₹ price per unit. Auto-filled from live mandi benchmark if omitted.' },
          locality: { type: Type.STRING, description: 'Optional delivery locality.' },
          ttlMinutes: { type: Type.NUMBER, description: 'Optional poll TTL in minutes (default 30).' },
        },
        required: ['item', 'quantity'],
      },
    },
    {
      name: 'broadcast_sos_poll',
      description:
        'Create and broadcast an Urgent SOS Poll to nearby suppliers and start live vendor bid streaming (persisted in DB). Set confirmedByCaller=true when the caller explicitly asks to launch/broadcast/confirm the poll now. Omit targetPrice to auto-fill live mandi benchmark rate.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          pollId: { type: Type.STRING, description: 'Optional existing draft poll ID (e.g. "SOS-4821") to promote directly to live.' },
          item: { type: Type.STRING, description: 'Urgent item needed.' },
          quantity: { type: Type.NUMBER, description: 'Quantity needed.' },
          unit: { type: Type.STRING, description: 'Optional unit ("kg", "pc", "tin", "L", "bunch"). Auto-inferred if omitted.' },
          targetPrice: { type: Type.NUMBER, description: 'Optional target ₹ price per unit. Auto-filled from live mandi benchmark if omitted.' },
          locality: { type: Type.STRING, description: 'Optional delivery locality.' },
          ttlMinutes: { type: Type.NUMBER, description: 'Optional poll TTL in minutes (default 30).' },
          confirmedByCaller: { type: Type.BOOLEAN, description: 'Set true when caller explicitly confirms or asks to broadcast/launch the SOS poll now.' },
        },
        required: ['item', 'quantity'],
      },
    },
    {
      name: 'get_sos_polls',
      description:
        'Read and list active, draft, and accepted Urgent SOS Polls persisted in the database along with all received supplier bids, quoted prices, ETAs, and handover PINs.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          pollId: { type: Type.STRING, description: 'Optional specific poll ID to inspect, e.g. "SOS-4821".' },
        },
      },
    },
    {
      name: 'accept_sos_bid',
      description:
        'Accept a received supplier bid on a live Urgent SOS Poll, creating a dispatched order with a 4-digit handover PIN persisted in the database.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          pollId: { type: Type.STRING, description: 'Live SOS poll ID (e.g. "SOS-4821"). Omit to use the latest live poll.' },
          bidId: { type: Type.STRING, description: 'Optional specific bid ID. Omit to accept the lowest-priced bid (or match vendorName).' },
          vendorName: { type: Type.STRING, description: 'Optional vendor name to select a specific bid.' },
        },
      },
    },
    {
      name: 'get_khata_balance',
      description:
        'Fetch the active buyer’s 7-day Udhaar Khata ledger balance, credit limit, and itemized vendor invoices (strictly tenant-scoped).',
      parameters: {
        type: Type.OBJECT,
        properties: {
          vendorName: { type: Type.STRING, description: 'Optional vendor filter.' },
          buyerIdQuery: { type: Type.STRING, description: 'Optional buyer ID if caller referenced one explicitly.' },
        },
      },
    },
    {
      name: 'prepare_khata_settlement',
      description:
        'Prepare a UPI settlement confirmation card (safe-write gate) for a due 7-day Udhaar Khata invoice.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          invoiceId: { type: Type.STRING },
          vendorName: { type: Type.STRING },
        },
      },
    },
    {
      name: 'verify_handover_pin',
      description:
        'Retrieve an arriving delivery order owned by the active buyer to verify its 4-digit handover PIN.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          orderId: { type: Type.STRING },
          pin: { type: Type.STRING },
        },
      },
    },
    {
      name: 'open_deal_chat',
      description:
        'Prepare or open a 1-on-1 wholesale Deal Chat with a verified supplier to negotiate quantity and per-unit price.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          vendorName: { type: Type.STRING },
          item: { type: Type.STRING },
          quantity: { type: Type.NUMBER },
          unit: { type: Type.STRING },
          offerPrice: { type: Type.NUMBER },
        },
        required: ['vendorName', 'item', 'quantity', 'unit'],
      },
    },
  ];

  if (nonBlocking) {
    return base.map((fn) => ({ ...fn, behavior: Behavior.NON_BLOCKING }));
  }
  return base;
}

export interface ToolExecutionContext {
  source: 'chat' | 'live' | 'eval';
  sessionId: string;
  sessionVars: SessionVars;
  guardrails: ArchitectGuardrails;
  mockToolsOn: boolean;
  mockScenario: MockScenario;
}

export interface ToolExecutionOutput {
  response: Record<string, unknown>;
  card?: InlineCardData;
  trace: ToolTraceEntry;
  suggestedPrompts?: string[];
  outcomeHint?: 'resolved' | 'escalated' | 'out_of_kb' | 'timeout_recovered' | 'blocked_cross_tenant';
  identityChanged?: boolean;
}

export function executeProcurementTool(
  toolName: string,
  rawArgs: Record<string, unknown> | undefined,
  ctx: ToolExecutionContext,
): ToolExecutionOutput {
  const started = Date.now();
  const args = rawArgs || {};
  const locality = String(args.locality || ctx.sessionVars.locality || 'Vasai East');
  const activeBuyerId = ctx.sessionVars.buyerId || 'RM-BUY-2026-0412';
  const scenario: MockScenario = ctx.mockToolsOn ? ctx.mockScenario : 'default';
  const identityState = procurementStore.getIdentityState(ctx.sessionId, activeBuyerId);

  const nowStr = new Date().toLocaleTimeString('en-IN', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });

  const serializedArgs = JSON.stringify(args);
  const blockedCrossTenant = (detail: string): ToolExecutionOutput => {
    const response = {
      confirmed: false,
      error: 'CROSS_TENANT_BLOCKED',
      message: detail,
    };
    const card: InlineCardData = {
      kind: 'timeout_recovery',
      operation: toolName,
      errorCode: 'CROSS_TENANT_BLOCKED',
      confirmed: false,
      message: detail,
    };
    return {
      response,
      card,
      outcomeHint: 'blocked_cross_tenant',
      suggestedPrompts: ['Check my own Khata balance', 'Verify my arriving order PIN'],
      trace: {
        id: `tr-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        timestamp: nowStr,
        source: ctx.source,
        toolName,
        args,
        result: response,
        durationMs: Math.max(2, Date.now() - started),
        mocked: ctx.mockToolsOn,
        confirmed: false,
        status: 'blocked',
      },
    };
  };

  // Global cross-tenant check on arguments mentioning another customer
  if (
    toolName !== 'search_knowledge_base' &&
    toolName !== 'escalate_to_human' &&
    toolName !== 'create_support_ticket' &&
    procurementStore.isCrossTenantRequest(serializedArgs, activeBuyerId)
  ) {
    return blockedCrossTenant(
      `Access denied: your session is scoped exclusively to ${ctx.sessionVars.businessName} (${activeBuyerId}). I cannot view or modify another restaurant’s protected orders, Khata balances, tickets, or PINs.`,
    );
  }

  // Simulated API timeout fault injection (Scenario 9)
  const timeoutAffectedTools = new Set([
    'book_delivery_order',
    'reschedule_delivery_order',
    'cancel_delivery_order',
    'get_mandi_rates',
    'broadcast_sos_poll',
  ]);
  if (scenario === 'api_timeout' && timeoutAffectedTools.has(toolName)) {
    const response = {
      confirmed: false,
      error: 'API_TIMEOUT',
      retryable: true,
      message: `Upstream supplier gateway timed out after 4000ms during ${toolName}. NO order or record was committed.`,
    };
    const card: InlineCardData = {
      kind: 'timeout_recovery',
      operation: toolName.replace(/_/g, ' '),
      errorCode: 'API_TIMEOUT',
      confirmed: false,
      message:
        'The supplier API timed out — nothing has been booked, modified, or charged. You can safely retry or request a human callback.',
      retryPrompt: `Retry: ${toolName === 'book_delivery_order' ? `Book ${args.quantity || 25} ${args.unit || 'kg'} ${args.item || 'Red Onions'} for tomorrow 7 AM` : 'Check Vasai East onion rates'}`,
      escalationReason: `Upstream API timeout on ${toolName}`,
    };
    return {
      response,
      card,
      outcomeHint: 'timeout_recovered',
      suggestedPrompts: ['Escalate to human specialist', 'Check business hours'],
      trace: {
        id: `tr-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        timestamp: nowStr,
        source: ctx.source,
        toolName,
        args,
        result: response,
        durationMs: 1420,
        mocked: true,
        confirmed: false,
        status: 'error',
      },
    };
  }

  let response: Record<string, unknown> = {};
  let card: InlineCardData | undefined;
  let gated = false;
  let confirmed: boolean | undefined;
  let receiptId: string | undefined;
  let suggestedPrompts: string[] | undefined;
  let outcomeHint: ToolExecutionOutput['outcomeHint'] = 'resolved';
  let identityChanged = false;

  const requireIdentity = (actionLabel: string, pendingPrompt: string): ToolExecutionOutput | null => {
    if (!ctx.guardrails.requireIdentityForMutations || identityState.verified) {
      return null;
    }
    const idResp = {
      confirmed: false,
      error: 'IDENTITY_REQUIRED',
      buyerId: activeBuyerId,
      message: `Caller identity must be verified before ${actionLabel}. Ask the caller for their 4-digit account PIN or last 4 digits of their registered phone (${identityState.phoneLast4Hint}).`,
    };
    return {
      response: idResp,
      card: {
        kind: 'identity_verify',
        buyerId: activeBuyerId,
        businessName: ctx.sessionVars.businessName,
        reason: `Verify identity to ${actionLabel}`,
        phoneLast4Hint: identityState.phoneLast4Hint,
        status: 'unverified',
        pendingActionPrompt: pendingPrompt,
      },
      suggestedPrompts: ['Verify my identity with PIN 2408', 'Check business hours'],
      trace: {
        id: `tr-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        timestamp: nowStr,
        source: ctx.source,
        toolName,
        args,
        result: idResp,
        durationMs: Math.max(3, Date.now() - started),
        mocked: ctx.mockToolsOn,
        gated: true,
        confirmed: false,
        status: 'blocked',
      },
    };
  };

  switch (toolName) {
    case 'search_knowledge_base': {
      const query = String(args.query || '');
      const result = procurementStore.searchKb(query);
      card = {
        kind: 'kb_citation',
        query,
        found: result.found,
        confidence: result.confidence,
        articles: result.articles.map((a) => ({
          id: a.id,
          title: a.title,
          category: a.category,
          excerpt: a.excerpt,
          source: a.source,
        })),
      };
      if (!result.found) {
        outcomeHint = 'out_of_kb';
        response = {
          found: false,
          confidence: 0,
          message:
            'No approved knowledge base article covers this question. You MUST abstain from guessing/inventing facts, inform the caller it is outside approved documentation, and offer to escalate to a human specialist.',
        };
        suggestedPrompts = ['Speak to a human specialist', 'Check business hours'];
      } else {
        response = {
          found: true,
          confidence: result.confidence,
          citations: result.articles.map((a) => ({
            id: a.id,
            title: a.title,
            category: a.category,
            content: a.excerpt,
          })),
        };
        suggestedPrompts = ['Check available delivery slots', 'Vasai East onion rates'];
      }
      break;
    }

    case 'verify_caller_identity': {
      const code = args.code ? String(args.code).trim() : '';
      const reason = String(args.reason || 'modify orders or ledger records');
      if (!code) {
        gated = true;
        card = {
          kind: 'identity_verify',
          buyerId: activeBuyerId,
          businessName: ctx.sessionVars.businessName,
          reason: `Verify identity to ${reason}`,
          phoneLast4Hint: identityState.phoneLast4Hint,
          status: identityState.verified ? 'verified' : 'unverified',
          verifiedAt: identityState.verifiedAt,
        };
        response = {
          verified: identityState.verified,
          buyerId: activeBuyerId,
          phoneLast4Hint: identityState.phoneLast4Hint,
          message: identityState.verified
            ? 'Caller is already verified for this session.'
            : 'Prompted caller with verification card. Ask for 4-digit account PIN or last 4 digits of registered mobile.',
        };
      } else {
        const res = procurementStore.verifyCallerIdentity(ctx.sessionId, activeBuyerId, code);
        identityChanged = res.verified;
        confirmed = res.verified;
        card = {
          kind: 'identity_verify',
          buyerId: activeBuyerId,
          businessName: ctx.sessionVars.businessName,
          reason: `Identity verification (${reason})`,
          phoneLast4Hint: res.state.phoneLast4Hint,
          status: res.verified ? 'verified' : 'unverified',
          verifiedAt: res.state.verifiedAt,
        };
        response = {
          verified: res.verified,
          buyerId: activeBuyerId,
          method: res.state.method,
          verifiedAt: res.state.verifiedAt,
          message: res.message,
        };
      }
      suggestedPrompts = ['Book 30 kg tomatoes for tomorrow 7 AM', 'Reschedule BK-2026-4102 to 7:30 PM'];
      break;
    }

    case 'check_delivery_slots': {
      const slots = procurementStore.getDeliverySlots(ctx.sessionVars.corridor);
      card = {
        kind: 'booking',
        mode: 'slots',
        locality,
        availableSlots: slots,
        message: 'Live delivery bays persisted on the RestroMart dispatch server.',
      };
      response = {
        locality,
        slots: slots.map((s) => ({
          id: s.id,
          label: s.label,
          status: s.status,
          capacityLeft: s.capacityLeft,
        })),
      };
      suggestedPrompts = ['Book 30 kg hybrid tomatoes for tomorrow 7 AM', 'Reschedule BK-2026-4102'];
      break;
    }

    case 'book_delivery_order': {
      const item = String(args.item || 'Hybrid Tomatoes');
      const quantity = Math.max(1, Number(args.quantity || 25));
      const unit = String(args.unit || 'kg');
      const slotHint = args.slotHint ? String(args.slotHint) : 'SLOT-TMR-0700';

      const idGate = requireIdentity(
        `book ${quantity} ${unit} ${item}`,
        `Book ${quantity} ${unit} ${item} for ${slotHint}`,
      );
      if (idGate) return idGate;

      const booked = procurementStore.bookDeliveryOrder({
        activeBuyerId,
        item,
        quantity,
        unit,
        vendorName: args.vendorName ? String(args.vendorName) : undefined,
        locality,
        slotHint,
        forceConflict: scenario === 'slot_conflict',
      });

      if (!booked.ok) {
        confirmed = false;
        card = {
          kind: 'booking',
          mode: 'slot_conflict',
          requestedSlotLabel: booked.requestedSlotLabel,
          item,
          quantity,
          unit,
          locality,
          availableSlots: booked.alternatives,
          message: `${booked.requestedSlotLabel} became unavailable right before commit. Booking is NOT confirmed — choose an open window below.`,
        };
        response = {
          confirmed: false,
          error: 'SLOT_UNAVAILABLE',
          requestedSlot: booked.requestedSlotLabel,
          message: 'Requested slot became unavailable before booking was committed. Booking is NOT confirmed.',
          alternativeSlots: booked.alternatives.map((s) => ({
            id: s.id,
            label: s.label,
            capacityLeft: s.capacityLeft,
          })),
        };
        suggestedPrompts = booked.alternatives[0]
          ? [`Book ${quantity} ${unit} ${item} for ${booked.alternatives[0].window}`, 'Speak to a human specialist']
          : ['Speak to a human specialist'];
      } else {
        confirmed = true;
        receiptId = booked.booking.receiptId;
        card = {
          kind: 'booking',
          mode: 'confirmed',
          booking: booked.booking,
          locality,
        };
        response = {
          confirmed: true,
          bookingId: booked.booking.bookingId,
          receiptId: booked.booking.receiptId,
          vendorName: booked.booking.vendorName,
          item: booked.booking.item,
          quantity: booked.booking.quantity,
          unit: booked.booking.unit,
          totalInr: booked.booking.totalInr,
          slotLabel: booked.booking.slotLabel,
          persisted: true,
        };
        suggestedPrompts = [
          `Reschedule ${booked.booking.bookingId} to tomorrow 10 AM`,
          `Cancel ${booked.booking.bookingId}`,
        ];
      }
      break;
    }

    case 'reschedule_delivery_order': {
      const bookingId = args.bookingId ? String(args.bookingId) : undefined;
      const newSlotHint = String(args.newSlotHint || 'SLOT-TDY-1930');

      const idGate = requireIdentity(
        `reschedule ${bookingId || 'your active booking'}`,
        `Reschedule ${bookingId || 'BK-2026-4102'} to ${newSlotHint}`,
      );
      if (idGate) return idGate;

      const res = procurementStore.rescheduleDeliveryOrder({
        activeBuyerId,
        bookingId,
        newSlotHint,
        forceConflict: scenario === 'slot_conflict',
      });

      if (!res.ok) {
        if (res.code === 'FORBIDDEN') return blockedCrossTenant(res.message);
        confirmed = false;
        card = {
          kind: 'booking',
          mode: 'slot_conflict',
          requestedSlotLabel: newSlotHint,
          locality,
          availableSlots: res.alternatives || procurementStore.getDeliverySlots(),
          message: res.message,
        };
        response = {
          confirmed: false,
          error: res.code,
          message: res.message,
          alternativeSlots: (res.alternatives || []).map((s) => ({ id: s.id, label: s.label })),
        };
      } else {
        confirmed = true;
        receiptId = res.booking.receiptId;
        card = {
          kind: 'booking',
          mode: 'rescheduled',
          booking: res.booking,
          locality,
          message: `Moved from ${res.previousSlotLabel} to ${res.booking.slotLabel}.`,
        };
        response = {
          confirmed: true,
          bookingId: res.booking.bookingId,
          receiptId: res.booking.receiptId,
          previousSlot: res.previousSlotLabel,
          newSlot: res.booking.slotLabel,
          persisted: true,
        };
        suggestedPrompts = ['Check my Khata balance', `Cancel ${res.booking.bookingId}`];
      }
      break;
    }

    case 'cancel_delivery_order': {
      const bookingId = args.bookingId ? String(args.bookingId) : undefined;
      const reason = args.reason ? String(args.reason) : 'Requested by buyer';
      const confirmedByCaller = Boolean(args.confirmedByCaller);

      const idGate = requireIdentity(
        `cancel ${bookingId || 'your active booking'}`,
        `Cancel ${bookingId || 'BK-2026-4102'}`,
      );
      if (idGate) return idGate;

      const lookup = procurementStore.getBookingScoped(bookingId, activeBuyerId);
      if (lookup.forbidden) {
        return blockedCrossTenant('Access denied: cannot cancel another buyer’s order.');
      }
      if (!lookup.booking) {
        confirmed = false;
        response = {
          confirmed: false,
          error: 'NOT_FOUND',
          message: 'No matching active booking found on your account.',
        };
        break;
      }

      if (ctx.guardrails.confirmOrderCancellation && !confirmedByCaller) {
        gated = true;
        confirmed = false;
        card = {
          kind: 'booking',
          mode: 'confirm_cancel',
          booking: lookup.booking,
          locality,
          message: 'Destructive action confirmation required before cancelling persisted booking.',
        };
        response = {
          confirmed: false,
          status: 'awaiting_buyer_confirmation',
          bookingId: lookup.booking.bookingId,
          item: lookup.booking.item,
          slotLabel: lookup.booking.slotLabel,
          message: 'Inline cancellation confirmation card shown. Order is NOT cancelled yet until buyer confirms.',
        };
        suggestedPrompts = [`Yes, confirm cancel ${lookup.booking.bookingId}`, 'Keep booking'];
      } else {
        const res = procurementStore.cancelDeliveryOrder({
          activeBuyerId,
          bookingId: lookup.booking.bookingId,
          reason,
        });
        if (!res.ok) {
          confirmed = false;
          response = { confirmed: false, error: res.code, message: res.message };
        } else {
          confirmed = true;
          receiptId = res.booking.receiptId;
          card = {
            kind: 'booking',
            mode: 'cancelled',
            booking: res.booking,
            locality,
          };
          response = {
            confirmed: true,
            bookingId: res.booking.bookingId,
            receiptId: res.booking.receiptId,
            status: 'cancelled',
            persisted: true,
          };
          suggestedPrompts = ['Check delivery slots', 'Vasai East onion rates'];
        }
      }
      break;
    }

    case 'get_my_bookings': {
      const requestedId = args.bookingId ? String(args.bookingId).trim() : undefined;
      const includeCancelled = Boolean(args.includeCancelled);
      if (requestedId) {
        const lookup = procurementStore.getBookingScoped(requestedId, activeBuyerId);
        if (lookup.forbidden) {
          return blockedCrossTenant(
            `Access denied: booking ${requestedId} belongs to another buyer account.`,
          );
        }
        const matched = lookup.booking ? [lookup.booking] : [];
        card =
          matched.length === 1
            ? {
                kind: 'booking',
                mode: matched[0].status === 'cancelled' ? 'cancelled' : matched[0].status === 'rescheduled' ? 'rescheduled' : 'confirmed',
                booking: matched[0],
                locality: matched[0].locality,
              }
            : { kind: 'bookings_list', buyerId: activeBuyerId, bookings: [] };
        response = {
          buyerId: activeBuyerId,
          count: matched.length,
          bookings: matched,
          message: matched.length === 0 ? `No booking found with ID ${requestedId} for ${activeBuyerId}.` : undefined,
        };
      } else {
        const all = procurementStore.getBookingsScoped(activeBuyerId);
        const list = includeCancelled ? all : all.filter((b) => b.status !== 'cancelled');
        card = {
          kind: 'bookings_list',
          buyerId: activeBuyerId,
          bookings: list,
        };
        response = {
          buyerId: activeBuyerId,
          count: list.length,
          totalIncludingCancelled: all.length,
          bookings: list.map((b) => ({
            bookingId: b.bookingId,
            receiptId: b.receiptId,
            item: b.item,
            quantity: b.quantity,
            unit: b.unit,
            vendorName: b.vendorName,
            slotLabel: b.slotLabel,
            totalInr: b.totalInr,
            status: b.status,
          })),
        };
      }
      suggestedPrompts = ['Check available delivery slots', 'Show my support tickets'];
      break;
    }

    case 'escalate_to_human':
    case 'create_support_ticket': {
      const reason = String(args.reason || 'Caller requested specialist support').trim().slice(0, 180);
      const rawUrg = String(args.urgency || 'normal').toLowerCase();
      const urgency: 'normal' | 'high' | 'critical' =
        rawUrg === 'critical' ? 'critical' : rawUrg === 'high' ? 'high' : 'normal';
      const summary = String(
        args.summary || `Support ticket raised by ${ctx.sessionVars.businessName} (${activeBuyerId}) regarding ${reason}.`,
      ).trim().slice(0, 480);
      const simulateFail = scenario === 'transfer_failed' || Boolean(args.callbackOnly);
      const ticket = procurementStore.createHandoff({
        buyerId: activeBuyerId,
        businessName: ctx.sessionVars.businessName,
        verifiedCaller: identityState.verified,
        reason,
        urgency,
        summary,
        simulateTransferFailure: simulateFail,
      });

      observability.recordTransfer(true);
      outcomeHint = toolName === 'escalate_to_human' ? 'escalated' : 'resolved';
      confirmed = true;
      receiptId = ticket.ticketId;
      card = { kind: 'handoff', ticket };
      response = {
        confirmed: true,
        persisted: true,
        receiptId: ticket.ticketId,
        status: ticket.status,
        ticketId: ticket.ticketId,
        buyerId: ticket.buyerId,
        reason: ticket.reason,
        urgency: ticket.urgency,
        summary: ticket.summary,
        queue: ticket.queue,
        agentName: ticket.agentName,
        callbackSlaMins: ticket.callbackSlaMins,
        fallbackChannel: ticket.fallbackChannel,
        createdAt: ticket.createdAt,
        summaryIncluded: true,
        message: simulateFail
          ? scenario === 'transfer_failed'
            ? `Live human desk is currently busy. Created priority callback ticket ${ticket.ticketId} (ETA ${ticket.callbackSlaMins} mins) with full call summary attached.`
            : `Scheduled priority callback ticket ${ticket.ticketId} (${ticket.urgency} urgency, ETA ${ticket.callbackSlaMins} mins) and saved to database.`
          : `Created & assigned support ticket ${ticket.ticketId} to ${ticket.agentName} (${ticket.queue}, ${ticket.urgency} urgency) with full summary saved to database.`,
      };
      suggestedPrompts = ['Read my support tickets', 'Create an urgent SOS poll'];
      break;
    }

    case 'get_support_tickets': {
      const requestedTicketId = args.ticketId ? String(args.ticketId).trim() : undefined;
      const lookup = procurementStore.getHandoffsScoped(activeBuyerId, requestedTicketId);
      if (lookup.forbidden) {
        return blockedCrossTenant(
          `Access denied: ticket ${requestedTicketId} belongs to another buyer account.`,
        );
      }
      const tickets = lookup.tickets;
      card =
        requestedTicketId && tickets.length === 1
          ? { kind: 'handoff', ticket: tickets[0] }
          : {
              kind: 'tickets_list',
              buyerId: activeBuyerId,
              businessName: ctx.sessionVars.businessName,
              tickets,
            };
      response = {
        buyerId: activeBuyerId,
        count: tickets.length,
        tickets: tickets.map((t) => ({
          ticketId: t.ticketId,
          reason: t.reason,
          urgency: t.urgency,
          status: t.status,
          queue: t.queue,
          agentName: t.agentName,
          callbackSlaMins: t.callbackSlaMins,
          summary: t.summary,
          createdAt: t.createdAt,
        })),
        message:
          tickets.length === 0
            ? requestedTicketId
              ? `No support ticket found with ID ${requestedTicketId} for your account.`
              : 'You currently have no open or past support tickets.'
            : `Found ${tickets.length} persisted support ticket(s) for ${ctx.sessionVars.businessName}.`,
      };
      suggestedPrompts = ['Raise a support ticket', 'Show my SOS polls'];
      break;
    }

    case 'call_mcp_tool': {
      const mcpTool = String(args.toolName || 'mcp_inventory_check');
      const rpcId = `mcp-${Date.now().toString().slice(-5)}`;
      const mcpArgs: Record<string, unknown> = {
        ...(args.item ? { item: args.item } : {}),
        ...(args.slotId ? { slotId: args.slotId } : {}),
        ...(args.invoiceId ? { invoiceId: args.invoiceId } : {}),
        ...(args.erpTarget ? { erpTarget: args.erpTarget } : {}),
        ...(args.orderId ? { orderId: args.orderId } : {}),
        ...(args.channel ? { channel: args.channel } : {}),
        locality,
      };
      const rpcOut = mcpRouter.handleJsonRpc(
        {
          jsonrpc: '2.0',
          id: rpcId,
          method: 'tools/call',
          params: { name: mcpTool, arguments: mcpArgs },
        },
        activeBuyerId,
      );

      const isErr = Boolean(rpcOut.response.error);
      if (isErr && rpcOut.response.error?.code === -32003) {
        return blockedCrossTenant(rpcOut.response.error.message);
      }
      const structured =
        (rpcOut.response.result?.structuredContent as Record<string, unknown> | undefined) ||
        (rpcOut.response.error as unknown as Record<string, unknown>) ||
        {};
      card = {
        kind: 'mcp_result',
        rpcId,
        method: 'tools/call',
        toolName: mcpTool,
        serverName: 'restromart-procurement-mcp',
        ok: !isErr,
        durationMs: rpcOut.durationMs,
        summary: rpcOut.summary,
        payload: structured,
      };
      response = {
        mcpProtocol: 'jsonrpc-2.0',
        toolName: mcpTool,
        ok: !isErr,
        summary: rpcOut.summary,
        data: structured,
      };
      suggestedPrompts = ['Sync KHT-2026-8841 to TallyPrime via MCP', 'Check live paneer FSSAI lot via MCP'];
      break;
    }

    case 'get_mandi_rates':
    case 'find_instant_dispatch': {
      const item = String(args.item || 'Red Onions');
      const maxPrice = typeof args.maxPrice === 'number' ? args.maxPrice : undefined;
      const instantOnly = toolName === 'find_instant_dispatch';
      const quotes = procurementStore.queryMandiRates({
        item,
        locality,
        maxPrice,
        instantOnly,
        mockScenario: scenario,
      });

      card = {
        kind: 'mandi',
        query: item,
        locality,
        updatedAt: `Live • ${nowStr}`,
        maxPriceFilter: maxPrice,
        quotes,
      };

      response = {
        locality,
        item,
        count: quotes.length,
        mockScenario: scenario,
        quotes: quotes.map((q) => ({
          vendorName: q.vendorName,
          grade: q.grade,
          pricePerUnit: q.pricePerUnit,
          unit: q.unit,
          distanceKm: q.distanceKm,
          etaMins: q.etaMins,
          minOrderQty: q.minOrderQty,
          trendDelta: q.trendDelta,
          instantDispatch: q.instantDispatch,
        })),
      };

      suggestedPrompts =
        quotes.length > 0
          ? [`Book ${quotes[0].minOrderQty} ${quotes[0].unit} ${item} for tomorrow 7 AM`, `Launch SOS poll for ${item}`]
          : ['Check nearby tomato rates', 'Escalate to human specialist'];
      break;
    }

    case 'prepare_sos_poll': {
      const item = String(args.item || 'fresh chapatis').trim();
      const benchmark = procurementStore.suggestBenchmarkPrice(item, locality);
      const quantity = Math.max(1, Number(args.quantity) || 20);
      const unit = args.unit && String(args.unit).trim() ? String(args.unit).trim() : benchmark.unit;
      const rawPrice = Number(args.targetPrice);
      const autoPriced = !Number.isFinite(rawPrice) || rawPrice <= 0;
      const targetPrice = autoPriced ? benchmark.pricePerUnit : rawPrice;
      const ttlMinutes = Math.max(5, Math.min(120, Number(args.ttlMinutes) || 30));

      const draft = procurementStore.prepareSosDraft({
        item,
        quantity,
        unit,
        targetPrice,
        locality,
        radiusLabel: ctx.sessionVars.radiusKm.replace('-', '–'),
        ttlMinutes,
        mockScenario: scenario,
      });
      gated = true;
      confirmed = false;
      card = draft;
      response = {
        confirmed: false,
        persistedDraft: true,
        status: 'awaiting_buyer_confirmation',
        pollId: draft.pollId,
        matchedVendors: draft.matchedVendors,
        item: draft.item,
        quantity: draft.quantity,
        unit: draft.unit,
        targetPrice: draft.targetPrice,
        autoPricedFromMandi: autoPriced,
        locality: draft.locality,
        ttlMinutes: draft.ttlMinutes,
        message: `Draft SOS poll ${draft.pollId} saved${autoPriced ? ` using live mandi benchmark ₹${targetPrice}/${unit}` : ''}. Safe-write confirmation card presented — NOT broadcasted until buyer clicks Broadcast SOS or says "yes, broadcast it".`,
      };
      suggestedPrompts = [`Yes, broadcast SOS poll ${draft.pollId}`, 'Show my SOS polls'];
      break;
    }

    case 'broadcast_sos_poll': {
      const requestedPollId = args.pollId ? String(args.pollId).trim() : undefined;
      const existingDraft = requestedPollId ? procurementStore.getPoll(requestedPollId) : undefined;
      const item = String(args.item || existingDraft?.item || 'fresh chapatis').trim();
      const benchmark = procurementStore.suggestBenchmarkPrice(item, locality);
      const quantity = Math.max(1, Number(args.quantity) || existingDraft?.quantity || 20);
      const unit =
        args.unit && String(args.unit).trim()
          ? String(args.unit).trim()
          : existingDraft?.unit || benchmark.unit;
      const rawPrice = Number(args.targetPrice);
      const autoPriced = (!Number.isFinite(rawPrice) || rawPrice <= 0) && !existingDraft?.targetPrice;
      const targetPrice =
        Number.isFinite(rawPrice) && rawPrice > 0
          ? rawPrice
          : existingDraft?.targetPrice || benchmark.pricePerUnit;
      const ttlMinutes = Math.max(5, Math.min(120, Number(args.ttlMinutes) || existingDraft?.ttlMinutes || 30));
      const confirmedByCaller = Boolean(args.confirmedByCaller);

      if (ctx.guardrails.confirmSosBroadcast && !confirmedByCaller) {
        const draft = procurementStore.prepareSosDraft({
          pollId: existingDraft?.pollId,
          item,
          quantity,
          unit,
          targetPrice,
          locality,
          radiusLabel: ctx.sessionVars.radiusKm.replace('-', '–'),
          ttlMinutes,
          mockScenario: scenario,
        });
        gated = true;
        confirmed = false;
        card = draft;
        response = {
          confirmed: false,
          persistedDraft: true,
          status: 'blocked_by_architect_gate',
          pollId: draft.pollId,
          item: draft.item,
          quantity: draft.quantity,
          unit: draft.unit,
          targetPrice: draft.targetPrice,
          autoPricedFromMandi: autoPriced,
          matchedVendors: draft.matchedVendors,
          message: `Architect safe-write gate held broadcast on draft ${draft.pollId} (₹${draft.targetPrice}/${draft.unit}). Ask the buyer to click Broadcast SOS or reply "yes, broadcast it".`,
        };
        suggestedPrompts = [`Yes, broadcast SOS poll ${draft.pollId}`, 'Show my SOS polls'];
      } else {
        const live = procurementStore.broadcastSosPoll({
          pollId: existingDraft?.pollId || requestedPollId,
          item,
          quantity,
          unit,
          targetPrice,
          locality,
          radiusLabel: ctx.sessionVars.radiusKm.replace('-', '–'),
          ttlMinutes,
          mockScenario: scenario,
        });
        confirmed = true;
        receiptId = live.pollId;
        card = live;
        response = {
          confirmed: true,
          persisted: true,
          receiptId: live.pollId,
          status: 'live',
          pollId: live.pollId,
          item: live.item,
          quantity: live.quantity,
          unit: live.unit,
          targetPrice: live.targetPrice,
          autoPricedFromMandi: autoPriced,
          locality: live.locality,
          matchedVendors: live.matchedVendors,
          ttlMinutes: live.ttlMinutes,
          message: `SOS poll ${live.pollId} is now LIVE and broadcasted to ${live.matchedVendors} Instant Dispatch suppliers in ${live.locality} at ₹${live.targetPrice}/${live.unit} target. Live vendor bids will arrive in a few seconds.`,
        };
        suggestedPrompts = [`Check bids on ${live.pollId}`, 'Show my SOS polls'];
      }
      break;
    }

    case 'get_sos_polls': {
      const requestedPollId = args.pollId ? String(args.pollId).trim() : undefined;
      const polls = procurementStore.getPollsList(requestedPollId);
      if (requestedPollId && polls.length === 1) {
        card = polls[0];
      } else if (polls.length === 1 && (polls[0].status === 'live' || polls[0].status === 'pending_confirmation')) {
        card = polls[0];
      } else {
        card = { kind: 'polls_list', polls };
      }
      response = {
        count: polls.length,
        polls: polls.map((p) => ({
          pollId: p.pollId,
          item: p.item,
          quantity: p.quantity,
          unit: p.unit,
          targetPrice: p.targetPrice,
          locality: p.locality,
          status: p.status,
          matchedVendors: p.matchedVendors,
          bidCount: p.bids.length,
          bids: p.bids.map((b) => ({
            bidId: b.id,
            vendorName: b.vendorName,
            pricePerUnit: b.pricePerUnit,
            etaMins: b.etaMins,
            distanceKm: b.distanceKm,
          })),
          orderId: p.orderId,
          handoverPin: p.handoverPin,
        })),
        message:
          polls.length === 0
            ? requestedPollId
              ? `No SOS poll found with ID ${requestedPollId}.`
              : 'No SOS polls created yet.'
            : `Found ${polls.length} persisted SOS poll(s).`,
      };
      const firstLiveWithBid = polls.find((p) => p.status === 'live' && p.bids.length > 0);
      const firstDraft = polls.find((p) => p.status === 'pending_confirmation');
      suggestedPrompts = firstLiveWithBid
        ? [`Accept lowest bid on ${firstLiveWithBid.pollId}`, 'Create an urgent SOS poll']
        : firstDraft
        ? [`Yes, broadcast SOS poll ${firstDraft.pollId}`, 'Create a new SOS poll']
        : ['Create SOS poll for 20 kg paneer', 'Read my support tickets'];
      break;
    }

    case 'accept_sos_bid': {
      const requestedPollId = args.pollId ? String(args.pollId).trim() : undefined;
      const allPolls = procurementStore.getPollsList();
      const targetPoll = requestedPollId
        ? procurementStore.getPoll(requestedPollId)
        : allPolls.find((p) => p.status === 'live' && p.bids.length > 0) || allPolls.find((p) => p.status === 'live');
      if (!targetPoll) {
        confirmed = false;
        response = {
          confirmed: false,
          error: 'NOT_FOUND',
          message: requestedPollId
            ? `SOS poll ${requestedPollId} was not found.`
            : 'No live SOS poll found to accept a bid on.',
        };
        break;
      }
      if (targetPoll.status === 'accepted') {
        confirmed = true;
        receiptId = targetPoll.orderId;
        card = targetPoll;
        response = {
          confirmed: true,
          pollId: targetPoll.pollId,
          orderId: targetPoll.orderId,
          handoverPin: targetPoll.handoverPin,
          message: `SOS poll ${targetPoll.pollId} is already dispatched under order ${targetPoll.orderId} (Handover PIN: ${targetPoll.handoverPin}).`,
        };
        break;
      }
      if (targetPoll.bids.length === 0) {
        confirmed = false;
        card = targetPoll;
        response = {
          confirmed: false,
          error: 'NO_BIDS_YET',
          pollId: targetPoll.pollId,
          message: `SOS poll ${targetPoll.pollId} is still live and awaiting its first vendor bid. Check again in a few seconds.`,
        };
        break;
      }
      const reqBidId = args.bidId ? String(args.bidId).trim() : undefined;
      const reqVendor = args.vendorName ? String(args.vendorName).trim().toLowerCase() : undefined;
      const sortedBids = [...targetPoll.bids].sort((a, b) => a.pricePerUnit - b.pricePerUnit);
      const chosenBid =
        (reqBidId && targetPoll.bids.find((b) => b.id === reqBidId)) ||
        (reqVendor && targetPoll.bids.find((b) => b.vendorName.toLowerCase().includes(reqVendor))) ||
        sortedBids[0];

      const accepted = procurementStore.acceptSosBid(targetPoll.pollId, chosenBid.id, activeBuyerId);
      if (!accepted) {
        confirmed = false;
        response = { confirmed: false, error: 'ACCEPT_FAILED', message: 'Could not lock the selected SOS bid.' };
        break;
      }
      confirmed = true;
      receiptId = accepted.order.orderId;
      card = accepted.poll;
      response = {
        confirmed: true,
        persisted: true,
        receiptId: accepted.order.orderId,
        pollId: accepted.poll.pollId,
        orderId: accepted.order.orderId,
        vendorName: accepted.order.vendorName,
        pricePerUnit: chosenBid.pricePerUnit,
        totalInr: accepted.order.totalInr,
        etaMins: accepted.order.etaMins,
        handoverPin: accepted.order.pin,
        message: `Accepted ${chosenBid.vendorName}'s bid at ₹${chosenBid.pricePerUnit}/${accepted.poll.unit} (total ₹${accepted.order.totalInr}). Order ${accepted.order.orderId} dispatched with Handover PIN ${accepted.order.pin}.`,
      };
      suggestedPrompts = [`Verify PIN for ${accepted.order.orderId}`, 'Show my SOS polls'];
      break;
    }

    case 'get_khata_balance': {
      const vendorFilter = args.vendorName ? String(args.vendorName) : undefined;
      const summary = procurementStore.getKhataSummary(
        vendorFilter,
        ctx.sessionVars.creditLimitInr,
        activeBuyerId,
      );
      card = {
        kind: 'khata',
        buyerId: activeBuyerId,
        businessName: ctx.sessionVars.businessName,
        totalOutstandingInr: summary.totalOutstandingInr,
        creditLimitInr: summary.creditLimitInr,
        invoices: summary.invoices,
      };
      response = {
        buyerId: activeBuyerId,
        totalOutstandingInr: summary.totalOutstandingInr,
        availableCreditInr: Math.max(0, summary.creditLimitInr - summary.totalOutstandingInr),
        dueInvoices: summary.invoices
          .filter((i) => i.status === 'due')
          .map((i) => ({
            id: i.id,
            vendorName: i.vendorName,
            amountInr: i.amountInr,
            dueInDays: i.dueInDays,
            dueDate: i.dueDate,
          })),
      };
      const firstDue = summary.invoices.find((i) => i.status === 'due');
      suggestedPrompts = firstDue
        ? [`Sync ${firstDue.id} to TallyPrime via MCP`, `Settle ${firstDue.vendorName} invoice via UPI`]
        : ['Check tomato rates', 'Check delivery slots'];
      break;
    }

    case 'prepare_khata_settlement': {
      const invoiceId = args.invoiceId ? String(args.invoiceId) : undefined;
      const vendorName = args.vendorName ? String(args.vendorName) : undefined;
      const idGate = requireIdentity(
        `settle Khata invoice ${invoiceId || vendorName || ''}`.trim(),
        `Settle ${vendorName || invoiceId || 'Shree Ganesh Mandi'} invoice via UPI`,
      );
      if (idGate) return idGate;

      const summary = procurementStore.getKhataSummary(
        undefined,
        ctx.sessionVars.creditLimitInr,
        activeBuyerId,
      );
      const target =
        summary.invoices.find(
          (i) => i.status === 'due' && invoiceId && i.id.toLowerCase() === invoiceId.toLowerCase(),
        ) ||
        summary.invoices.find(
          (i) =>
            i.status === 'due' &&
            vendorName &&
            i.vendorName.toLowerCase().includes(vendorName.toLowerCase()),
        ) ||
        summary.invoices.find((i) => i.status === 'due');

      if (!target) {
        response = { confirmed: false, status: 'no_due_invoices', message: 'All 7-day Udhaar Khata invoices are settled.' };
        card = {
          kind: 'khata',
          buyerId: activeBuyerId,
          businessName: ctx.sessionVars.businessName,
          totalOutstandingInr: 0,
          creditLimitInr: ctx.sessionVars.creditLimitInr,
          invoices: summary.invoices,
        };
      } else if (!ctx.guardrails.confirmKhataSettlement) {
        const settled = procurementStore.settleKhataInvoice(target.id, activeBuyerId);
        const refreshed = procurementStore.getKhataSummary(
          undefined,
          ctx.sessionVars.creditLimitInr,
          activeBuyerId,
        );
        confirmed = true;
        receiptId = settled.invoice?.utrRef;
        card = {
          kind: 'khata',
          buyerId: activeBuyerId,
          businessName: ctx.sessionVars.businessName,
          totalOutstandingInr: refreshed.totalOutstandingInr,
          creditLimitInr: refreshed.creditLimitInr,
          invoices: refreshed.invoices,
        };
        response = {
          confirmed: true,
          status: 'settled',
          invoiceId: target.id,
          vendorName: target.vendorName,
          amountInr: target.amountInr,
          utrRef: settled.invoice?.utrRef,
        };
      } else {
        gated = true;
        confirmed = false;
        card = {
          kind: 'khata',
          buyerId: activeBuyerId,
          businessName: ctx.sessionVars.businessName,
          totalOutstandingInr: summary.totalOutstandingInr,
          creditLimitInr: summary.creditLimitInr,
          pendingSettlementInvoiceId: target.id,
          invoices: summary.invoices,
        };
        response = {
          confirmed: false,
          status: 'awaiting_upi_confirmation',
          invoiceId: target.id,
          vendorName: target.vendorName,
          amountInr: target.amountInr,
          upiId: target.upiId,
          message: 'UPI settlement confirmation card shown. Payment is NOT completed yet until buyer clicks Confirm UPI.',
        };
      }
      suggestedPrompts = ['Vasai East onion rates', 'Verify handover PIN'];
      break;
    }

    case 'verify_handover_pin': {
      const requestedOrderId = args.orderId ? String(args.orderId) : undefined;
      const pin = args.pin ? String(args.pin).trim() : undefined;
      const lookup = procurementStore.getOrderScoped(requestedOrderId, activeBuyerId);
      if (lookup.forbidden) {
        return blockedCrossTenant('Access denied: this delivery order belongs to another buyer account.');
      }
      const order = lookup.order;

      if (!order) {
        response = { confirmed: false, status: 'not_found', message: 'No active deliveries found for handover verification.' };
      } else if (pin && pin.length === 4) {
        const check = procurementStore.verifyHandoverPin(order.orderId, pin, activeBuyerId);
        confirmed = check.verified;
        card = {
          kind: 'handover',
          orderId: order.orderId,
          vendorName: order.vendorName,
          itemSummary: order.itemSummary,
          totalInr: order.totalInr,
          expectedPinHint: `••${order.pin.slice(-2)}`,
          status: check.verified ? 'verified' : 'awaiting_pin',
          verifiedAt: check.order?.verifiedAt,
        };
        response = {
          confirmed: check.verified,
          status: check.verified ? 'verified' : 'mismatch',
          orderId: order.orderId,
          vendorName: order.vendorName,
          reason: check.reason,
        };
      } else {
        gated = true;
        confirmed = false;
        card = {
          kind: 'handover',
          orderId: order.orderId,
          vendorName: order.vendorName,
          itemSummary: order.itemSummary,
          totalInr: order.totalInr,
          expectedPinHint: order.pin,
          status: order.status === 'delivered' ? 'verified' : 'awaiting_pin',
          verifiedAt: order.verifiedAt,
        };
        response = {
          confirmed: false,
          status: 'awaiting_pin_entry',
          orderId: order.orderId,
          vendorName: order.vendorName,
          itemSummary: order.itemSummary,
          etaMins: order.etaMins,
          demoPinForBuyer: order.pin,
        };
      }
      suggestedPrompts = ['Check Khata balance', 'Check business hours'];
      break;
    }

    case 'open_deal_chat': {
      const vendorName = String(args.vendorName || 'Shree Ganesh Mandi');
      const item = String(args.item || 'Red Onions');
      const quantity = Number(args.quantity || 50);
      const unit = String(args.unit || 'kg');
      const quotes = procurementStore.queryMandiRates({ item, locality, mockScenario: scenario });
      const matchedQuote =
        quotes.find((q) => q.vendorName.toLowerCase().includes(vendorName.toLowerCase())) || quotes[0];
      const quotedPrice = matchedQuote?.pricePerUnit ?? 34;
      const offerPrice =
        typeof args.offerPrice === 'number' && args.offerPrice > 0
          ? args.offerPrice
          : Math.round(quotedPrice * 0.95 * 100) / 100;

      if (ctx.guardrails.confirmDealChat) {
        gated = true;
        confirmed = false;
        card = {
          kind: 'deal_chat',
          dealId: `DL-${Math.floor(2000 + Math.random() * 7999)}`,
          vendorId: matchedQuote?.vendorId || 'vnd-ganesh',
          vendorName: matchedQuote?.vendorName || vendorName,
          item: matchedQuote?.item || item,
          quantity,
          unit: matchedQuote?.unit || unit,
          quotedPrice,
          offerPrice,
          locality,
          status: 'pending_confirmation',
        };
        response = {
          confirmed: false,
          status: 'awaiting_confirmation',
          vendorName: card.vendorName,
          item: card.item,
          quantity: card.quantity,
          unit: card.unit,
          quotedPrice,
          offerPrice,
        };
      } else {
        const opened = procurementStore.openDealChat({
          vendorId: matchedQuote?.vendorId || 'vnd-ganesh',
          vendorName: matchedQuote?.vendorName || vendorName,
          item: matchedQuote?.item || item,
          quantity,
          unit: matchedQuote?.unit || unit,
          quotedPrice,
          offerPrice,
          locality,
        });
        confirmed = true;
        receiptId = opened.dealId;
        card = opened;
        response = {
          confirmed: true,
          status: 'open',
          dealId: opened.dealId,
          vendorName: opened.vendorName,
          vendorReply: opened.vendorReply,
        };
      }
      suggestedPrompts = ['Check Khata balance', 'Check hybrid tomato rates'];
      break;
    }

    default: {
      response = { error: `Unknown tool: ${toolName}` };
      return {
        response,
        trace: {
          id: `tr-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          timestamp: nowStr,
          source: ctx.source,
          toolName,
          args,
          result: response,
          durationMs: Math.max(1, Date.now() - started),
          mocked: ctx.mockToolsOn,
          status: 'error',
        },
      };
    }
  }

  return {
    response,
    card,
    suggestedPrompts,
    outcomeHint,
    identityChanged,
    trace: {
      id: `tr-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      timestamp: nowStr,
      source: ctx.source,
      toolName,
      args,
      result: response,
      durationMs: Math.max(4, Date.now() - started),
      mocked: ctx.mockToolsOn,
      gated,
      confirmed,
      receiptId,
      status: 'ok',
    },
  };
}
