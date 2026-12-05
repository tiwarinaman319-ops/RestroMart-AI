import crypto from 'node:crypto';
import type {
  PaymentGatewayMode,
  PaymentMethodKind,
  PaymentOrderRecord,
  PaymentTxStatus,
  RazorpayStatusInfo,
} from '../src/types/procurement.ts';
import { getNeonSql } from './neonDb.ts';

const ORDER_ID_RE = /^order_[A-Za-z0-9]{6,40}$/;
const PAYMENT_ID_RE = /^pay_[A-Za-z0-9]{6,48}$/;
const HEX_SIG_RE = /^[a-f0-9]{64}$/i;
const VALID_METHODS = new Set<PaymentMethodKind>(['upi', 'card', 'netbanking', 'wallet']);

const DEFAULT_APP_URL =
  'https://ais-dev-4b67zqqbrot5yu6jphuhfn-804619914481.asia-northeast1.run.app';

// Ephemeral server-only HMAC signing secret used in Sandbox Demo Mode (never sent to client)
const DEMO_HMAC_SECRET = crypto.randomBytes(32).toString('hex');

interface StoredPaymentTx extends Omit<PaymentOrderRecord, 'keyId' | 'paymentUrl' | 'relativePayPath' | 'demoNonce'> {
  razorpaySignature?: string;
}

function getAppBaseUrl(): string {
  const raw = process.env.APP_URL?.trim();
  if (raw && raw !== 'MY_APP_URL') {
    try {
      const parsed = new URL(raw);
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        return parsed.origin;
      }
    } catch {
      // fall through
    }
  }
  return DEFAULT_APP_URL;
}

function safeTimingEqualHex(expectedHex: string, providedHex: string): boolean {
  if (!HEX_SIG_RE.test(expectedHex) || !HEX_SIG_RE.test(providedHex)) return false;
  const a = Buffer.from(expectedHex.toLowerCase(), 'hex');
  const b = Buffer.from(providedHex.toLowerCase(), 'hex');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function computeRazorpayHmac(orderId: string, paymentId: string, secret: string): string {
  return crypto
    .createHmac('sha256', secret)
    .update(`${orderId}|${paymentId}`)
    .digest('hex');
}

function sanitizeText(input: unknown, fallback: string, maxLen: number): string {
  const raw = typeof input === 'string' ? input.replace(/[\r\n\t]+/g, ' ').trim() : '';
  return (raw || fallback).slice(0, maxLen);
}

function sanitizeMethod(input: unknown): PaymentMethodKind {
  const v = typeof input === 'string' ? input.trim().toLowerCase() : '';
  return VALID_METHODS.has(v as PaymentMethodKind) ? (v as PaymentMethodKind) : 'upi';
}

/**
 * Strips any accidental full PAN/CVV patterns before saving a human-readable payment method label.
 */
function sanitizeMethodLabel(method: PaymentMethodKind, rawDetail?: string): string {
  const cleaned = (rawDetail || '').replace(/[\r\n\t]+/g, ' ').trim();
  if (method === 'card') {
    const digits = cleaned.replace(/\D/g, '');
    const last4 = digits.length >= 4 ? digits.slice(-4) : '1111';
    const brand = /rupay/i.test(cleaned)
      ? 'RuPay'
      : /master/i.test(cleaned)
      ? 'Mastercard'
      : 'Visa';
    return `${brand} •••• ${last4}`;
  }
  if (method === 'upi') {
    const safeUpi = cleaned.slice(0, 64);
    return safeUpi ? `UPI (${safeUpi})` : 'UPI (success@razorpay)';
  }
  if (method === 'netbanking') {
    return `Netbanking · ${(cleaned || 'HDFC Bank').slice(0, 40)}`;
  }
  return `Wallet · ${(cleaned || 'Amazon Pay').slice(0, 40)}`;
}

function rowToStoredTx(row: Record<string, unknown>): StoredPaymentTx {
  return {
    orderId: String(row.order_id),
    receipt: String(row.receipt),
    buyerId: String(row.owner_buyer_id),
    invoiceId: row.invoice_id ? String(row.invoice_id) : undefined,
    vendorName: String(row.vendor_name),
    vendorUpi: String(row.vendor_upi || ''),
    description: String(row.description),
    amountInr: Number(row.amount_inr),
    amountPaise: Number(row.amount_paise),
    currency: 'INR',
    mode: row.mode === 'razorpay_sdk' ? 'razorpay_sdk' : 'demo',
    status: (row.status === 'paid' || row.status === 'failed' ? row.status : 'created') as PaymentTxStatus,
    razorpayPaymentId: row.razorpay_payment_id ? String(row.razorpay_payment_id) : undefined,
    razorpaySignature: row.razorpay_signature ? String(row.razorpay_signature) : undefined,
    signatureVerified: Boolean(row.signature_verified),
    method: row.method ? sanitizeMethod(row.method) : undefined,
    methodLabel: row.method_label ? String(row.method_label) : undefined,
    utrRef: row.utr_ref ? String(row.utr_ref) : undefined,
    failureReason: row.failure_reason ? String(row.failure_reason) : undefined,
    customerName: String(row.customer_name || ''),
    customerEmail: String(row.customer_email || ''),
    customerPhone: String(row.customer_phone || ''),
    createdAt: row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at),
    paidAt:
      row.paid_at instanceof Date
        ? row.paid_at.toISOString()
        : row.paid_at
        ? String(row.paid_at)
        : undefined,
  };
}

class RazorpayPaymentService {
  private memOrders = new Map<string, StoredPaymentTx>();
  private demoNonces = new Map<string, { hash: string; expiresAt: number }>();

  public async init(): Promise<void> {
    const sql = getNeonSql();
    if (!sql) return;
    try {
      await sql`
        CREATE TABLE IF NOT EXISTS payment_transactions (
          order_id TEXT PRIMARY KEY,
          receipt TEXT NOT NULL,
          owner_buyer_id TEXT NOT NULL,
          invoice_id TEXT,
          vendor_name TEXT NOT NULL,
          vendor_upi TEXT NOT NULL DEFAULT '',
          description TEXT NOT NULL,
          amount_inr INTEGER NOT NULL,
          amount_paise INTEGER NOT NULL,
          currency TEXT NOT NULL DEFAULT 'INR',
          mode TEXT NOT NULL DEFAULT 'demo',
          status TEXT NOT NULL DEFAULT 'created',
          razorpay_payment_id TEXT,
          razorpay_signature TEXT,
          signature_verified BOOLEAN NOT NULL DEFAULT FALSE,
          method TEXT,
          method_label TEXT,
          utr_ref TEXT,
          failure_reason TEXT,
          customer_name TEXT NOT NULL DEFAULT '',
          customer_email TEXT NOT NULL DEFAULT '',
          customer_phone TEXT NOT NULL DEFAULT '',
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          paid_at TIMESTAMPTZ
        )
      `;
      await sql`CREATE INDEX IF NOT EXISTS idx_payment_tx_owner ON payment_transactions (owner_buyer_id, created_at DESC)`;
      await sql`CREATE INDEX IF NOT EXISTS idx_payment_tx_invoice ON payment_transactions (invoice_id)`;
    } catch (err) {
      console.error('[payments] Failed to ensure payment_transactions table in Neon:', err);
    }
  }

  private getRazorpayCredentials(): { keyId: string; keySecret: string } | null {
    const keyId = process.env.RAZORPAY_KEY_ID?.trim() || '';
    const keySecret = process.env.RAZORPAY_KEY_SECRET?.trim() || '';
    if (!keyId || !keySecret) return null;
    if (!keyId.startsWith('rzp_')) return null;
    return { keyId, keySecret };
  }

  public getStatus(): RazorpayStatusInfo {
    const creds = this.getRazorpayCredentials();
    const appBaseUrl = getAppBaseUrl();
    if (creds) {
      return {
        liveSdkConfigured: true,
        mode: 'razorpay_sdk',
        isTestKey: creds.keyId.startsWith('rzp_test_'),
        keyIdPrefix: `${creds.keyId.slice(0, 12)}…`,
        appBaseUrl,
      };
    }
    return {
      liveSdkConfigured: false,
      mode: 'demo',
      isTestKey: true,
      appBaseUrl,
    };
  }

  public isValidOrderId(orderId: string): boolean {
    return ORDER_ID_RE.test(orderId);
  }

  private toPublicOrder(tx: StoredPaymentTx, includeNonce = false): PaymentOrderRecord {
    const creds = this.getRazorpayCredentials();
    const baseUrl = getAppBaseUrl();
    const relativePayPath = `/?pay=${encodeURIComponent(tx.orderId)}`;
    const record: PaymentOrderRecord = {
      orderId: tx.orderId,
      receipt: tx.receipt,
      buyerId: tx.buyerId,
      invoiceId: tx.invoiceId,
      vendorName: tx.vendorName,
      vendorUpi: tx.vendorUpi,
      description: tx.description,
      amountInr: tx.amountInr,
      amountPaise: tx.amountPaise,
      currency: 'INR',
      mode: tx.mode,
      status: tx.status,
      keyId: tx.mode === 'razorpay_sdk' && creds ? creds.keyId : undefined,
      paymentUrl: `${baseUrl}/pay/${encodeURIComponent(tx.orderId)}`,
      relativePayPath,
      razorpayPaymentId: tx.razorpayPaymentId,
      signatureVerified: tx.signatureVerified,
      method: tx.method,
      methodLabel: tx.methodLabel,
      utrRef: tx.utrRef,
      failureReason: tx.failureReason,
      customerName: tx.customerName,
      customerEmail: tx.customerEmail,
      customerPhone: tx.customerPhone,
      createdAt: tx.createdAt,
      paidAt: tx.paidAt,
    };
    if (includeNonce && tx.mode === 'demo' && tx.status !== 'paid') {
      record.demoNonce = this.issueDemoNonce(tx.orderId);
    }
    return record;
  }

  private issueDemoNonce(orderId: string): string {
    const now = Date.now();
    for (const [k, v] of this.demoNonces.entries()) {
      if (v.expiresAt <= now) this.demoNonces.delete(k);
    }
    const nonce = crypto.randomBytes(18).toString('base64url');
    const hash = crypto.createHash('sha256').update(nonce).digest('hex');
    this.demoNonces.set(orderId, { hash, expiresAt: now + 30 * 60 * 1000 });
    return nonce;
  }

  private consumeDemoNonce(orderId: string, providedNonce?: string): boolean {
    if (!providedNonce || typeof providedNonce !== 'string') return false;
    const entry = this.demoNonces.get(orderId);
    if (!entry || entry.expiresAt <= Date.now()) {
      this.demoNonces.delete(orderId);
      return false;
    }
    const providedHash = crypto.createHash('sha256').update(providedNonce.trim()).digest('hex');
    const ok = safeTimingEqualHex(entry.hash, providedHash);
    if (ok) this.demoNonces.delete(orderId);
    return ok;
  }

  private async saveTx(tx: StoredPaymentTx): Promise<void> {
    const sql = getNeonSql();
    if (sql) {
      await sql`
        INSERT INTO payment_transactions (
          order_id, receipt, owner_buyer_id, invoice_id, vendor_name, vendor_upi,
          description, amount_inr, amount_paise, currency, mode, status,
          razorpay_payment_id, razorpay_signature, signature_verified,
          method, method_label, utr_ref, failure_reason,
          customer_name, customer_email, customer_phone, paid_at
        ) VALUES (
          ${tx.orderId}, ${tx.receipt}, ${tx.buyerId}, ${tx.invoiceId ?? null},
          ${tx.vendorName}, ${tx.vendorUpi}, ${tx.description},
          ${tx.amountInr}, ${tx.amountPaise}, ${tx.currency}, ${tx.mode}, ${tx.status},
          ${tx.razorpayPaymentId ?? null}, ${tx.razorpaySignature ?? null}, ${tx.signatureVerified},
          ${tx.method ?? null}, ${tx.methodLabel ?? null}, ${tx.utrRef ?? null}, ${tx.failureReason ?? null},
          ${tx.customerName}, ${tx.customerEmail}, ${tx.customerPhone},
          ${tx.paidAt ? new Date(tx.paidAt) : null}
        )
        ON CONFLICT (order_id) DO UPDATE SET
          status = EXCLUDED.status,
          razorpay_payment_id = EXCLUDED.razorpay_payment_id,
          razorpay_signature = EXCLUDED.razorpay_signature,
          signature_verified = EXCLUDED.signature_verified,
          method = EXCLUDED.method,
          method_label = EXCLUDED.method_label,
          utr_ref = EXCLUDED.utr_ref,
          failure_reason = EXCLUDED.failure_reason,
          paid_at = EXCLUDED.paid_at
      `;
    }
    this.memOrders.set(tx.orderId, { ...tx });
  }

  private async findTx(orderId: string): Promise<StoredPaymentTx | null> {
    if (!ORDER_ID_RE.test(orderId)) return null;
    const sql = getNeonSql();
    if (sql) {
      const rows = await sql`
        SELECT * FROM payment_transactions WHERE order_id = ${orderId} LIMIT 1
      `;
      if (rows.length > 0) {
        return rowToStoredTx(rows[0] as Record<string, unknown>);
      }
    }
    return this.memOrders.get(orderId) || null;
  }

  public async createOrder(params: {
    buyerId: string;
    invoiceId?: string;
    vendorName: string;
    vendorUpi?: string;
    description: string;
    amountInr: number;
    customerName?: string;
    customerEmail?: string;
    customerPhone?: string;
    forceDemo?: boolean;
  }): Promise<{ ok: true; order: PaymentOrderRecord } | { ok: false; status: number; error: string }> {
    const amountInr = Math.round(Number(params.amountInr));
    if (!Number.isFinite(amountInr) || amountInr < 1 || amountInr > 500000) {
      return { ok: false, status: 400, error: 'Payment amount must be between ₹1 and ₹5,00,000.' };
    }
    const amountPaise = amountInr * 100;
    const receipt = `rcpt_${(params.invoiceId || 'demo').replace(/[^A-Za-z0-9-]/g, '').slice(0, 18)}_${Date.now().toString(36)}`.slice(0, 40);
    const vendorName = sanitizeText(params.vendorName, 'RestroMart Wholesale Partner', 90);
    const vendorUpi = sanitizeText(params.vendorUpi, 'restromart.demo@okhdfcbank', 80);
    const description = sanitizeText(params.description, `Wholesale order — ${vendorName}`, 180);
    const customerName = sanitizeText(params.customerName, 'Hotel Royal Palace', 80);
    const customerEmail = sanitizeText(params.customerEmail, 'accounts@hotelroyalpalace.in', 100);
    const customerPhone = sanitizeText(params.customerPhone, '+919820458842', 20);

    const creds = params.forceDemo ? null : this.getRazorpayCredentials();
    let orderId = '';
    let mode: PaymentGatewayMode = 'demo';

    if (creds) {
      // Real Razorpay Orders REST API over hardcoded allowlisted host
      const authHeader = `Basic ${Buffer.from(`${creds.keyId}:${creds.keySecret}`).toString('base64')}`;
      try {
        const rzpRes = await fetch('https://api.razorpay.com/v1/orders', {
          method: 'POST',
          headers: {
            Authorization: authHeader,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            amount: amountPaise,
            currency: 'INR',
            receipt,
            notes: {
              buyerId: params.buyerId,
              invoiceId: params.invoiceId || 'demo',
              vendorName,
            },
          }),
        });
        if (rzpRes.ok) {
          const rzpData = (await rzpRes.json()) as { id?: string };
          if (rzpData.id && ORDER_ID_RE.test(rzpData.id)) {
            orderId = rzpData.id;
            mode = 'razorpay_sdk';
          }
        }
      } catch (err) {
        console.error('[payments] Razorpay order API error, falling back to demo order:', err);
      }
    }

    if (!orderId) {
      orderId = `order_demo${crypto.randomBytes(6).toString('hex')}`;
      mode = 'demo';
    }

    const tx: StoredPaymentTx = {
      orderId,
      receipt,
      buyerId: params.buyerId,
      invoiceId: params.invoiceId,
      vendorName,
      vendorUpi,
      description,
      amountInr,
      amountPaise,
      currency: 'INR',
      mode,
      status: 'created',
      signatureVerified: false,
      customerName,
      customerEmail,
      customerPhone,
      createdAt: new Date().toISOString(),
    };

    await this.saveTx(tx);
    return { ok: true, order: this.toPublicOrder(tx, true) };
  }

  public async getOrderForCheckout(
    orderId: string,
    includeNonce = true,
  ): Promise<PaymentOrderRecord | null> {
    const tx = await this.findTx(orderId);
    if (!tx) return null;
    return this.toPublicOrder(tx, includeNonce);
  }

  public async verifyLiveSignature(params: {
    orderId: string;
    paymentId: string;
    signature: string;
    method?: string;
    methodDetail?: string;
  }): Promise<
    | { ok: true; order: PaymentOrderRecord; alreadyPaid: boolean }
    | { ok: false; status: number; error: string }
  > {
    if (!ORDER_ID_RE.test(params.orderId) || !PAYMENT_ID_RE.test(params.paymentId)) {
      return { ok: false, status: 400, error: 'Invalid Razorpay order or payment ID format.' };
    }
    const tx = await this.findTx(params.orderId);
    if (!tx) {
      return { ok: false, status: 404, error: 'Payment order not found.' };
    }
    const creds = this.getRazorpayCredentials();
    if (!creds || tx.mode !== 'razorpay_sdk') {
      return { ok: false, status: 400, error: 'This order requires sandbox demo verification.' };
    }

    const expected = computeRazorpayHmac(params.orderId, params.paymentId, creds.keySecret);
    if (!safeTimingEqualHex(expected, params.signature.trim())) {
      return { ok: false, status: 401, error: 'Razorpay signature verification failed.' };
    }
    if (tx.status === 'paid') {
      return { ok: true, order: this.toPublicOrder(tx, false), alreadyPaid: true };
    }

    const method = sanitizeMethod(params.method);
    const utrRef = `RZP${params.paymentId.replace(/^pay_/, '').slice(0, 12).toUpperCase()}`;
    tx.status = 'paid';
    tx.razorpayPaymentId = params.paymentId;
    tx.razorpaySignature = expected;
    tx.signatureVerified = true;
    tx.method = method;
    tx.methodLabel = sanitizeMethodLabel(method, params.methodDetail);
    tx.utrRef = utrRef;
    tx.failureReason = undefined;
    tx.paidAt = new Date().toISOString();

    await this.saveTx(tx);
    return { ok: true, order: this.toPublicOrder(tx, false), alreadyPaid: false };
  }

  public async completeDemoPayment(params: {
    orderId: string;
    demoNonce: string;
    method: string;
    methodDetail?: string;
    outcome: 'success' | 'failed';
    failureReason?: string;
  }): Promise<
    | { ok: true; order: PaymentOrderRecord; alreadyPaid: boolean }
    | { ok: false; status: number; error: string }
  > {
    if (!ORDER_ID_RE.test(params.orderId)) {
      return { ok: false, status: 400, error: 'Invalid payment order ID.' };
    }
    const tx = await this.findTx(params.orderId);
    if (!tx) {
      return { ok: false, status: 404, error: 'Payment order not found.' };
    }
    if (tx.mode !== 'demo') {
      return { ok: false, status: 400, error: 'Live Razorpay orders cannot be completed via demo endpoint.' };
    }
    if (!this.consumeDemoNonce(tx.orderId, params.demoNonce)) {
      return {
        ok: false,
        status: 401,
        error: 'Checkout session expired or already used. Reload the payment link to retry.',
      };
    }
    if (tx.status === 'paid') {
      return { ok: true, order: this.toPublicOrder(tx, false), alreadyPaid: true };
    }

    const method = sanitizeMethod(params.method);
    const methodLabel = sanitizeMethodLabel(method, params.methodDetail);

    if (params.outcome === 'failed') {
      tx.status = 'failed';
      tx.method = method;
      tx.methodLabel = methodLabel;
      tx.signatureVerified = false;
      tx.failureReason = sanitizeText(
        params.failureReason,
        'Payment declined by bank (simulated Razorpay test failure). No funds were charged.',
        180,
      );
      await this.saveTx(tx);
      // Issue a fresh nonce so user can immediately click Retry inside the modal
      return { ok: true, order: this.toPublicOrder(tx, true), alreadyPaid: false };
    }

    const paymentId = `pay_demo${crypto.randomBytes(6).toString('hex')}`;
    const generatedSig = computeRazorpayHmac(tx.orderId, paymentId, DEMO_HMAC_SECRET);
    const verified = safeTimingEqualHex(
      computeRazorpayHmac(tx.orderId, paymentId, DEMO_HMAC_SECRET),
      generatedSig,
    );
    if (!verified) {
      return { ok: false, status: 500, error: 'Demo signature check failed.' };
    }

    const utrRef = `UTR${Math.floor(600000000000 + Math.random() * 399999999999)}`;
    tx.status = 'paid';
    tx.razorpayPaymentId = paymentId;
    tx.razorpaySignature = generatedSig;
    tx.signatureVerified = true;
    tx.method = method;
    tx.methodLabel = methodLabel;
    tx.utrRef = utrRef;
    tx.failureReason = undefined;
    tx.paidAt = new Date().toISOString();

    await this.saveTx(tx);
    return { ok: true, order: this.toPublicOrder(tx, false), alreadyPaid: false };
  }

  public async listTransactions(buyerId: string, limit = 20): Promise<PaymentOrderRecord[]> {
    const safeLimit = Math.max(1, Math.min(50, Math.round(limit)));
    const sql = getNeonSql();
    if (sql) {
      const rows = await sql`
        SELECT * FROM payment_transactions
        WHERE owner_buyer_id = ${buyerId}
        ORDER BY created_at DESC
        LIMIT ${safeLimit}
      `;
      return rows.map((r) => this.toPublicOrder(rowToStoredTx(r as Record<string, unknown>), false));
    }
    return Array.from(this.memOrders.values())
      .filter((t) => t.buyerId === buyerId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, safeLimit)
      .map((t) => this.toPublicOrder(t, false));
  }
}

export const razorpayPayments = new RazorpayPaymentService();
