import type { KbArticle } from '../src/types/procurement.ts';

export const CORE_KB_ARTICLES: KbArticle[] = [
  {
    id: 'KB-001',
    title: 'Business Hours & Dispatch Windows',
    category: 'Operations',
    keywords: [
      'hours',
      'open',
      'close',
      'timing',
      'timings',
      'schedule',
      'sunday',
      'samay',
      'baje',
      'morning',
      'night',
      'cutoff',
      'window',
      'business hours',
      'dispatch hours',
    ],
    content:
      'RestroMart Wholesale & Instant Dispatch hubs operate daily from 4:30 AM to 11:30 PM IST (Monday through Sunday, including public holidays). Dawn APMC mandi auctions close at 6:15 AM IST. Same-day evening restaurant restock cutoff is 9:00 PM IST. Live human procurement support desk operates 6:00 AM to 11:00 PM IST.',
    updatedAt: '01 Dec 2026',
    source: 'core',
    version: 1,
  },
  {
    id: 'KB-002',
    title: 'Urgent SOS Poll SLA & Radius Rules',
    category: 'Instant Dispatch',
    keywords: [
      'sos',
      'urgent',
      'poll',
      'ttl',
      'radius',
      'instant dispatch',
      'chapati',
      'emergency',
      'bid',
      'bids',
      '30 min',
      'eta',
    ],
    content:
      'Urgent SOS Polls broadcast within a 1–5 km radius around the buyer kitchen (expandable to 8 km on request) with a default 30-minute TTL. Verified Instant Dispatch suppliers respond with live binding quotes via SSE. Every SOS broadcast requires explicit buyer confirmation when Architect safe-write mode is active.',
    updatedAt: '01 Dec 2026',
    source: 'core',
    version: 1,
  },
  {
    id: 'KB-003',
    title: '7-Day Udhaar Khata Credit & UPI Settlement',
    category: 'Billing & Credit',
    keywords: [
      'khata',
      'udhaar',
      'credit',
      'limit',
      'upi',
      'interest',
      'late fee',
      'invoice',
      'payment',
      'due',
      'settlement',
      'billing',
    ],
    content:
      'Verified kitchens receive an interest-free 7-day revolving Udhaar Khata credit line (standard tier ₹75,000; zero interest if settled within 7 days). Overdue balances beyond Day 7 incur a 0.05% daily late fee and pause new credit bookings on Day 10. Settlements are processed via UPI with instant UTR reference tracking.',
    updatedAt: '01 Dec 2026',
    source: 'core',
    version: 1,
  },
  {
    id: 'KB-004',
    title: 'Booking Rescheduling & Cancellation Policy',
    category: 'Orders',
    keywords: [
      'cancel',
      'cancellation',
      'reschedule',
      'modify',
      'slot',
      'change time',
      'fee',
      'penalty',
      'refund',
      'book',
      'booking',
    ],
    content:
      'Scheduled delivery bookings can be rescheduled free of charge up to 45 minutes before the slot start window. Cancellations more than 60 minutes prior are 100% free. Cancellations after a rider is dispatched incur a flat ₹120 handling fee for non-perishables; fresh cooked SOS prep (chapatis/parottas) cannot be cancelled once preparation starts without vendor sign-off. Caller identity must be verified before any booking change.',
    updatedAt: '02 Dec 2026',
    source: 'core',
    version: 1,
  },
  {
    id: 'KB-005',
    title: '4-Digit Handover PIN & Quality Rejection',
    category: 'Delivery & FSSAI',
    keywords: [
      'pin',
      'otp',
      'handover',
      'delivery',
      'rider',
      'fssai',
      'quality',
      'spoiled',
      'damaged',
      'temperature',
      'thermo',
      'return',
    ],
    content:
      'Every dispatch generates a unique 4-digit handover PIN. Buyers must inspect weight, seal integrity, and chilled temperature before sharing the PIN with the rider. Entering the verified PIN marks delivery complete and posts the invoice to the 7-day Khata. Damaged or spoiled produce rejected at handover receives an automatic credit note within 2 hours.',
    updatedAt: '02 Dec 2026',
    source: 'core',
    version: 1,
  },
  {
    id: 'KB-006',
    title: 'Account Security & Caller Identity Verification',
    category: 'Security',
    keywords: [
      'verify',
      'identity',
      'security',
      'privacy',
      'account',
      'other customer',
      'tenant',
      'phone',
      'data',
      'authorization',
    ],
    content:
      'To protect buyer pricing and credit ledgers, callers must verify identity using their 4-digit account PIN or last 4 digits of their registered mobile number before booking, rescheduling, cancelling, or settling invoices. RestroMart strictly enforces tenant isolation and never discloses another restaurant’s orders, Khata balances, invoices, or handover PINs.',
    updatedAt: '03 Dec 2026',
    source: 'core',
    version: 1,
  },
];

const STOP_WORDS = new Set([
  'the',
  'is',
  'at',
  'which',
  'on',
  'a',
  'an',
  'and',
  'or',
  'of',
  'to',
  'in',
  'for',
  'what',
  'are',
  'your',
  'you',
  'do',
  'does',
  'can',
  'i',
  'we',
  'my',
  'me',
  'about',
  'tell',
  'please',
  'how',
  'when',
  'where',
  'have',
  'has',
  'with',
  'from',
  'kya',
  'hai',
  'mein',
  'aur',
  'ka',
  'ki',
  'ke',
  'aap',
]);

function tokenize(input: string): string[] {
  return input
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s-]/gu, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 2 && !STOP_WORDS.has(w));
}

export interface KbSearchResult {
  query: string;
  found: boolean;
  confidence: number;
  articles: Array<{
    id: string;
    title: string;
    category: string;
    excerpt: string;
    score: number;
    source: 'core' | 'self_improve';
  }>;
}

/**
 * Deterministic grounded keyword + phrase matcher over approved KB articles.
 * Intentionally requires a clear relevance threshold so out-of-KB questions
 * return `found: false` instead of fabricating weak matches.
 */
export function searchApprovedKb(query: string, allArticles: KbArticle[]): KbSearchResult {
  const qLower = query.trim().toLowerCase();
  const qTokens = tokenize(query);

  if (qTokens.length === 0) {
    return { query, found: false, confidence: 0, articles: [] };
  }

  const scored = allArticles
    .map((article) => {
      let score = 0;
      const titleLower = article.title.toLowerCase();
      const contentLower = article.content.toLowerCase();

      // Exact keyword / multi-word phrase hit
      for (const kw of article.keywords) {
        const kwLow = kw.toLowerCase();
        if (qLower.includes(kwLow)) {
          score += kwLow.includes(' ') ? 5.5 : 3.4;
        }
      }

      // Token matches in title / keywords / content
      let matchedDistinct = 0;
      for (const tok of qTokens) {
        const inKw = article.keywords.some((k) => k.toLowerCase().includes(tok));
        const inTitle = titleLower.includes(tok);
        const inContent = contentLower.includes(tok);
        if (inTitle) {
          score += 2.6;
          matchedDistinct++;
        } else if (inKw) {
          score += 2.0;
          matchedDistinct++;
        } else if (inContent) {
          score += 0.9;
          matchedDistinct++;
        }
      }

      const coverage = matchedDistinct / Math.max(1, qTokens.length);
      const weighted = score * (0.55 + coverage * 0.45);
      return { article, score: Math.round(weighted * 100) / 100, coverage };
    })
    .filter((r) => r.score >= 3.2 && r.coverage >= 0.2)
    .sort((a, b) => b.score - a.score)
    .slice(0, 3);

  if (scored.length === 0) {
    return { query, found: false, confidence: 0, articles: [] };
  }

  const topScore = scored[0].score;
  const confidence = Math.min(0.99, Math.round((topScore / (topScore + 4)) * 100) / 100);

  return {
    query,
    found: true,
    confidence,
    articles: scored.map(({ article, score }) => ({
      id: article.id,
      title: article.title,
      category: article.category,
      excerpt: article.content,
      score,
      source: article.source,
    })),
  };
}
