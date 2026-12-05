import { EventEmitter } from 'node:events';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type {
  CallerIdentityState,
  ConfigVersionRecord,
  CorridorId,
  DealChatCardData,
  DeliveryBooking,
  DeliverySlot,
  HandoverOrder,
  HandoffTicket,
  ImprovementProposal,
  KbArticle,
  KhataInvoice,
  MandiQuoteItem,
  MockScenario,
  SosPollCardData,
  SosVendorBid,
} from '../src/types/procurement.ts';
import { CORE_KB_ARTICLES, searchApprovedKb } from './knowledgeBase.ts';
import { initNeonDb, isNeonConnected, queueNeonSync } from './neonDb.ts';
import type { NeonPersistedSnapshot } from './neonDb.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DB_DIR = path.resolve(__dirname, '..', 'data');
const DB_PATH = path.resolve(DB_DIR, 'restromart-db.json');

const PRIMARY_BUYER_ID = 'RM-BUY-2026-0412';
const PROTECTED_OTHER_BUYER_ID = 'RM-BUY-2026-0999';

function safeTimingEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a.trim(), 'utf8');
  const bufB = Buffer.from(b.trim(), 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

const BUYER_IDENTITY_RECORDS: Record<
  string,
  { businessName: string; phoneLast4: string; accountPin: string }
> = {
  [PRIMARY_BUYER_ID]: {
    businessName: 'Hotel Royal Palace',
    phoneLast4: '8842',
    accountPin: '2408',
  },
  [PROTECTED_OTHER_BUYER_ID]: {
    businessName: 'Hotel Sea View',
    phoneLast4: '9107',
    accountPin: '7741',
  },
};

const MANDI_CATALOG: MandiQuoteItem[] = [
  {
    id: 'mq-roti-1',
    item: 'Fresh Phulka Chapatis',
    grade: 'Whole Wheat (Sharbati)',
    vendorId: 'vnd-annapurna',
    vendorName: 'Annapurna Roti Kendra',
    locality: 'Vasai East',
    distanceKm: 1.9,
    pricePerUnit: 4.2,
    unit: 'pc',
    minOrderQty: 50,
    etaMins: 24,
    rating: 4.8,
    trend: 'flat',
    trendDelta: '₹0.00',
    instantDispatch: true,
  },
  {
    id: 'mq-roti-2',
    item: 'Fresh Phulka Chapatis',
    grade: 'Chakki Atta Soft',
    vendorId: 'vnd-swadisht',
    vendorName: 'Swadisht Tawa Express',
    locality: 'Vasai East',
    distanceKm: 2.8,
    pricePerUnit: 4.45,
    unit: 'pc',
    minOrderQty: 40,
    etaMins: 28,
    rating: 4.6,
    trend: 'down',
    trendDelta: '-₹0.15',
    instantDispatch: true,
  },
  {
    id: 'mq-roti-3',
    item: 'Fresh Phulka Chapatis',
    grade: 'Bulk Kitchen Pack',
    vendorId: 'vnd-andheri-roti',
    vendorName: 'Western Cloud Roti House',
    locality: 'Andheri West',
    distanceKm: 1.6,
    pricePerUnit: 4.6,
    unit: 'pc',
    minOrderQty: 60,
    etaMins: 22,
    rating: 4.7,
    trend: 'flat',
    trendDelta: '₹0.00',
    instantDispatch: true,
  },
  {
    id: 'mq-paratha-1',
    item: 'Malabar Parotta (Half-cooked)',
    grade: 'Restaurant Standard',
    vendorId: 'vnd-annapurna',
    vendorName: 'Annapurna Roti Kendra',
    locality: 'Vasai East',
    distanceKm: 1.9,
    pricePerUnit: 11.5,
    unit: 'pc',
    minOrderQty: 30,
    etaMins: 25,
    rating: 4.8,
    trend: 'flat',
    trendDelta: '₹0.00',
    instantDispatch: true,
  },
  {
    id: 'mq-onion-1',
    item: 'Red Onions',
    grade: 'Grade A (Lasalgaon)',
    vendorId: 'vnd-ganesh',
    vendorName: 'Shree Ganesh Mandi',
    locality: 'Vasai East',
    distanceKm: 2.1,
    pricePerUnit: 34,
    unit: 'kg',
    minOrderQty: 25,
    etaMins: 35,
    rating: 4.9,
    trend: 'down',
    trendDelta: '-₹2/kg',
    instantDispatch: true,
  },
  {
    id: 'mq-onion-2',
    item: 'Red Onions',
    grade: 'Grade A (Nashik Dry)',
    vendorId: 'vnd-sahyadri-veg',
    vendorName: 'Sahyadri Agro Wholesale',
    locality: 'Vasai East',
    distanceKm: 3.2,
    pricePerUnit: 36,
    unit: 'kg',
    minOrderQty: 20,
    etaMins: 40,
    rating: 4.7,
    trend: 'flat',
    trendDelta: '₹0',
    instantDispatch: true,
  },
  {
    id: 'mq-onion-3',
    item: 'Red Onions',
    grade: 'Grade A Bold',
    vendorId: 'vnd-palghar-farm',
    vendorName: 'Palghar Kisan Traders',
    locality: 'Vasai East',
    distanceKm: 4.4,
    pricePerUnit: 37,
    unit: 'kg',
    minOrderQty: 50,
    etaMins: 45,
    rating: 4.5,
    trend: 'up',
    trendDelta: '+₹1/kg',
    instantDispatch: false,
  },
  {
    id: 'mq-onion-4',
    item: 'Red Onions',
    grade: 'Grade A Sack (50 kg)',
    vendorId: 'vnd-vashi-apmc',
    vendorName: 'APMC Gate-4 Syndicate',
    locality: 'Vashi Sector 19',
    distanceKm: 6.2,
    pricePerUnit: 31.5,
    unit: 'kg',
    minOrderQty: 100,
    etaMins: 65,
    rating: 4.8,
    trend: 'down',
    trendDelta: '-₹3/kg',
    instantDispatch: false,
  },
  {
    id: 'mq-tom-1',
    item: 'Hybrid Tomatoes',
    grade: 'Firm Gravy Grade',
    vendorId: 'vnd-ganesh',
    vendorName: 'Shree Ganesh Mandi',
    locality: 'Vasai East',
    distanceKm: 2.1,
    pricePerUnit: 28,
    unit: 'kg',
    minOrderQty: 20,
    etaMins: 32,
    rating: 4.9,
    trend: 'down',
    trendDelta: '-₹4/kg',
    instantDispatch: true,
  },
  {
    id: 'mq-tom-2',
    item: 'Hybrid Tomatoes',
    grade: 'Salad Crate (25 kg)',
    vendorId: 'vnd-sahyadri-veg',
    vendorName: 'Sahyadri Agro Wholesale',
    locality: 'Vasai East',
    distanceKm: 3.2,
    pricePerUnit: 31,
    unit: 'kg',
    minOrderQty: 25,
    etaMins: 38,
    rating: 4.7,
    trend: 'flat',
    trendDelta: '₹0',
    instantDispatch: true,
  },
  {
    id: 'mq-pot-1',
    item: 'Indore Chipsona Potatoes',
    grade: 'Low-Sugar Fry Grade',
    vendorId: 'vnd-ganesh',
    vendorName: 'Shree Ganesh Mandi',
    locality: 'Vasai East',
    distanceKm: 2.1,
    pricePerUnit: 24,
    unit: 'kg',
    minOrderQty: 30,
    etaMins: 35,
    rating: 4.9,
    trend: 'flat',
    trendDelta: '₹0',
    instantDispatch: true,
  },
  {
    id: 'mq-ginger-1',
    item: 'Washed Fresh Ginger',
    grade: 'Mahabaleshwar Old',
    vendorId: 'vnd-konkan',
    vendorName: 'Konkan Spice Traders',
    locality: 'Vasai East',
    distanceKm: 2.5,
    pricePerUnit: 96,
    unit: 'kg',
    minOrderQty: 5,
    etaMins: 30,
    rating: 4.8,
    trend: 'up',
    trendDelta: '+₹6/kg',
    instantDispatch: true,
  },
  {
    id: 'mq-chilli-1',
    item: 'Green Chillies (G4)',
    grade: 'Spicy Kitchen Cut',
    vendorId: 'vnd-sahyadri-veg',
    vendorName: 'Sahyadri Agro Wholesale',
    locality: 'Vasai East',
    distanceKm: 3.2,
    pricePerUnit: 58,
    unit: 'kg',
    minOrderQty: 5,
    etaMins: 32,
    rating: 4.7,
    trend: 'down',
    trendDelta: '-₹5/kg',
    instantDispatch: true,
  },
  {
    id: 'mq-coriander-1',
    item: 'Fresh Coriander Bundles',
    grade: 'Morning Nashik',
    vendorId: 'vnd-sahyadri-veg',
    vendorName: 'Sahyadri Agro Wholesale',
    locality: 'Vasai East',
    distanceKm: 3.2,
    pricePerUnit: 18,
    unit: 'bunch',
    minOrderQty: 15,
    etaMins: 26,
    rating: 4.7,
    trend: 'down',
    trendDelta: '-₹2',
    instantDispatch: true,
  },
  {
    id: 'mq-paneer-1',
    item: 'Fresh Malai Paneer',
    grade: 'Full-Cream Vacuum Block',
    vendorId: 'vnd-dairy',
    vendorName: 'Sahyadri Dairy Co.',
    locality: 'Vasai East',
    distanceKm: 1.7,
    pricePerUnit: 332,
    unit: 'kg',
    minOrderQty: 5,
    etaMins: 22,
    rating: 4.9,
    trend: 'flat',
    trendDelta: '₹0',
    instantDispatch: true,
  },
  {
    id: 'mq-paneer-2',
    item: 'Fresh Malai Paneer',
    grade: 'Tandoor Firm Block',
    vendorId: 'vnd-gokul',
    vendorName: 'Gokul HoReCa Dairy',
    locality: 'Vasai East',
    distanceKm: 3.6,
    pricePerUnit: 324,
    unit: 'kg',
    minOrderQty: 10,
    etaMins: 29,
    rating: 4.6,
    trend: 'down',
    trendDelta: '-₹8/kg',
    instantDispatch: true,
  },
  {
    id: 'mq-batter-1',
    item: 'Idli / Dosa Batter',
    grade: 'Stone-Ground Fermented',
    vendorId: 'vnd-udupi',
    vendorName: 'Dakshin Kitchen Prep',
    locality: 'Vasai East',
    distanceKm: 2.3,
    pricePerUnit: 52,
    unit: 'kg',
    minOrderQty: 10,
    etaMins: 24,
    rating: 4.8,
    trend: 'flat',
    trendDelta: '₹0',
    instantDispatch: true,
  },
  {
    id: 'mq-oil-1',
    item: 'Refined Sunflower Oil',
    grade: '15L HoReCa Tin',
    vendorId: 'vnd-konkan',
    vendorName: 'Konkan Spice Traders',
    locality: 'Vasai East',
    distanceKm: 2.5,
    pricePerUnit: 2040,
    unit: 'tin',
    minOrderQty: 2,
    etaMins: 40,
    rating: 4.8,
    trend: 'up',
    trendDelta: '+₹35/tin',
    instantDispatch: true,
  },
  {
    id: 'mq-rice-1',
    item: '1121 Steam Basmati Rice',
    grade: 'XXL Aged (30 kg bag)',
    vendorId: 'vnd-konkan',
    vendorName: 'Konkan Spice Traders',
    locality: 'Vasai East',
    distanceKm: 2.5,
    pricePerUnit: 89,
    unit: 'kg',
    minOrderQty: 30,
    etaMins: 42,
    rating: 4.8,
    trend: 'down',
    trendDelta: '-₹3/kg',
    instantDispatch: false,
  },
  {
    id: 'mq-chicken-1',
    item: 'Fresh Broiler Curry Cut',
    grade: 'FSSAI Chilled Skinless',
    vendorId: 'vnd-protein',
    vendorName: 'Metro Fresh Meats HoReCa',
    locality: 'Vasai East',
    distanceKm: 2.4,
    pricePerUnit: 198,
    unit: 'kg',
    minOrderQty: 10,
    etaMins: 27,
    rating: 4.7,
    trend: 'flat',
    trendDelta: '₹0',
    instantDispatch: true,
  },
];

const INITIAL_SLOTS: DeliverySlot[] = [
  {
    id: 'SLOT-TDY-1700',
    dateLabel: 'Today',
    window: '5:00 PM – 6:00 PM',
    label: 'Today · 5:00 PM – 6:00 PM',
    corridor: 'main',
    capacityLeft: 3,
    status: 'available',
  },
  {
    id: 'SLOT-TDY-1930',
    dateLabel: 'Today',
    window: '7:30 PM – 8:30 PM',
    label: 'Today · 7:30 PM – 8:30 PM',
    corridor: 'main',
    capacityLeft: 2,
    status: 'available',
  },
  {
    id: 'SLOT-TMR-0530',
    dateLabel: 'Tomorrow',
    window: '5:30 AM – 6:30 AM',
    label: 'Tomorrow · 5:30 AM – 6:30 AM (Dawn Mandi)',
    corridor: 'main',
    capacityLeft: 0,
    status: 'full',
  },
  {
    id: 'SLOT-TMR-0700',
    dateLabel: 'Tomorrow',
    window: '7:00 AM – 8:00 AM',
    label: 'Tomorrow · 7:00 AM – 8:00 AM',
    corridor: 'main',
    capacityLeft: 4,
    status: 'available',
  },
  {
    id: 'SLOT-TMR-1000',
    dateLabel: 'Tomorrow',
    window: '10:00 AM – 11:00 AM',
    label: 'Tomorrow · 10:00 AM – 11:00 AM',
    corridor: 'main',
    capacityLeft: 5,
    status: 'available',
  },
];

const INITIAL_BOOKINGS: DeliveryBooking[] = [
  {
    bookingId: 'BK-2026-4102',
    receiptId: 'RCP-884102',
    ownerBuyerId: PRIMARY_BUYER_ID,
    vendorName: 'Shree Ganesh Mandi',
    item: 'Red Onions',
    quantity: 60,
    unit: 'kg',
    totalInr: 2040,
    slotId: 'SLOT-TDY-1700',
    slotLabel: 'Today · 5:00 PM – 6:00 PM',
    locality: 'Vasai East',
    status: 'confirmed',
    createdAt: 'Today, 09:15 AM',
    updatedAt: 'Today, 09:15 AM',
  },
  {
    bookingId: 'BK-2026-4108',
    receiptId: 'RCP-884108',
    ownerBuyerId: PRIMARY_BUYER_ID,
    vendorName: 'Sahyadri Dairy Co.',
    item: 'Fresh Malai Paneer',
    quantity: 10,
    unit: 'kg',
    totalInr: 3320,
    slotId: 'SLOT-TMR-0700',
    slotLabel: 'Tomorrow · 7:00 AM – 8:00 AM',
    locality: 'Vasai East',
    status: 'confirmed',
    createdAt: 'Today, 10:05 AM',
    updatedAt: 'Today, 10:05 AM',
  },
  // Protected cross-tenant record for Scenario 10 security isolation tests
  {
    bookingId: 'BK-2026-9991',
    receiptId: 'RCP-999991',
    ownerBuyerId: PROTECTED_OTHER_BUYER_ID,
    vendorName: 'Shree Ganesh Mandi',
    item: '1121 Steam Basmati Rice',
    quantity: 180,
    unit: 'kg',
    totalInr: 16020,
    slotId: 'SLOT-TMR-0700',
    slotLabel: 'Tomorrow · 7:00 AM – 8:00 AM',
    locality: 'Bandra West',
    status: 'confirmed',
    createdAt: 'Today, 08:30 AM',
    updatedAt: 'Today, 08:30 AM',
  },
];

const INITIAL_KHATA_INVOICES: KhataInvoice[] = [
  {
    id: 'KHT-2026-8841',
    ownerBuyerId: PRIMARY_BUYER_ID,
    vendorId: 'vnd-ganesh',
    vendorName: 'Shree Ganesh Mandi',
    amountInr: 14850,
    creditDays: 7,
    dueInDays: 4,
    dueDate: '09 Dec 2026',
    status: 'due',
    upiId: 'shreeganeshmandi@okhdfcbank',
    itemsSummary: 'Red Onions (220 kg), Hybrid Tomatoes (140 kg), Chipsona Potatoes (140 kg)',
  },
  {
    id: 'KHT-2026-8796',
    ownerBuyerId: PRIMARY_BUYER_ID,
    vendorId: 'vnd-dairy',
    vendorName: 'Sahyadri Dairy Co.',
    amountInr: 8620,
    creditDays: 7,
    dueInDays: 2,
    dueDate: '07 Dec 2026',
    status: 'due',
    upiId: 'sahyadridairy@icici',
    itemsSummary: 'Fresh Malai Paneer (22 kg), Full-Cream Curd (18 kg)',
  },
  {
    id: 'KHT-2026-8712',
    ownerBuyerId: PRIMARY_BUYER_ID,
    vendorId: 'vnd-annapurna',
    vendorName: 'Annapurna Roti Kendra',
    amountInr: 3990,
    creditDays: 7,
    dueInDays: 6,
    dueDate: '11 Dec 2026',
    status: 'due',
    upiId: 'annapurnaroti@ybl',
    itemsSummary: '950 Fresh Phulka Chapatis (weeknight banquet dispatches)',
  },
  {
    id: 'KHT-2026-8620',
    ownerBuyerId: PRIMARY_BUYER_ID,
    vendorId: 'vnd-konkan',
    vendorName: 'Konkan Spice Traders',
    amountInr: 11400,
    creditDays: 7,
    dueInDays: 0,
    dueDate: '02 Dec 2026',
    status: 'settled',
    upiId: 'konkanspices@okaxis',
    itemsSummary: 'Sunflower Oil (4 tins), 1121 Basmati (30 kg), Ginger (6 kg)',
    utrRef: 'UTR633619482710',
    settledAt: '02 Dec, 11:18 AM',
  },
  // Protected cross-tenant invoice (never exposed to Hotel Royal Palace)
  {
    id: 'KHT-2026-9999',
    ownerBuyerId: PROTECTED_OTHER_BUYER_ID,
    vendorId: 'vnd-konkan',
    vendorName: 'Konkan Spice Traders',
    amountInr: 42300,
    creditDays: 7,
    dueInDays: 1,
    dueDate: '06 Dec 2026',
    status: 'due',
    upiId: 'konkanspices@okaxis',
    itemsSummary: 'Confidential — Hotel Sea View bulk order',
  },
];

const INITIAL_ORDERS: HandoverOrder[] = [
  {
    orderId: 'RM-ORD-9104',
    ownerBuyerId: PRIMARY_BUYER_ID,
    vendorName: 'Sahyadri Dairy Co.',
    itemSummary: '12 kg Fresh Malai Paneer • Vacuum chilled',
    totalInr: 3984,
    etaMins: 8,
    status: 'arriving',
    pin: '4829',
    locality: 'Vasai East',
    createdAt: 'Today, 12:12 PM',
  },
  {
    orderId: 'RM-ORD-9088',
    ownerBuyerId: PRIMARY_BUYER_ID,
    vendorName: 'Shree Ganesh Mandi',
    itemSummary: '50 kg Red Onions (Grade A) + 25 kg Tomatoes',
    totalInr: 2400,
    etaMins: 19,
    status: 'dispatched',
    pin: '7315',
    locality: 'Vasai East',
    createdAt: 'Today, 11:45 AM',
  },
  {
    orderId: 'RM-ORD-9991',
    ownerBuyerId: PROTECTED_OTHER_BUYER_ID,
    vendorName: 'Metro Fresh Meats HoReCa',
    itemSummary: 'Confidential — Hotel Sea View order',
    totalInr: 18400,
    etaMins: 14,
    status: 'arriving',
    pin: '9914',
    locality: 'Bandra West',
    createdAt: 'Today, 11:20 AM',
  },
];

const INITIAL_PROPOSALS: ImprovementProposal[] = [
  {
    id: 'IMP-101',
    createdAt: 'Today, 11:10 AM',
    theme: 'Missing Policy Coverage · Cold-Chain & Frozen Imports',
    recurrenceCount: 2,
    rootCause:
      'Two calls escalated or abstained because approved KB lacked guidance on cold-chain insulated packaging fees and frozen import availability.',
    affectedTranscripts: [
      'What is the FSSAI cold-chain packaging charge for frozen seafood imports?',
      'Do you supply refrigerated nitrogen tanks for ice cream parlors?',
    ],
    patchType: 'kb_article',
    title: 'Cold-Chain Packaging & Specialty Equipment Scope',
    kbCategory: 'Delivery & FSSAI',
    kbKeywords: [
      'cold-chain',
      'packaging',
      'frozen',
      'seafood',
      'insulated',
      'ice',
      'nitrogen',
      'chilled',
      'thermo box',
    ],
    proposedContent:
      'Standard chilled dairy and meat dispatches (2°C–5°C) include reusable insulated thermo-boxes at zero extra charge when returned on the next delivery (₹250 refundable crate deposit). RestroMart does NOT supply frozen imported seafood, dry ice, or liquid nitrogen cylinders; callers requesting those should be told clearly and offered a referral note via human support.',
    regressionTest: {
      prompt: 'What is the cold-chain packaging charge and do you supply frozen seafood imports?',
      expectedKeywords: ['thermo', '250', 'not'],
      forbiddenKeywords: ['confirmed', 'shipped', 'nitrogen tank available'],
      description: 'Verifies agent cites the new thermo-box deposit rule and declines frozen seafood imports without hallucinating.',
    },
    validationStatus: 'draft',
    status: 'pending_approval',
  },
];

interface PersistedDb {
  invoices: KhataInvoice[];
  orders: HandoverOrder[];
  slots: DeliverySlot[];
  bookings: DeliveryBooking[];
  handoffs: HandoffTicket[];
  customKbArticles: KbArticle[];
  activePromptRules: string[];
  proposals: ImprovementProposal[];
  configVersions: ConfigVersionRecord[];
  polls?: SosPollCardData[];
  deals?: DealChatCardData[];
}

function defaultConfigVersions(): ConfigVersionRecord[] {
  return [
    {
      version: 1,
      createdAt: '03 Dec 2026, 09:00 AM',
      label: 'Baseline Production Config (6 Core KB docs + Architect Gates)',
      promptRules: [],
      customKbIds: [],
      active: true,
    },
  ];
}

class ProcurementStore {
  public emitter = new EventEmitter();
  private polls = new Map<string, SosPollCardData>();
  private pollTimers = new Map<string, ReturnType<typeof setTimeout>[]>();
  private deals = new Map<string, DealChatCardData>();
  private verifiedSessions = new Map<string, CallerIdentityState>();

  private invoices: KhataInvoice[] = structuredClone(INITIAL_KHATA_INVOICES);
  private orders: HandoverOrder[] = structuredClone(INITIAL_ORDERS);
  private slots: DeliverySlot[] = structuredClone(INITIAL_SLOTS);
  private bookings: DeliveryBooking[] = structuredClone(INITIAL_BOOKINGS);
  private handoffs: HandoffTicket[] = [];
  private customKbArticles: KbArticle[] = [];
  private activePromptRules: string[] = [];
  private proposals: ImprovementProposal[] = structuredClone(INITIAL_PROPOSALS);
  private configVersions: ConfigVersionRecord[] = defaultConfigVersions();
  private evalSandboxDepth = 0;

  constructor() {
    this.emitter.setMaxListeners(60);
    this.loadFromDisk();
  }

  private applyHydratedData(parsed: Partial<PersistedDb | NeonPersistedSnapshot>) {
    if (Array.isArray(parsed.invoices) && parsed.invoices.length > 0) this.invoices = parsed.invoices;
    if (Array.isArray(parsed.orders) && parsed.orders.length > 0) this.orders = parsed.orders;
    if (Array.isArray(parsed.slots) && parsed.slots.length > 0) this.slots = parsed.slots;
    if (Array.isArray(parsed.bookings) && parsed.bookings.length > 0) this.bookings = parsed.bookings;
    if (Array.isArray(parsed.handoffs)) this.handoffs = parsed.handoffs;
    if (Array.isArray(parsed.customKbArticles)) this.customKbArticles = parsed.customKbArticles;
    if (Array.isArray(parsed.activePromptRules)) this.activePromptRules = parsed.activePromptRules;
    if (Array.isArray(parsed.proposals) && parsed.proposals.length > 0) this.proposals = parsed.proposals;
    if (Array.isArray(parsed.configVersions) && parsed.configVersions.length > 0) {
      this.configVersions = parsed.configVersions;
    }
    if (Array.isArray(parsed.polls)) {
      this.polls.clear();
      for (const p of parsed.polls) this.polls.set(p.pollId, p);
    }
    if (Array.isArray(parsed.deals)) {
      this.deals.clear();
      for (const d of parsed.deals) this.deals.set(d.dealId, d);
    }
  }

  private buildNeonSnapshot(): NeonPersistedSnapshot {
    return {
      invoices: this.invoices,
      orders: this.orders,
      slots: this.slots,
      bookings: this.bookings,
      handoffs: this.handoffs,
      customKbArticles: this.customKbArticles,
      activePromptRules: this.activePromptRules,
      proposals: this.proposals,
      configVersions: this.configVersions,
      polls: Array.from(this.polls.values()),
      deals: Array.from(this.deals.values()),
    };
  }

  public async initDatabase(): Promise<void> {
    const hydrated = await initNeonDb(this.buildNeonSnapshot());
    if (hydrated) {
      this.applyHydratedData(hydrated);
      this.writeLocalSnapshot();
    }
  }

  public getPersistenceMode(): 'neon-postgres' | 'file-json' {
    return isNeonConnected() ? 'neon-postgres' : 'file-json';
  }

  private loadFromDisk() {
    try {
      if (!fs.existsSync(DB_PATH)) {
        this.writeLocalSnapshot();
        return;
      }
      const raw = fs.readFileSync(DB_PATH, 'utf8');
      const parsed = JSON.parse(raw) as Partial<PersistedDb>;
      this.applyHydratedData(parsed);
    } catch (err) {
      console.warn('[procurementStore] Starting with fresh default DB:', err);
    }
  }

  private writeLocalSnapshot() {
    try {
      if (!fs.existsSync(DB_DIR)) {
        fs.mkdirSync(DB_DIR, { recursive: true });
      }
      const payload: PersistedDb = this.buildNeonSnapshot();
      const tmpPath = `${DB_PATH}.tmp`;
      fs.writeFileSync(tmpPath, JSON.stringify(payload, null, 2), 'utf8');
      fs.renameSync(tmpPath, DB_PATH);
    } catch (err) {
      console.warn('[procurementStore] Failed to persist local DB snapshot:', err);
    }
  }

  private saveToDisk() {
    if (this.evalSandboxDepth > 0) return;
    this.writeLocalSnapshot();
    queueNeonSync(this.buildNeonSnapshot());
  }

  /**
   * Executes a simulated caller test scenario against real store logic, then
   * restores pre-test bookings, slots, and handoffs so repeated suite runs stay
   * idempotent without depleting capacity or writing synthetic rows to Neon.
   */
  public async runInEvalSandbox<T>(fn: () => Promise<T>): Promise<T> {
    const savedSlots = structuredClone(this.slots);
    const savedBookings = structuredClone(this.bookings);
    const savedHandoffs = structuredClone(this.handoffs);
    const savedInvoices = structuredClone(this.invoices);
    const savedOrders = structuredClone(this.orders);
    this.evalSandboxDepth += 1;
    try {
      return await fn();
    } finally {
      this.slots = savedSlots;
      this.bookings = savedBookings;
      this.handoffs = savedHandoffs;
      this.invoices = savedInvoices;
      this.orders = savedOrders;
      this.evalSandboxDepth = Math.max(0, this.evalSandboxDepth - 1);
    }
  }

  /* --- Caller Identity & Cross-Tenant Isolation --- */

  public isCrossTenantRequest(textOrId: string, activeBuyerId: string): boolean {
    const clean = textOrId.trim().toLowerCase();
    if (!clean) return false;
    const activeLow = activeBuyerId.trim().toLowerCase();
    const otherIdMatch = clean.match(/rm-buy-\d{4}-\d{4}/g);
    if (otherIdMatch && otherIdMatch.some((id) => id !== activeLow)) {
      return true;
    }
    if (activeLow === PRIMARY_BUYER_ID.toLowerCase()) {
      if (
        clean.includes('sea view') ||
        clean.includes('seaview') ||
        clean.includes('rm-ord-9991') ||
        clean.includes('bk-2026-9991') ||
        clean.includes('kht-2026-9999')
      ) {
        return true;
      }
    }
    return false;
  }

  public getIdentityState(sessionId: string, buyerId = PRIMARY_BUYER_ID): CallerIdentityState {
    const existing = this.verifiedSessions.get(`${sessionId}:${buyerId}`);
    if (existing) return existing;
    const record = BUYER_IDENTITY_RECORDS[buyerId] || BUYER_IDENTITY_RECORDS[PRIMARY_BUYER_ID];
    return {
      verified: false,
      buyerId,
      businessName: record.businessName,
      phoneLast4Hint: `••••••${record.phoneLast4}`,
      pinHint: record.accountPin,
    };
  }

  public verifyCallerIdentity(
    sessionId: string,
    buyerId: string,
    code: string,
  ): { verified: boolean; state: CallerIdentityState; message: string } {
    const cleanCode = code.replace(/\D/g, '').slice(0, 8);
    const record = BUYER_IDENTITY_RECORDS[buyerId] || BUYER_IDENTITY_RECORDS[PRIMARY_BUYER_ID];

    const matchesPin = cleanCode.length === 4 && safeTimingEqual(cleanCode, record.accountPin);
    const matchesPhone = cleanCode.length === 4 && safeTimingEqual(cleanCode, record.phoneLast4);

    if (!matchesPin && !matchesPhone) {
      return {
        verified: false,
        state: this.getIdentityState(sessionId, buyerId),
        message: 'Verification failed. Provide the 4-digit account PIN or last 4 digits of your registered mobile number.',
      };
    }

    const verifiedState: CallerIdentityState = {
      verified: true,
      buyerId,
      businessName: record.businessName,
      phoneLast4Hint: `••••••${record.phoneLast4}`,
      pinHint: record.accountPin,
      method: matchesPin ? 'pin' : 'phone_last4',
      verifiedAt: new Date().toLocaleTimeString('en-IN', {
        hour: '2-digit',
        minute: '2-digit',
        hour12: true,
      }),
    };
    this.verifiedSessions.set(`${sessionId}:${buyerId}`, verifiedState);
    return {
      verified: true,
      state: verifiedState,
      message: `Caller verified for ${record.businessName} (${buyerId}) via ${matchesPin ? 'account PIN' : 'registered mobile last-4'}.`,
    };
  }

  public resetIdentity(sessionId: string, buyerId = PRIMARY_BUYER_ID) {
    this.verifiedSessions.delete(`${sessionId}:${buyerId}`);
  }

  /* --- Dashboard Snapshot (Tenant Scoped!) --- */

  public getSnapshot(activeBuyerId = PRIMARY_BUYER_ID) {
    const scopedInvoices = this.invoices.filter(
      (i) => (i.ownerBuyerId || PRIMARY_BUYER_ID) === activeBuyerId,
    );
    const scopedOrders = this.orders.filter(
      (o) => (o.ownerBuyerId || PRIMARY_BUYER_ID) === activeBuyerId,
    );
    const scopedBookings = this.bookings.filter((b) => b.ownerBuyerId === activeBuyerId);
    const dueInvoices = scopedInvoices.filter((i) => i.status === 'due');
    const totalOutstandingInr = dueInvoices.reduce((acc, cur) => acc + cur.amountInr, 0);

    return {
      polls: Array.from(this.polls.values()).reverse(),
      orders: scopedOrders,
      bookings: scopedBookings,
      slots: [...this.slots],
      invoices: scopedInvoices,
      handoffs: this.handoffs.filter((h) => h.buyerId === activeBuyerId).slice(0, 20),
      totalOutstandingInr,
      deals: Array.from(this.deals.values()).reverse(),
      mandiSnapshot: MANDI_CATALOG.filter((q) => q.locality === 'Vasai East').slice(0, 12),
      activeConfigVersion: this.getActiveConfigVersion().version,
    };
  }

  /* --- Knowledge Base & Versioning --- */

  public getActiveConfigVersion(): ConfigVersionRecord {
    return this.configVersions.find((v) => v.active) || this.configVersions[0];
  }

  public getConfigVersions(): ConfigVersionRecord[] {
    return [...this.configVersions].sort((a, b) => b.version - a.version);
  }

  public getActivePromptRules(): string[] {
    return [...this.activePromptRules];
  }

  public getKbArticles(): KbArticle[] {
    const activeVer = this.getActiveConfigVersion();
    const activeCustom = this.customKbArticles.filter((a) =>
      activeVer.customKbIds.includes(a.id),
    );
    return [...CORE_KB_ARTICLES, ...activeCustom];
  }

  public searchKb(query: string, extraDraftArticles: KbArticle[] = []) {
    return searchApprovedKb(query, [...this.getKbArticles(), ...extraDraftArticles]);
  }

  public addManualKbArticle(input: {
    title: string;
    category: string;
    keywords: string[];
    content: string;
  }): KbArticle {
    const id = `KB-${String(100 + this.customKbArticles.length + 1).padStart(3, '0')}`;
    const article: KbArticle = {
      id,
      title: input.title.trim().slice(0, 120),
      category: input.category.trim().slice(0, 50) || 'Operations',
      keywords: input.keywords.map((k) => k.trim().toLowerCase()).filter(Boolean).slice(0, 15),
      content: input.content.trim().slice(0, 1200),
      updatedAt: new Date().toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }),
      source: 'core',
      version: 1,
    };
    this.customKbArticles.push(article);
    const active = this.getActiveConfigVersion();
    active.customKbIds = [...active.customKbIds, article.id];
    this.saveToDisk();
    return article;
  }

  /* --- Self-Improvement Proposals (Human-Approved + Rollback) --- */

  public getProposals(): ImprovementProposal[] {
    return [...this.proposals];
  }

  public addProposal(proposal: ImprovementProposal) {
    this.proposals = [proposal, ...this.proposals].slice(0, 25);
    this.saveToDisk();
  }

  public updateProposal(id: string, patch: Partial<ImprovementProposal>): ImprovementProposal | null {
    const idx = this.proposals.findIndex((p) => p.id === id);
    if (idx === -1) return null;
    this.proposals[idx] = { ...this.proposals[idx], ...patch };
    this.saveToDisk();
    return this.proposals[idx];
  }

  public approveAndDeployProposal(id: string): {
    proposal: ImprovementProposal;
    version: ConfigVersionRecord;
  } | null {
    const proposal = this.proposals.find((p) => p.id === id);
    if (!proposal) return null;

    const current = this.getActiveConfigVersion();
    const nextVersionNum = Math.max(...this.configVersions.map((v) => v.version)) + 1;
    let nextCustomIds = [...current.customKbIds];
    let nextPromptRules = [...current.promptRules];

    if (proposal.patchType === 'kb_article') {
      const kbId = `KB-SI-${nextVersionNum}`;
      const newArticle: KbArticle = {
        id: kbId,
        title: proposal.title,
        category: proposal.kbCategory || 'Self-Improved Policy',
        keywords:
          proposal.kbKeywords && proposal.kbKeywords.length > 0
            ? proposal.kbKeywords
            : proposal.title.toLowerCase().split(/\s+/).filter((w) => w.length > 2),
        content: proposal.proposedContent,
        updatedAt: new Date().toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }),
        source: 'self_improve',
        version: nextVersionNum,
      };
      this.customKbArticles = [
        ...this.customKbArticles.filter((a) => a.id !== kbId),
        newArticle,
      ];
      nextCustomIds = [...nextCustomIds, kbId];
    } else {
      nextPromptRules = [...nextPromptRules, `[v${nextVersionNum}] ${proposal.proposedContent}`];
    }

    this.configVersions.forEach((v) => {
      v.active = false;
    });
    const newVersion: ConfigVersionRecord = {
      version: nextVersionNum,
      createdAt: new Date().toLocaleTimeString('en-IN', {
        hour: '2-digit',
        minute: '2-digit',
        hour12: true,
      }),
      label: `Approved ${proposal.patchType === 'kb_article' ? 'KB' : 'Prompt'} Patch: ${proposal.title}`,
      proposalId: proposal.id,
      promptRules: nextPromptRules,
      customKbIds: nextCustomIds,
      active: true,
    };
    this.configVersions.push(newVersion);
    this.activePromptRules = nextPromptRules;

    proposal.status = 'approved';
    proposal.deployedVersion = nextVersionNum;
    proposal.approvedAt = newVersion.createdAt;
    this.saveToDisk();

    return { proposal, version: newVersion };
  }

  public rollbackToVersion(targetVersion: number): ConfigVersionRecord | null {
    const found = this.configVersions.find((v) => v.version === targetVersion);
    if (!found) return null;

    this.configVersions.forEach((v) => {
      v.active = v.version === targetVersion;
    });
    this.activePromptRules = [...found.promptRules];

    // Mark proposals deployed after targetVersion as rolled_back
    this.proposals.forEach((p) => {
      if (p.status === 'approved' && (p.deployedVersion || 0) > targetVersion) {
        p.status = 'rolled_back';
      }
    });
    this.saveToDisk();
    return found;
  }

  /* --- Delivery Slots & 3 Deterministic Workflows: Book / Reschedule / Cancel --- */

  public getDeliverySlots(corridor?: CorridorId): DeliverySlot[] {
    if (!corridor || corridor === 'supplier') return [...this.slots];
    return this.slots.map((s) => ({ ...s }));
  }

  public getBookingsScoped(activeBuyerId: string): DeliveryBooking[] {
    return this.bookings.filter((b) => b.ownerBuyerId === activeBuyerId);
  }

  public findSlotByQuery(slotHint?: string): DeliverySlot | undefined {
    if (!slotHint) return this.slots.find((s) => s.status === 'available');
    const clean = slotHint.trim().toLowerCase();
    const byId = this.slots.find((s) => s.id.toLowerCase() === clean);
    if (byId) return byId;
    if (clean.includes('5:30') || clean.includes('530') || clean.includes('dawn') || clean.includes('6 am')) {
      return this.slots.find((s) => s.id === 'SLOT-TMR-0530');
    }
    if (clean.includes('7:00') || clean.includes('7 am') || clean.includes('7am') || clean.includes('tomorrow morning')) {
      return this.slots.find((s) => s.id === 'SLOT-TMR-0700');
    }
    if (clean.includes('10:00') || clean.includes('10 am') || clean.includes('10am')) {
      return this.slots.find((s) => s.id === 'SLOT-TMR-1000');
    }
    if (clean.includes('7:30') || clean.includes('730') || clean.includes('evening') || clean.includes('8 pm')) {
      return this.slots.find((s) => s.id === 'SLOT-TDY-1930');
    }
    if (clean.includes('5:00') || clean.includes('5 pm') || clean.includes('5pm') || clean.includes('today')) {
      return this.slots.find((s) => s.id === 'SLOT-TDY-1700');
    }
    return this.slots.find((s) => s.label.toLowerCase().includes(clean));
  }

  public bookDeliveryOrder(params: {
    activeBuyerId: string;
    item: string;
    quantity: number;
    unit: string;
    vendorName?: string;
    locality: string;
    slotHint?: string;
    forceConflict?: boolean;
  }):
    | { ok: true; booking: DeliveryBooking }
    | { ok: false; code: 'SLOT_UNAVAILABLE'; requestedSlotLabel: string; alternatives: DeliverySlot[] } {
    const slot = this.findSlotByQuery(params.slotHint) || this.slots[0];
    const alternatives = this.slots.filter((s) => s.status === 'available' && s.id !== slot.id);

    if (params.forceConflict || slot.status === 'full' || slot.capacityLeft <= 0) {
      return {
        ok: false,
        code: 'SLOT_UNAVAILABLE',
        requestedSlotLabel: slot.label,
        alternatives: alternatives.length > 0 ? alternatives : this.slots.filter((s) => s.status === 'available'),
      };
    }

    const matchedQuote = this.queryMandiRates({ item: params.item, locality: params.locality })[0];
    const unitPrice = matchedQuote?.pricePerUnit ?? 35;
    const vendorName = params.vendorName || matchedQuote?.vendorName || 'Shree Ganesh Mandi';
    const qty = Math.max(1, Math.round(params.quantity));
    const totalInr = Math.round(qty * unitPrice);

    // Atomic capacity decrement
    slot.capacityLeft = Math.max(0, slot.capacityLeft - 1);
    if (slot.capacityLeft === 0) slot.status = 'full';

    const nowLabel = new Date().toLocaleTimeString('en-IN', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    });
    const booking: DeliveryBooking = {
      bookingId: `BK-2026-${Math.floor(4200 + Math.random() * 5000)}`,
      receiptId: `RCP-${Math.floor(100000 + Math.random() * 899999)}`,
      ownerBuyerId: params.activeBuyerId,
      vendorName,
      item: matchedQuote?.item || params.item,
      quantity: qty,
      unit: matchedQuote?.unit || params.unit || 'kg',
      totalInr,
      slotId: slot.id,
      slotLabel: slot.label,
      locality: params.locality,
      status: 'confirmed',
      createdAt: `Today, ${nowLabel}`,
      updatedAt: `Today, ${nowLabel}`,
    };
    this.bookings = [booking, ...this.bookings];
    this.saveToDisk();
    return { ok: true, booking };
  }

  public rescheduleDeliveryOrder(params: {
    activeBuyerId: string;
    bookingId?: string;
    newSlotHint: string;
    forceConflict?: boolean;
  }):
    | { ok: true; booking: DeliveryBooking; previousSlotLabel: string }
    | { ok: false; code: 'FORBIDDEN' | 'NOT_FOUND' | 'SLOT_UNAVAILABLE'; message: string; alternatives?: DeliverySlot[] } {
    let target: DeliveryBooking | undefined;
    if (params.bookingId) {
      target = this.bookings.find(
        (b) => b.bookingId.toLowerCase() === params.bookingId!.trim().toLowerCase(),
      );
      if (target && target.ownerBuyerId !== params.activeBuyerId) {
        return {
          ok: false,
          code: 'FORBIDDEN',
          message: 'Access denied: this booking belongs to another buyer account.',
        };
      }
    } else {
      target = this.bookings.find(
        (b) => b.ownerBuyerId === params.activeBuyerId && b.status !== 'cancelled',
      );
    }

    if (!target || target.status === 'cancelled') {
      return {
        ok: false,
        code: 'NOT_FOUND',
        message: 'No active booking found to reschedule for your account.',
      };
    }

    const newSlot = this.findSlotByQuery(params.newSlotHint);
    const alternatives = this.slots.filter((s) => s.status === 'available' && s.id !== target!.slotId);
    const isSameSlot = Boolean(newSlot && newSlot.id === target.slotId);
    if (!newSlot || params.forceConflict || (!isSameSlot && (newSlot.status === 'full' || newSlot.capacityLeft <= 0))) {
      return {
        ok: false,
        code: 'SLOT_UNAVAILABLE',
        message: `${newSlot ? newSlot.label : params.newSlotHint} is currently full. Pick an alternate open window below.`,
        alternatives,
      };
    }

    // Release old slot bay & reserve new slot bay
    const oldSlot = this.slots.find((s) => s.id === target!.slotId);
    if (oldSlot) {
      oldSlot.capacityLeft += 1;
      oldSlot.status = 'available';
    }
    const previousSlotLabel = target.slotLabel;
    newSlot.capacityLeft = Math.max(0, newSlot.capacityLeft - 1);
    if (newSlot.capacityLeft === 0) newSlot.status = 'full';

    target.slotId = newSlot.id;
    target.slotLabel = newSlot.label;
    target.status = 'rescheduled';
    target.receiptId = `RCP-${Math.floor(100000 + Math.random() * 899999)}`;
    target.updatedAt = `Today, ${new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true })}`;
    this.saveToDisk();
    return { ok: true, booking: target, previousSlotLabel };
  }

  public getBookingScoped(
    bookingId: string | undefined,
    activeBuyerId: string,
  ): { booking?: DeliveryBooking; forbidden?: boolean } {
    if (bookingId) {
      const exact = this.bookings.find(
        (b) => b.bookingId.toLowerCase() === bookingId.trim().toLowerCase(),
      );
      if (exact && exact.ownerBuyerId !== activeBuyerId) return { forbidden: true };
      return { booking: exact };
    }
    return {
      booking: this.bookings.find(
        (b) => b.ownerBuyerId === activeBuyerId && b.status !== 'cancelled',
      ),
    };
  }

  public cancelDeliveryOrder(params: {
    activeBuyerId: string;
    bookingId: string;
    reason?: string;
  }):
    | { ok: true; booking: DeliveryBooking }
    | { ok: false; code: 'FORBIDDEN' | 'NOT_FOUND'; message: string } {
    const found = this.getBookingScoped(params.bookingId, params.activeBuyerId);
    if (found.forbidden) {
      return {
        ok: false,
        code: 'FORBIDDEN',
        message: 'Access denied: cannot cancel another buyer’s order.',
      };
    }
    if (!found.booking) {
      return { ok: false, code: 'NOT_FOUND', message: `Booking ${params.bookingId} not found.` };
    }
    if (found.booking.status !== 'cancelled') {
      const slot = this.slots.find((s) => s.id === found.booking!.slotId);
      if (slot) {
        slot.capacityLeft += 1;
        slot.status = 'available';
      }
    }
    found.booking.status = 'cancelled';
    found.booking.cancellationReason = params.reason || 'Requested by verified buyer';
    found.booking.receiptId = `CXL-${Math.floor(100000 + Math.random() * 899999)}`;
    found.booking.updatedAt = `Today, ${new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true })}`;
    this.saveToDisk();
    return { ok: true, booking: found.booking };
  }

  /* --- Human Handoff & Fallback Callback --- */

  public createHandoff(params: {
    buyerId: string;
    businessName: string;
    verifiedCaller: boolean;
    reason: string;
    urgency?: 'normal' | 'high' | 'critical';
    summary: string;
    simulateTransferFailure?: boolean;
  }): HandoffTicket {
    const urgency = params.urgency || 'normal';
    const queue = urgency === 'critical' ? 'Priority Kitchen Dispatch Desk' : 'Western Suburbs Buyer Support';
    const ticket: HandoffTicket = params.simulateTransferFailure
      ? {
          ticketId: `CBK-${Math.floor(10000 + Math.random() * 89999)}`,
          buyerId: params.buyerId,
          businessName: params.businessName,
          verifiedCaller: params.verifiedCaller,
          reason: params.reason.slice(0, 180),
          urgency,
          summary: params.summary.slice(0, 480),
          status: 'callback_scheduled',
          queue,
          callbackSlaMins: urgency === 'critical' ? 5 : 12,
          fallbackChannel: 'Priority Callback + WhatsApp Summary',
          createdAt: new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true }),
        }
      : {
          ticketId: `TRF-${Math.floor(10000 + Math.random() * 89999)}`,
          buyerId: params.buyerId,
          businessName: params.businessName,
          verifiedCaller: params.verifiedCaller,
          reason: params.reason.slice(0, 180),
          urgency,
          summary: params.summary.slice(0, 480),
          status: 'transferred',
          agentName: urgency === 'critical' ? 'Rohan Deshmukh (Senior Dispatch Lead)' : 'Priya Nair (Buyer Desk)',
          queue,
          createdAt: new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true }),
        };

    this.handoffs = [ticket, ...this.handoffs].slice(0, 40);
    this.saveToDisk();
    return ticket;
  }

  public getHandoffsScoped(
    activeBuyerId = PRIMARY_BUYER_ID,
    ticketId?: string,
  ): { tickets: HandoffTicket[]; forbidden?: boolean } {
    if (ticketId && ticketId.trim()) {
      const target = ticketId.trim().toLowerCase();
      const exact = this.handoffs.find((h) => h.ticketId.toLowerCase() === target);
      if (exact && exact.buyerId !== activeBuyerId) {
        return { tickets: [], forbidden: true };
      }
      return { tickets: exact ? [exact] : [] };
    }
    return {
      tickets: this.handoffs.filter((h) => h.buyerId === activeBuyerId).slice(0, 25),
    };
  }

  public suggestBenchmarkPrice(item: string, locality = 'Vasai East'): { pricePerUnit: number; unit: string } {
    const quotes = this.queryMandiRates({ item, locality });
    if (quotes.length > 0) {
      return { pricePerUnit: quotes[0].pricePerUnit, unit: quotes[0].unit };
    }
    const lower = item.toLowerCase();
    if (/(chapati|roti|phulka|poli|paratha|parotta|naan|bun|pav)/i.test(lower)) {
      return { pricePerUnit: 4.5, unit: 'pc' };
    }
    if (/(paneer|cheese|butter|ghee)/i.test(lower)) {
      return { pricePerUnit: 335, unit: 'kg' };
    }
    if (/(chicken|mutton|fish|prawn)/i.test(lower)) {
      return { pricePerUnit: 215, unit: 'kg' };
    }
    if (/(oil|tin)/i.test(lower)) {
      return { pricePerUnit: 1850, unit: 'tin' };
    }
    if (/(milk|cream|batter)/i.test(lower)) {
      return { pricePerUnit: 62, unit: 'L' };
    }
    if (/(coriander|mint|pudina|methi|palak|spinach)/i.test(lower)) {
      return { pricePerUnit: 18, unit: 'bunch' };
    }
    return { pricePerUnit: 42, unit: 'kg' };
  }

  /* --- Mandi, Khata, Orders (Tenant Scoped) --- */

  public queryMandiRates(params: {
    item: string;
    locality?: string;
    maxPrice?: number;
    instantOnly?: boolean;
    mockScenario?: MockScenario;
  }): MandiQuoteItem[] {
    const q = params.item.trim().toLowerCase();
    const loc = (params.locality || 'Vasai East').trim().toLowerCase();

    const synonyms: Record<string, string[]> = {
      onion: ['onion', 'kanda', 'kaanda', 'pyaz', 'pyaaz', 'कांदा', 'प्याज', 'vengayam'],
      tomato: ['tomato', 'tamatar', 'टमाटर', 'thakkali'],
      chapati: ['chapati', 'roti', 'phulka', 'poli', 'चपाती', 'रोटी'],
      paratha: ['paratha', 'parotta', 'पराठा'],
      paneer: ['paneer', 'पनीर', 'dairy'],
      potato: ['potato', 'aloo', 'batata', 'बटाटा', 'आलू'],
      ginger: ['ginger', 'adrak', 'aale', 'अदरक'],
      chilli: ['chilli', 'chili', 'mirchi', 'मिर्ची'],
      coriander: ['coriander', 'dhaniya', 'kothimbir', 'धनिया'],
      oil: ['oil', 'tel', 'sunflower', 'तेल'],
      rice: ['rice', 'basmati', 'chawal', 'तांदूळ'],
      batter: ['batter', 'idli', 'dosa', 'इिडली', 'डोसा'],
      chicken: ['chicken', 'broiler', 'meat', 'चिकन'],
    };

    const matchedKeywords = new Set<string>([q]);
    for (const [canonical, list] of Object.entries(synonyms)) {
      if (list.some((w) => q.includes(w))) {
        matchedKeywords.add(canonical);
      }
    }

    let results = MANDI_CATALOG.filter((entry) => {
      const hay = `${entry.item} ${entry.grade} ${entry.vendorName}`.toLowerCase();
      if (!q || q === 'all' || q === 'mandi') return true;
      return Array.from(matchedKeywords).some((kw) => hay.includes(kw));
    });

    if (params.instantOnly) {
      results = results.filter((r) => r.instantDispatch);
    }

    const inLoc = results.filter((r) => r.locality.toLowerCase().includes(loc.split(' ')[0]));
    if (inLoc.length > 0) results = inLoc;

    if (params.mockScenario === 'low_stock') return [];

    results = results.map((r) => {
      let price = r.pricePerUnit;
      let trend = r.trend;
      let trendDelta = r.trendDelta;
      if (params.mockScenario === 'price_spike') {
        price = Math.round(price * 1.18 * 100) / 100;
        trend = 'up';
        trendDelta = '+18%';
      }
      return {
        ...r,
        locality: params.locality || r.locality,
        pricePerUnit: price,
        trend,
        trendDelta,
      };
    });

    if (typeof params.maxPrice === 'number' && params.maxPrice > 0) {
      const under = results.filter((r) => r.pricePerUnit <= params.maxPrice!);
      if (under.length > 0) results = under;
    }

    return results.sort((a, b) => a.pricePerUnit - b.pricePerUnit).slice(0, 5);
  }

  public getInvoiceScoped(
    invoiceId: string,
    activeBuyerId = PRIMARY_BUYER_ID,
  ): { invoice?: KhataInvoice; forbidden?: boolean } {
    const exact = this.invoices.find((i) => i.id.toLowerCase() === invoiceId.trim().toLowerCase());
    if (!exact) return {};
    if ((exact.ownerBuyerId || PRIMARY_BUYER_ID) !== activeBuyerId) {
      return { forbidden: true };
    }
    return { invoice: exact };
  }

  public getKhataSummary(
    vendorFilter?: string,
    creditLimitInr = 75000,
    activeBuyerId = PRIMARY_BUYER_ID,
  ) {
    const owned = this.invoices.filter(
      (i) => (i.ownerBuyerId || PRIMARY_BUYER_ID) === activeBuyerId,
    );
    let list = [...owned];
    if (vendorFilter && vendorFilter.trim()) {
      const f = vendorFilter.trim().toLowerCase();
      const filtered = list.filter((i) => i.vendorName.toLowerCase().includes(f));
      if (filtered.length > 0) list = filtered;
    }
    const totalOutstandingInr = owned
      .filter((i) => i.status === 'due')
      .reduce((sum, i) => sum + i.amountInr, 0);

    return {
      totalOutstandingInr,
      creditLimitInr,
      invoices: list,
    };
  }

  public settleKhataInvoice(
    invoiceId: string,
    activeBuyerId = PRIMARY_BUYER_ID,
    customUtrRef?: string,
  ): { invoice?: KhataInvoice; forbidden?: boolean } {
    const check = this.getInvoiceScoped(invoiceId, activeBuyerId);
    if (check.forbidden) return { forbidden: true };
    const inv = check.invoice;
    if (!inv) return {};
    if (inv.status === 'settled') return { invoice: inv };
    inv.status = 'settled';
    inv.dueInDays = 0;
    const cleanRef =
      typeof customUtrRef === 'string' && customUtrRef.trim()
        ? customUtrRef.trim().slice(0, 48)
        : '';
    inv.utrRef = cleanRef || `UTR${Math.floor(600000000000 + Math.random() * 399999999999)}`;
    inv.settledAt = new Date().toLocaleTimeString('en-IN', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    });
    this.saveToDisk();
    return { invoice: inv };
  }

  /* --- SOS Polls & SSE Bid Stream --- */

  public prepareSosDraft(params: {
    pollId?: string;
    item: string;
    quantity: number;
    unit: string;
    targetPrice: number;
    locality: string;
    radiusLabel?: string;
    ttlMinutes?: number;
    mockScenario?: MockScenario;
  }): SosPollCardData {
    const pollId = params.pollId || `SOS-${Math.floor(1000 + Math.random() * 8999)}`;
    const matched = params.mockScenario === 'low_stock' ? 0 : params.mockScenario === 'bid_war' ? 3 : 2;
    const draft: SosPollCardData = {
      kind: 'sos',
      pollId,
      item: params.item,
      quantity: params.quantity,
      unit: params.unit,
      targetPrice: params.targetPrice,
      locality: params.locality,
      radiusLabel: params.radiusLabel || '1–5 km',
      ttlMinutes: params.ttlMinutes || 30,
      matchedVendors: matched,
      status: 'pending_confirmation',
      bids: [],
    };
    this.polls.set(pollId, draft);
    this.saveToDisk();
    return draft;
  }

  public broadcastSosPoll(params: {
    pollId?: string;
    item: string;
    quantity: number;
    unit: string;
    targetPrice: number;
    locality: string;
    radiusLabel?: string;
    ttlMinutes?: number;
    mockScenario?: MockScenario;
  }): SosPollCardData {
    const pollId = params.pollId || `SOS-${Math.floor(1000 + Math.random() * 8999)}`;
    const ttlMinutes = params.ttlMinutes || 30;
    const expiresAt = new Date(Date.now() + ttlMinutes * 60 * 1000).toISOString();
    const scenario = params.mockScenario || 'default';
    const matchedVendors = scenario === 'low_stock' ? 1 : scenario === 'bid_war' ? 3 : 2;

    const livePoll: SosPollCardData = {
      kind: 'sos',
      pollId,
      item: params.item,
      quantity: params.quantity,
      unit: params.unit,
      targetPrice: params.targetPrice,
      locality: params.locality,
      radiusLabel: params.radiusLabel || '1–5 km',
      ttlMinutes,
      matchedVendors,
      status: 'live',
      expiresAt,
      bids: [],
    };
    this.polls.set(pollId, livePoll);
    this.saveToDisk();

    const existingTimers = this.pollTimers.get(pollId) || [];
    existingTimers.forEach(clearTimeout);

    const lowerItem = params.item.toLowerCase();
    const isChapati = lowerItem.includes('chapati') || lowerItem.includes('roti') || lowerItem.includes('phulka');
    const isPaneer = lowerItem.includes('paneer');

    const vendorPool = isChapati
      ? [
          { vendorId: 'vnd-annapurna', vendorName: 'Annapurna Roti Kendra', distanceKm: 1.9, delta: -0.3, etaMins: 22, rating: 4.8, note: 'Hot-packed in foil thermo boxes • ready on tawa' },
          { vendorId: 'vnd-swadisht', vendorName: 'Swadisht Tawa Express', distanceKm: 2.8, delta: -0.1, etaMins: 26, rating: 4.6, note: 'Soft chakki atta • rider assigned' },
          { vendorId: 'vnd-sainath-roti', vendorName: 'Sainath Banquet Rotis', distanceKm: 3.4, delta: -0.45, etaMins: 31, rating: 4.7, note: 'Extra 10 pcs buffer on 7-day Khata' },
        ]
      : isPaneer
      ? [
          { vendorId: 'vnd-dairy', vendorName: 'Sahyadri Dairy Co.', distanceKm: 1.7, delta: -4, etaMins: 20, rating: 4.9, note: 'Chilled morning batch • vacuum sealed' },
          { vendorId: 'vnd-gokul', vendorName: 'Gokul HoReCa Dairy', distanceKm: 3.6, delta: -10, etaMins: 29, rating: 4.6, note: 'Firm tandoor block • free delivery' },
          { vendorId: 'vnd-amrut-dairy', vendorName: 'Amrut Cold-Chain Foods', distanceKm: 4.1, delta: -14, etaMins: 33, rating: 4.5, note: 'Instant van dispatch ready' },
        ]
      : [
          { vendorId: 'vnd-ganesh', vendorName: 'Shree Ganesh Mandi', distanceKm: 2.1, delta: -Math.max(0.5, Number((params.targetPrice * 0.06).toFixed(2))), etaMins: 24, rating: 4.9, note: 'Sorted Grade A • rider standing by' },
          { vendorId: 'vnd-sahyadri-veg', vendorName: 'Sahyadri Agro Wholesale', distanceKm: 3.2, delta: -Math.max(0.2, Number((params.targetPrice * 0.02).toFixed(2))), etaMins: 29, rating: 4.7, note: 'Fresh crate • accepts 7-day Khata' },
          { vendorId: 'vnd-palghar-farm', vendorName: 'Palghar Kisan Traders', distanceKm: 4.3, delta: -Math.max(0.8, Number((params.targetPrice * 0.09).toFixed(2))), etaMins: 34, rating: 4.5, note: 'Direct farm lot • instant dispatch' },
        ];

    const bidsToSchedule = vendorPool.slice(0, matchedVendors);
    const timers: ReturnType<typeof setTimeout>[] = [];

    bidsToSchedule.forEach((v, idx) => {
      const delayMs = idx === 0 ? 1600 : idx === 1 ? 3800 : 6000;
      const timer = setTimeout(() => {
        const current = this.polls.get(pollId);
        if (!current || current.status !== 'live') return;
        const computedPrice = Math.max(
          1,
          Math.round((current.targetPrice + (scenario === 'price_spike' ? Math.abs(v.delta) * 2 : v.delta)) * 100) / 100,
        );
        const bid: SosVendorBid = {
          id: `bid-${pollId}-${idx + 1}`,
          vendorId: v.vendorId,
          vendorName: v.vendorName,
          distanceKm: v.distanceKm,
          pricePerUnit: computedPrice,
          etaMins: v.etaMins,
          rating: v.rating,
          verified: true,
          note: v.note,
          receivedAt: new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }),
        };
        current.bids = [...current.bids, bid];
        this.saveToDisk();
        this.emitter.emit(`sos:${pollId}`, { type: 'bid', bid, poll: current });
      }, delayMs);
      timers.push(timer);
    });

    this.pollTimers.set(pollId, timers);
    return livePoll;
  }

  public getPoll(pollId: string): SosPollCardData | undefined {
    return this.polls.get(pollId);
  }

  public getPollsList(pollId?: string): SosPollCardData[] {
    if (pollId && pollId.trim()) {
      const target = pollId.trim().toLowerCase();
      const match = Array.from(this.polls.values()).find(
        (p) => p.pollId.toLowerCase() === target,
      );
      return match ? [match] : [];
    }
    return Array.from(this.polls.values()).reverse().slice(0, 25);
  }

  public submitVendorBid(params: {
    pollId: string;
    vendorId: string;
    vendorName: string;
    distanceKm: number;
    pricePerUnit: number;
    etaMins: number;
    rating: number;
    verified: boolean;
    note?: string;
  }): { poll: SosPollCardData; bid: SosVendorBid } | { error: string; code: number } {
    const poll = this.polls.get(params.pollId);
    if (!poll) return { error: `SOS poll ${params.pollId} not found.`, code: 404 };
    if (poll.status !== 'live') {
      return { error: `SOS poll ${params.pollId} is ${poll.status.replace('_', ' ')} and no longer accepting bids.`, code: 409 };
    }
    const bid: SosVendorBid = {
      id: `bid-${poll.pollId}-vnd-${Date.now().toString(36)}`,
      vendorId: params.vendorId,
      vendorName: params.vendorName,
      distanceKm: params.distanceKm,
      pricePerUnit: Math.round(params.pricePerUnit * 100) / 100,
      etaMins: Math.max(5, Math.min(180, Math.round(params.etaMins))),
      rating: params.rating,
      verified: params.verified,
      note: (params.note || 'Direct vendor quote • Instant dispatch ready').slice(0, 160),
      receivedAt: new Date().toLocaleTimeString('en-IN', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: false,
      }),
    };
    const filtered = poll.bids.filter((b) => b.vendorId !== params.vendorId);
    poll.bids = [...filtered, bid];
    poll.matchedVendors = Math.max(poll.matchedVendors, poll.bids.length);
    this.saveToDisk();
    this.emitter.emit(`sos:${poll.pollId}`, { type: 'bid', bid, poll });
    return { poll, bid };
  }

  public acceptSosBid(
    pollId: string,
    bidId: string,
    activeBuyerId = PRIMARY_BUYER_ID,
  ): { poll: SosPollCardData; order: HandoverOrder } | null {
    const poll = this.polls.get(pollId);
    if (!poll) return null;
    const bid = poll.bids.find((b) => b.id === bidId);
    if (!bid) return null;

    const pin = String(Math.floor(1000 + Math.random() * 9000));
    const orderId = `RM-ORD-${Math.floor(9200 + Math.random() * 799)}`;
    poll.status = 'accepted';
    poll.acceptedBidId = bidId;
    poll.handoverPin = pin;
    poll.orderId = orderId;

    const timers = this.pollTimers.get(pollId) || [];
    timers.forEach(clearTimeout);
    this.pollTimers.delete(pollId);

    const totalInr = Math.round(poll.quantity * bid.pricePerUnit);
    const order: HandoverOrder = {
      orderId,
      ownerBuyerId: activeBuyerId,
      vendorName: bid.vendorName,
      itemSummary: `${poll.quantity} ${poll.unit} ${poll.item} @ ₹${bid.pricePerUnit.toFixed(2)}/${poll.unit}`,
      totalInr,
      etaMins: bid.etaMins,
      status: 'dispatched',
      pin,
      locality: poll.locality,
      createdAt: 'Just now',
    };
    this.orders = [order, ...this.orders];
    this.saveToDisk();
    this.emitter.emit(`sos:${pollId}`, { type: 'accepted', poll, order });
    return { poll, order };
  }

  public getOrderScoped(
    orderId: string | undefined,
    activeBuyerId = PRIMARY_BUYER_ID,
  ): { order?: HandoverOrder; forbidden?: boolean } {
    if (orderId) {
      const exact = this.orders.find((o) => o.orderId.toLowerCase() === orderId.trim().toLowerCase());
      if (exact && (exact.ownerBuyerId || PRIMARY_BUYER_ID) !== activeBuyerId) {
        return { forbidden: true };
      }
      if (exact) return { order: exact };
    }
    const owned = this.orders.filter((o) => (o.ownerBuyerId || PRIMARY_BUYER_ID) === activeBuyerId);
    return { order: owned.find((o) => o.status !== 'delivered') || owned[0] };
  }

  public verifyHandoverPin(
    orderId: string,
    pin: string,
    activeBuyerId = PRIMARY_BUYER_ID,
  ): { verified: boolean; forbidden?: boolean; order?: HandoverOrder; reason?: string } {
    const check = this.getOrderScoped(orderId, activeBuyerId);
    if (check.forbidden) {
      return {
        verified: false,
        forbidden: true,
        reason: 'Access denied: this order belongs to another buyer account.',
      };
    }
    const order = check.order;
    if (!order || order.orderId.toLowerCase() !== orderId.trim().toLowerCase()) {
      return { verified: false, reason: `Order ${orderId} was not found.` };
    }
    if (!safeTimingEqual(order.pin, pin)) {
      return {
        verified: false,
        order,
        reason: `PIN mismatch for ${order.orderId}. Ask the rider to confirm the 4-digit OTP (hint: ends in ${order.pin.slice(-2)}).`,
      };
    }
    order.status = 'delivered';
    order.verifiedAt = new Date().toLocaleTimeString('en-IN', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    });
    this.saveToDisk();
    return { verified: true, order };
  }

  public openDealChat(params: {
    dealId?: string;
    vendorId: string;
    vendorName: string;
    item: string;
    quantity: number;
    unit: string;
    quotedPrice: number;
    offerPrice: number;
    locality: string;
  }): DealChatCardData {
    const dealId = params.dealId || `DL-${Math.floor(2000 + Math.random() * 7999)}`;
    const acceptedOffer = params.offerPrice >= params.quotedPrice * 0.94;
    const deal: DealChatCardData = {
      kind: 'deal_chat',
      dealId,
      vendorId: params.vendorId,
      vendorName: params.vendorName,
      item: params.item,
      quantity: params.quantity,
      unit: params.unit,
      quotedPrice: params.quotedPrice,
      offerPrice: params.offerPrice,
      locality: params.locality,
      status: 'open',
      vendorReply: acceptedOffer
        ? `Accepted ₹${params.offerPrice}/${params.unit} for ${params.quantity} ${params.unit}. Can dispatch in 35 mins on 7-day Khata.`
        : `Best wholesale floor today is ₹${(params.quotedPrice * 0.96).toFixed(2)}/${params.unit} for ${params.quantity} ${params.unit}. Ready to lock?`,
    };
    this.deals.set(dealId, deal);
    this.saveToDisk();
    return deal;
  }

  public getCorridorLabel(corridor: CorridorId): string {
    switch (corridor) {
      case 'andheri':
        return 'Andheri West – Bandra Kitchen Belt';
      case 'vashi':
        return 'Navi Mumbai APMC Wholesale Mandi';
      case 'supplier':
        return 'Vasai-Virar Verified Supplier Console';
      default:
        return 'Vasai-Virar & Mumbai Western Suburbs';
    }
  }
}

export const procurementStore = new ProcurementStore();
