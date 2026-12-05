import type {
  ArchitectGuardrails,
  ChatMessage,
  SavedSession,
  SessionVars,
  ToolTraceEntry,
  VoiceSettings,
} from '../types/procurement';

export const DEFAULT_SESSION_VARS: SessionVars = {
  role: 'BUYER',
  businessName: 'Hotel Royal Palace',
  buyerId: 'RM-BUY-2026-0412',
  locality: 'Vasai East',
  radiusKm: '1-5km',
  deliverySlaMins: 35,
  creditLimitInr: 75000,
  corridor: 'main',
};

export const DEFAULT_VOICE_SETTINGS: VoiceSettings = {
  voiceName: 'Zephyr',
  autoSpeakReplies: false,
  noiseSuppression: true,
  echoCancellation: true,
  bargeInEnabled: true,
  inputDeviceId: '',
  liveThinking: 'fast',
  theme: 'light',
};

export const DEFAULT_GUARDRAILS: ArchitectGuardrails = {
  confirmSosBroadcast: true,
  confirmKhataSettlement: true,
  confirmHandoverPin: true,
  confirmDealChat: true,
  requireIdentityForMutations: true,
  confirmOrderCancellation: true,
};

export const INITIAL_QUICK_PROMPTS = [
  'Vasai East onion rates',
  'Khata balance',
];

export function createSampleSosMessages(vars: SessionVars): ChatMessage[] {
  return [
    {
      id: 'sample-user-1',
      role: 'user',
      source: 'voice',
      metaLabel: `${vars.businessName} • ${vars.buyerId}`,
      timestamp: '12:18 PM',
      text: '"Need 150 fresh chapatis in 35 mins for Vasai East — check nearby Instant Dispatch vendors."',
    },
    {
      id: 'sample-assistant-1',
      role: 'assistant',
      source: 'voice',
      timestamp: '12:18 PM',
      text: 'Found 2 Instant Dispatch roti makers within 2.8 km of Vasai East starting at ₹4.20/pc (ETA 24 mins).',
      card: {
        kind: 'sos',
        pollId: 'SOS-4120',
        item: 'fresh chapatis',
        quantity: 150,
        unit: 'pc',
        targetPrice: 4.5,
        locality: vars.locality,
        radiusLabel: vars.radiusKm.replace('-', '–').replace('km', ' km'),
        ttlMinutes: 30,
        matchedVendors: 2,
        status: 'pending_confirmation',
        bids: [],
      },
    },
  ];
}

export const INITIAL_TOOL_TRACES: ToolTraceEntry[] = [
  {
    id: 'tr-init-1',
    timestamp: '12:18:04',
    source: 'live',
    toolName: 'find_instant_dispatch',
    args: { item: 'fresh chapatis', locality: 'Vasai East' },
    result: {
      count: 2,
      vendors: ['Annapurna Roti Kendra (1.9 km, ₹4.20/pc)', 'Swadisht Tawa Express (2.8 km, ₹4.45/pc)'],
      fastestEtaMins: 24,
    },
    durationMs: 42,
    mocked: false,
    status: 'ok',
  },
  {
    id: 'tr-init-2',
    timestamp: '12:18:05',
    source: 'live',
    toolName: 'prepare_sos_poll',
    args: {
      item: 'fresh chapatis',
      quantity: 150,
      unit: 'pc',
      targetPrice: 4.5,
      locality: 'Vasai East',
      ttlMinutes: 30,
    },
    result: {
      status: 'awaiting_buyer_confirmation',
      pollId: 'SOS-4120',
      matchedVendors: 2,
    },
    durationMs: 18,
    mocked: false,
    gated: true,
    status: 'ok',
  },
];

export const SEEDED_HISTORY_SESSIONS: SavedSession[] = [
  {
    id: 'hist-morning-mandi',
    title: 'Morning onion & tomato mandi rates',
    updatedAt: 'Today, 07:40 AM',
    language: 'Hinglish',
    corridor: 'main',
    messageCount: 2,
    quickPrompts: ['Check ginger rates', 'Khata balance'],
    messages: [
      {
        id: 'h1-u',
        role: 'user',
        source: 'voice',
        metaLabel: 'Hotel Royal Palace • RM-BUY-2026-0412',
        timestamp: '07:40 AM',
        text: '"Vasai East mein aaj kaanda aur tamatar ka kya rate chal raha hai?"',
      },
      {
        id: 'h1-a',
        role: 'assistant',
        source: 'voice',
        timestamp: '07:40 AM',
        text: 'Aaj Vasai East mein Grade A Red Onions ₹34–₹37/kg aur Hybrid Tomatoes ₹28/kg (Shree Ganesh Mandi, 2.1 km) chal rahe hain. 50 kg ka deal chat kholu?',
      },
    ],
  },
  {
    id: 'hist-paneer-dispatch',
    title: '12 kg Malai Paneer dispatch + PIN',
    updatedAt: 'Yesterday, 06:15 PM',
    language: 'मराठी (Marathi)',
    corridor: 'main',
    messageCount: 2,
    quickPrompts: ['Verify handover PIN', 'Khata balance'],
    messages: [
      {
        id: 'h2-u',
        role: 'user',
        source: 'voice',
        metaLabel: 'Hotel Royal Palace • RM-BUY-2026-0412',
        timestamp: '06:15 PM',
        text: '"Sahyadri Dairy कडून 12 kg पनीर ऑर्डर करा, संध्याकाळच्या सर्व्हिससाठी."',
      },
      {
        id: 'h2-a',
        role: 'assistant',
        source: 'voice',
        timestamp: '06:15 PM',
        text: 'Sahyadri Dairy Co. (1.7 km) कडून 12 kg Fresh Malai Paneer ₹332/kg दराने (एकूण ₹3,984) बुक केले आहे. डिलिव्हरीसाठी 4-अंकी handover PIN: 4829.',
      },
    ],
  },
  {
    id: 'hist-khata-konkan',
    title: 'Konkan Spice Traders Khata settlement',
    updatedAt: '02 Dec, 11:18 AM',
    language: 'English',
    corridor: 'main',
    messageCount: 2,
    quickPrompts: ['Khata balance', 'Sunflower oil tin price'],
    messages: [
      {
        id: 'h3-u',
        role: 'user',
        source: 'text',
        metaLabel: 'Hotel Royal Palace • RM-BUY-2026-0412',
        timestamp: '11:17 AM',
        text: 'Settle Konkan Spice Traders invoice KHT-2026-8620 via UPI.',
      },
      {
        id: 'h3-a',
        role: 'assistant',
        source: 'text',
        timestamp: '11:18 AM',
        text: 'Settled invoice KHT-2026-8620 (₹11,400) for Konkan Spice Traders via UPI. Reference UTR633619482710 recorded on your 7-day Udhaar Khata.',
      },
    ],
  },
];
