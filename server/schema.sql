-- RestroMart AI — Normalized PostgreSQL Schema for Neon DB
-- Automatically applied on startup via server/neonDb.ts when DATABASE_URL is configured.
-- Can also be run manually in the Neon SQL Editor.

CREATE TABLE IF NOT EXISTS khata_invoices (
  id TEXT PRIMARY KEY,
  owner_buyer_id TEXT NOT NULL,
  vendor_id TEXT NOT NULL,
  vendor_name TEXT NOT NULL,
  amount_inr DOUBLE PRECISION NOT NULL,
  credit_days INTEGER NOT NULL,
  due_in_days INTEGER NOT NULL,
  due_date TEXT NOT NULL,
  status TEXT NOT NULL,
  upi_id TEXT NOT NULL,
  items_summary TEXT NOT NULL,
  utr_ref TEXT,
  settled_at TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_khata_invoices_owner ON khata_invoices (owner_buyer_id);

CREATE TABLE IF NOT EXISTS handover_orders (
  order_id TEXT PRIMARY KEY,
  owner_buyer_id TEXT NOT NULL,
  vendor_name TEXT NOT NULL,
  item_summary TEXT NOT NULL,
  total_inr DOUBLE PRECISION NOT NULL,
  eta_mins INTEGER NOT NULL,
  status TEXT NOT NULL,
  pin TEXT NOT NULL,
  locality TEXT NOT NULL,
  created_at TEXT NOT NULL,
  verified_at TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_handover_orders_owner ON handover_orders (owner_buyer_id);

CREATE TABLE IF NOT EXISTS delivery_slots (
  id TEXT PRIMARY KEY,
  date_label TEXT NOT NULL,
  window_label TEXT NOT NULL,
  label TEXT NOT NULL,
  corridor TEXT NOT NULL,
  capacity_left INTEGER NOT NULL,
  status TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS delivery_bookings (
  booking_id TEXT PRIMARY KEY,
  receipt_id TEXT NOT NULL,
  owner_buyer_id TEXT NOT NULL,
  vendor_name TEXT NOT NULL,
  item TEXT NOT NULL,
  quantity DOUBLE PRECISION NOT NULL,
  unit TEXT NOT NULL,
  total_inr DOUBLE PRECISION NOT NULL,
  slot_id TEXT NOT NULL,
  slot_label TEXT NOT NULL,
  locality TEXT NOT NULL,
  status TEXT NOT NULL,
  cancellation_reason TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_delivery_bookings_owner ON delivery_bookings (owner_buyer_id);

CREATE TABLE IF NOT EXISTS handoff_tickets (
  ticket_id TEXT PRIMARY KEY,
  buyer_id TEXT NOT NULL,
  business_name TEXT NOT NULL,
  verified_caller BOOLEAN NOT NULL DEFAULT FALSE,
  reason TEXT NOT NULL,
  urgency TEXT NOT NULL,
  summary TEXT NOT NULL,
  status TEXT NOT NULL,
  agent_name TEXT,
  queue TEXT NOT NULL,
  callback_sla_mins INTEGER,
  fallback_channel TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_handoff_tickets_buyer ON handoff_tickets (buyer_id);

CREATE TABLE IF NOT EXISTS kb_articles (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  category TEXT NOT NULL,
  keywords JSONB NOT NULL DEFAULT '[]'::jsonb,
  content TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  source TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS improvement_proposals (
  id TEXT PRIMARY KEY,
  created_at TEXT NOT NULL,
  theme TEXT NOT NULL,
  recurrence_count INTEGER NOT NULL DEFAULT 1,
  root_cause TEXT NOT NULL,
  affected_transcripts JSONB NOT NULL DEFAULT '[]'::jsonb,
  patch_type TEXT NOT NULL,
  title TEXT NOT NULL,
  kb_category TEXT,
  kb_keywords JSONB,
  proposed_content TEXT NOT NULL,
  regression_test JSONB NOT NULL,
  validation_status TEXT NOT NULL,
  validation_summary TEXT,
  status TEXT NOT NULL,
  deployed_version INTEGER,
  approved_at TEXT
);

CREATE TABLE IF NOT EXISTS config_versions (
  version INTEGER PRIMARY KEY,
  created_at TEXT NOT NULL,
  label TEXT NOT NULL,
  proposal_id TEXT,
  prompt_rules JSONB NOT NULL DEFAULT '[]'::jsonb,
  custom_kb_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  active BOOLEAN NOT NULL DEFAULT FALSE
);

CREATE TABLE IF NOT EXISTS sos_polls (
  poll_id TEXT PRIMARY KEY,
  item TEXT NOT NULL,
  quantity DOUBLE PRECISION NOT NULL,
  unit TEXT NOT NULL,
  target_price DOUBLE PRECISION NOT NULL,
  locality TEXT NOT NULL,
  radius_label TEXT NOT NULL,
  ttl_minutes INTEGER NOT NULL,
  matched_vendors INTEGER NOT NULL,
  status TEXT NOT NULL,
  expires_at TEXT,
  bids JSONB NOT NULL DEFAULT '[]'::jsonb,
  accepted_bid_id TEXT,
  handover_pin TEXT,
  order_id TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS deal_chats (
  deal_id TEXT PRIMARY KEY,
  vendor_id TEXT NOT NULL,
  vendor_name TEXT NOT NULL,
  item TEXT NOT NULL,
  quantity DOUBLE PRECISION NOT NULL,
  unit TEXT NOT NULL,
  quoted_price DOUBLE PRECISION NOT NULL,
  offer_price DOUBLE PRECISION NOT NULL,
  locality TEXT NOT NULL,
  status TEXT NOT NULL,
  vendor_reply TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS auth_users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT,
  password_salt TEXT,
  google_sub TEXT UNIQUE,
  full_name TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'BUYER',
  business_name TEXT NOT NULL,
  account_code TEXT NOT NULL,
  locality TEXT NOT NULL DEFAULT 'Vasai East',
  corridor TEXT NOT NULL DEFAULT 'main',
  phone TEXT,
  avatar_url TEXT,
  provider TEXT NOT NULL DEFAULT 'password',
  email_verified BOOLEAN NOT NULL DEFAULT FALSE,
  vendor_id TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_auth_users_email ON auth_users (email);

CREATE TABLE IF NOT EXISTS auth_sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES auth_users(id) ON DELETE CASCADE,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_auth_sessions_user ON auth_sessions (user_id);

CREATE TABLE IF NOT EXISTS password_reset_tokens (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES auth_users(id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  code_hash TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  used BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_password_reset_email ON password_reset_tokens (email);

CREATE TABLE IF NOT EXISTS vendors (
  id TEXT PRIMARY KEY,
  owner_user_id TEXT REFERENCES auth_users(id) ON DELETE SET NULL,
  vendor_name TEXT NOT NULL,
  tagline TEXT NOT NULL,
  category TEXT NOT NULL,
  corridor TEXT NOT NULL DEFAULT 'main',
  locality TEXT NOT NULL,
  distance_km DOUBLE PRECISION NOT NULL DEFAULT 2.5,
  delivery_eta_mins INTEGER NOT NULL DEFAULT 30,
  min_order_inr INTEGER NOT NULL DEFAULT 1000,
  rating DOUBLE PRECISION NOT NULL DEFAULT 4.7,
  review_count INTEGER NOT NULL DEFAULT 1,
  verified BOOLEAN NOT NULL DEFAULT TRUE,
  instant_dispatch BOOLEAN NOT NULL DEFAULT FALSE,
  accepts_khata BOOLEAN NOT NULL DEFAULT TRUE,
  khata_days INTEGER NOT NULL DEFAULT 7,
  is_online BOOLEAN NOT NULL DEFAULT TRUE,
  fssai_no TEXT NOT NULL DEFAULT '',
  gstin TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  upi_id TEXT NOT NULL DEFAULT '',
  open_hours TEXT NOT NULL DEFAULT '05:00 AM – 10:30 PM',
  response_sla_mins INTEGER NOT NULL DEFAULT 8,
  catalog JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_vendors_owner ON vendors (owner_user_id);
CREATE INDEX IF NOT EXISTS idx_vendors_category ON vendors (category);

CREATE TABLE IF NOT EXISTS user_favorite_vendors (
  user_id TEXT NOT NULL REFERENCES auth_users(id) ON DELETE CASCADE,
  vendor_id TEXT NOT NULL REFERENCES vendors(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, vendor_id)
);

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
);
CREATE INDEX IF NOT EXISTS idx_payment_tx_owner ON payment_transactions (owner_buyer_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_payment_tx_invoice ON payment_transactions (invoice_id);
