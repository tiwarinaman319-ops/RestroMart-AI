import { useCallback, useEffect, useState } from 'react';
import { VENDOR_CATEGORIES } from '../types/procurement';
import type {
  AuthUser,
  SosPollCardData,
  VendorCategory,
  VendorProfile,
} from '../types/procurement';

interface VendorsTabProps {
  authUser: AuthUser | null;
  authToken: string | null;
  livePolls: SosPollCardData[];
  onOpenAuth: (mode: 'signin' | 'signup', role?: 'BUYER' | 'SUPPLIER') => void;
  onReturnToAssistant: (prefillPrompt?: string) => void;
  onRefreshHub: () => Promise<void>;
  onNotify: (msg: string) => void;
}

export function VendorsTab({
  authUser,
  authToken,
  livePolls,
  onOpenAuth,
  onReturnToAssistant,
  onRefreshHub,
  onNotify,
}: VendorsTabProps) {
  const [vendors, setVendors] = useState<VendorProfile[]>([]);
  const [myVendor, setMyVendor] = useState<VendorProfile | null>(null);
  const [loading, setLoading] = useState(true);

  // Filters & sorting
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState<string>('all');
  const [corridor, setCorridor] = useState<string>('all');
  const [instantOnly, setInstantOnly] = useState(false);
  const [khataOnly, setKhataOnly] = useState(false);
  const [onlineOnly, setOnlineOnly] = useState(false);
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [sort, setSort] = useState<'rating' | 'distance' | 'eta' | 'min_order'>('rating');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  // Vendor Portal: Add SKU form
  const [showSkuForm, setShowSkuForm] = useState(false);
  const [skuItem, setSkuItem] = useState('');
  const [skuGrade, setSkuGrade] = useState('Grade A Wholesale');
  const [skuPrice, setSkuPrice] = useState('');
  const [skuUnit, setSkuUnit] = useState('kg');
  const [skuMoq, setSkuMoq] = useState('10');

  // Vendor Portal: Register storefront form (for signed-in Buyer upgrading to Vendor)
  const [showRegisterStore, setShowRegisterStore] = useState(false);
  const [storeName, setStoreName] = useState('');
  const [storeCategory, setStoreCategory] = useState<VendorCategory>('Fresh Produce');
  const [storeTagline, setStoreTagline] = useState('');
  const [storeMinOrder, setStoreMinOrder] = useState('800');
  const [storeEta, setStoreEta] = useState('28');

  // Vendor Portal: Live SOS Bidding state
  const [bidPrices, setBidPrices] = useState<Record<string, string>>({});
  const [bidEtas, setBidEtas] = useState<Record<string, string>>({});
  const [bidNotes, setBidNotes] = useState<Record<string, string>>({});

  const loadVendors = useCallback(async () => {
    try {
      const qs = new URLSearchParams({ sort });
      if (search.trim()) qs.set('search', search.trim());
      if (category !== 'all') qs.set('category', category);
      if (corridor !== 'all') qs.set('corridor', corridor);
      if (instantOnly) qs.set('instantOnly', 'true');
      if (khataOnly) qs.set('khataOnly', 'true');
      if (onlineOnly) qs.set('onlineOnly', 'true');
      if (favoritesOnly) qs.set('favoritesOnly', 'true');

      const headers: Record<string, string> = {};
      if (authToken) headers.Authorization = `Bearer ${authToken}`;
      const res = await fetch(`/api/vendors?${qs.toString()}`, { headers });
      if (res.ok) {
        const data = (await res.json()) as { vendors: VendorProfile[]; myVendor: VendorProfile | null };
        setVendors(data.vendors || []);
        setMyVendor(data.myVendor || null);
      }
    } finally {
      setLoading(false);
    }
  }, [search, category, corridor, instantOnly, khataOnly, onlineOnly, favoritesOnly, sort, authToken]);

  useEffect(() => {
    void loadVendors();
  }, [loadVendors]);

  const handleToggleFavorite = async (vendorId: string) => {
    if (!authToken) {
      onNotify('Sign in to save favorite wholesale vendors.');
      onOpenAuth('signin');
      return;
    }
    setBusyId(`fav-${vendorId}`);
    try {
      const res = await fetch(`/api/vendors/${encodeURIComponent(vendorId)}/favorite`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${authToken}` },
      });
      const data = (await res.json()) as { isFavorite?: boolean; error?: string };
      if (!res.ok) {
        onNotify(data.error || 'Could not update favorite.');
        return;
      }
      setVendors((prev) =>
        prev.map((v) => (v.id === vendorId ? { ...v, isFavorite: Boolean(data.isFavorite) } : v)),
      );
      onNotify(data.isFavorite ? 'Saved vendor to favorites' : 'Removed vendor from favorites');
    } finally {
      setBusyId(null);
    }
  };

  const handleToggleMyVendorFlag = async (
    patch: Partial<Pick<VendorProfile, 'isOnline' | 'instantDispatch' | 'acceptsKhata'>>,
  ) => {
    if (!authToken || !myVendor) return;
    setBusyId('my-flags');
    try {
      const res = await fetch(`/api/vendors/${encodeURIComponent(myVendor.id)}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify(patch),
      });
      const data = (await res.json()) as { vendor?: VendorProfile; error?: string };
      if (!res.ok || !data.vendor) {
        onNotify(data.error || 'Could not update vendor option.');
        return;
      }
      setMyVendor(data.vendor);
      await loadVendors();
      onNotify('Vendor storefront settings saved');
    } finally {
      setBusyId(null);
    }
  };

  const handleAddSku = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!authToken || !myVendor) return;
    setBusyId('add-sku');
    try {
      const res = await fetch(`/api/vendors/${encodeURIComponent(myVendor.id)}/catalog`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({
          item: skuItem.trim(),
          grade: skuGrade.trim() || 'Grade A Wholesale',
          pricePerUnit: Number(skuPrice),
          unit: skuUnit,
          minOrderQty: Number(skuMoq) || 5,
        }),
      });
      const data = (await res.json()) as { vendor?: VendorProfile; error?: string };
      if (!res.ok || !data.vendor) {
        onNotify(data.error || 'Could not add catalog SKU.');
        return;
      }
      setMyVendor(data.vendor);
      setSkuItem('');
      setSkuPrice('');
      setShowSkuForm(false);
      await loadVendors();
      onNotify('Added SKU to your live wholesale catalog');
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteSku = async (sku: string) => {
    if (!authToken || !myVendor) return;
    setBusyId(`del-${sku}`);
    try {
      const res = await fetch(
        `/api/vendors/${encodeURIComponent(myVendor.id)}/catalog/${encodeURIComponent(sku)}`,
        {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${authToken}` },
        },
      );
      const data = (await res.json()) as { vendor?: VendorProfile; error?: string };
      if (!res.ok || !data.vendor) {
        onNotify(data.error || 'Could not delete SKU.');
        return;
      }
      setMyVendor(data.vendor);
      await loadVendors();
      onNotify(`Removed ${sku}`);
    } finally {
      setBusyId(null);
    }
  };

  const handleRegisterStore = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!authToken || !authUser) return;
    setBusyId('reg-store');
    try {
      const res = await fetch('/api/vendors', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({
          vendorName: storeName.trim() || authUser.businessName,
          category: storeCategory,
          tagline: storeTagline.trim() || undefined,
          minOrderInr: Number(storeMinOrder) || 800,
          deliveryEtaMins: Number(storeEta) || 28,
          locality: authUser.locality,
          corridor: authUser.corridor,
        }),
      });
      const data = (await res.json()) as { vendor?: VendorProfile; error?: string };
      if (!res.ok || !data.vendor) {
        onNotify(data.error || 'Could not create vendor storefront.');
        return;
      }
      setMyVendor(data.vendor);
      setShowRegisterStore(false);
      await loadVendors();
      onNotify(`Vendor storefront "${data.vendor.vendorName}" is now live`);
    } finally {
      setBusyId(null);
    }
  };

  const handleSubmitBid = async (poll: SosPollCardData) => {
    if (!authToken || !myVendor) return;
    const price = Number(bidPrices[poll.pollId] || poll.targetPrice);
    const eta = Number(bidEtas[poll.pollId] || myVendor.deliveryEtaMins);
    if (!Number.isFinite(price) || price <= 0) {
      onNotify('Enter a valid quote price per unit.');
      return;
    }
    setBusyId(`bid-${poll.pollId}`);
    try {
      const res = await fetch(`/api/vendors/${encodeURIComponent(myVendor.id)}/bid`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({
          pollId: poll.pollId,
          pricePerUnit: price,
          etaMins: eta,
          note: bidNotes[poll.pollId]?.trim() || undefined,
        }),
      });
      const data = (await res.json()) as { confirmed?: boolean; error?: string };
      if (!res.ok || !data.confirmed) {
        onNotify(data.error || 'Could not submit SOS bid.');
        return;
      }
      await onRefreshHub();
      onNotify(`Live bid ₹${price.toFixed(2)}/${poll.unit} streamed to ${poll.pollId}`);
    } finally {
      setBusyId(null);
    }
  };

  const instantCount = vendors.filter((v) => v.instantDispatch).length;
  const khataCount = vendors.filter((v) => v.acceptsKhata).length;
  const favCount = vendors.filter((v) => v.isFavorite).length;

  const toggleBtnCls = (active: boolean) =>
    `px-3 py-1.5 rounded-[7px] border font-label text-label-sm transition-colors cursor-pointer whitespace-nowrap ${
      active
        ? 'border-accent bg-accent/10 text-accent dark:text-dark-primary'
        : 'border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface'
    }`;

  return (
    <div className="flex flex-col gap-6">
      {/* Vendor Storefront Console OR Join as Vendor Banner */}
      {myVendor ? (
        <section className="rounded-lg bg-light-surface dark:bg-dark-surface-container-low border border-accent/40 p-5 flex flex-col gap-4">
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
            <div>
              <p className="font-mono text-[11px] text-accent dark:text-dark-primary uppercase tracking-wider">
                My Vendor Storefront · {myVendor.id}
              </p>
              <h2 className="font-headline text-headline-md text-light-on-surface dark:text-dark-on-surface mt-0.5">
                {myVendor.vendorName}
              </h2>
              <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                {myVendor.category} · {myVendor.locality} · Min ₹{myVendor.minOrderInr} · {myVendor.deliveryEtaMins}m ETA
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                disabled={busyId === 'my-flags'}
                onClick={() => void handleToggleMyVendorFlag({ isOnline: !myVendor.isOnline })}
                className={toggleBtnCls(myVendor.isOnline)}
              >
                {myVendor.isOnline ? '● Online' : '○ Offline'}
              </button>
              <button
                type="button"
                disabled={busyId === 'my-flags'}
                onClick={() =>
                  void handleToggleMyVendorFlag({ instantDispatch: !myVendor.instantDispatch })
                }
                className={toggleBtnCls(myVendor.instantDispatch)}
              >
                Instant SOS: {myVendor.instantDispatch ? 'On' : 'Off'}
              </button>
              <button
                type="button"
                disabled={busyId === 'my-flags'}
                onClick={() =>
                  void handleToggleMyVendorFlag({ acceptsKhata: !myVendor.acceptsKhata })
                }
                className={toggleBtnCls(myVendor.acceptsKhata)}
              >
                7-Day Khata: {myVendor.acceptsKhata ? 'On' : 'Off'}
              </button>
              <button
                type="button"
                onClick={() => setShowSkuForm((v) => !v)}
                className="px-3.5 py-1.5 rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary font-label text-label-sm hover:opacity-90 cursor-pointer"
              >
                {showSkuForm ? 'Close SKU form' : '+ Add SKU rate'}
              </button>
            </div>
          </div>

          {showSkuForm && (
            <form
              onSubmit={(e) => void handleAddSku(e)}
              className="p-3.5 rounded-[8px] border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low dark:bg-dark-surface grid grid-cols-1 sm:grid-cols-6 gap-2.5 items-end"
            >
              <label className="sm:col-span-2 flex flex-col gap-1">
                <span className="font-label text-[11px] text-light-outline">Item name</span>
                <input
                  type="text"
                  required
                  value={skuItem}
                  onChange={(e) => setSkuItem(e.target.value)}
                  placeholder="e.g. Fresh Malai Paneer"
                  className="rounded-[6px] border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface-container-low px-2.5 py-1.5 font-body text-body-sm"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="font-label text-[11px] text-light-outline">Grade</span>
                <input
                  type="text"
                  value={skuGrade}
                  onChange={(e) => setSkuGrade(e.target.value)}
                  className="rounded-[6px] border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface-container-low px-2.5 py-1.5 font-body text-body-sm"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="font-label text-[11px] text-light-outline">Price (₹)</span>
                <input
                  type="number"
                  step={0.1}
                  min={0.5}
                  required
                  value={skuPrice}
                  onChange={(e) => setSkuPrice(e.target.value)}
                  placeholder="320"
                  className="rounded-[6px] border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface-container-low px-2.5 py-1.5 font-mono text-body-sm tabular-nums"
                />
              </label>
              <div className="grid grid-cols-2 gap-1.5">
                <label className="flex flex-col gap-1">
                  <span className="font-label text-[11px] text-light-outline">Unit</span>
                  <select
                    value={skuUnit}
                    onChange={(e) => setSkuUnit(e.target.value)}
                    className="rounded-[6px] border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface-container-low px-1.5 py-1.5 font-body text-body-sm"
                  >
                    <option value="kg">kg</option>
                    <option value="pc">pc</option>
                    <option value="L">L</option>
                    <option value="tin">tin</option>
                    <option value="bunch">bunch</option>
                  </select>
                </label>
                <label className="flex flex-col gap-1">
                  <span className="font-label text-[11px] text-light-outline">MOQ</span>
                  <input
                    type="number"
                    min={1}
                    value={skuMoq}
                    onChange={(e) => setSkuMoq(e.target.value)}
                    className="rounded-[6px] border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface-container-low px-2 py-1.5 font-mono text-body-sm tabular-nums"
                  />
                </label>
              </div>
              <button
                type="submit"
                disabled={busyId === 'add-sku'}
                className="h-9 rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary font-label text-label-sm hover:opacity-90 disabled:opacity-50 cursor-pointer"
              >
                {busyId === 'add-sku' ? 'Saving…' : 'Save SKU'}
              </button>
            </form>
          )}

          {myVendor.catalog.length > 0 && (
            <div className="border-t border-light-outline-variant dark:border-dark-outline-variant pt-3">
              <p className="font-label text-[11px] uppercase tracking-wider text-light-outline dark:text-dark-outline mb-2">
                Your Published Catalog ({myVendor.catalog.length})
              </p>
              <div className="divide-y divide-light-outline-variant dark:divide-dark-outline-variant">
                {myVendor.catalog.map((sku) => (
                  <div key={sku.sku} className="py-1.5 flex items-center justify-between gap-2 text-body-sm">
                    <span className="truncate text-light-on-surface dark:text-dark-on-surface">
                      <span className="font-mono text-[11px] text-light-outline mr-2">{sku.sku}</span>
                      <strong>{sku.item}</strong> · {sku.grade} (MOQ {sku.minOrderQty} {sku.unit})
                    </span>
                    <div className="flex items-center gap-3 shrink-0">
                      <span className="font-mono font-medium tabular-nums text-light-on-surface dark:text-dark-on-surface">
                        ₹{sku.pricePerUnit.toFixed(2)}/{sku.unit}
                      </span>
                      <button
                        type="button"
                        disabled={busyId === `del-${sku.sku}`}
                        onClick={() => void handleDeleteSku(sku.sku)}
                        className="font-label text-[11px] text-light-error dark:text-dark-error hover:underline cursor-pointer"
                      >
                        Remove
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Incoming Live Buyer SOS Polls for Real Vendor Bidding */}
          {livePolls.length > 0 && (
            <div className="border-t border-light-outline-variant dark:border-dark-outline-variant pt-3 flex flex-col gap-2.5">
              <p className="font-label text-[11px] uppercase tracking-wider text-status-online">
                Live Buyer SOS Polls Open for Bidding ({livePolls.length})
              </p>
              {livePolls.map((poll) => (
                <div
                  key={poll.pollId}
                  className="p-3 rounded-[8px] border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low dark:bg-dark-surface flex flex-col lg:flex-row lg:items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <p className="font-title text-body-sm font-medium text-light-on-surface dark:text-dark-on-surface tabular-nums">
                      <span className="font-mono text-[11px] text-light-outline mr-1.5">{poll.pollId}</span>
                      {poll.quantity} {poll.unit} {poll.item} · {poll.locality}
                    </p>
                    <p className="font-mono text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant tabular-nums">
                      Buyer target: ₹{poll.targetPrice.toFixed(2)}/{poll.unit} · {poll.bids.length} bid(s) placed
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <input
                      type="number"
                      step={0.1}
                      min={0.5}
                      value={bidPrices[poll.pollId] ?? String(poll.targetPrice)}
                      onChange={(e) =>
                        setBidPrices((prev) => ({ ...prev, [poll.pollId]: e.target.value }))
                      }
                      aria-label={`Your quote price for ${poll.pollId}`}
                      className="w-24 rounded-[6px] border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface-container-low px-2 py-1 font-mono text-[12px] tabular-nums"
                    />
                    <input
                      type="number"
                      min={5}
                      max={180}
                      value={bidEtas[poll.pollId] ?? String(myVendor.deliveryEtaMins)}
                      onChange={(e) =>
                        setBidEtas((prev) => ({ ...prev, [poll.pollId]: e.target.value }))
                      }
                      aria-label={`ETA in minutes for ${poll.pollId}`}
                      className="w-20 rounded-[6px] border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface-container-low px-2 py-1 font-mono text-[12px] tabular-nums"
                      placeholder="ETA m"
                    />
                    <input
                      type="text"
                      value={bidNotes[poll.pollId] ?? ''}
                      onChange={(e) =>
                        setBidNotes((prev) => ({ ...prev, [poll.pollId]: e.target.value }))
                      }
                      placeholder="Dispatch note…"
                      className="w-40 rounded-[6px] border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface-container-low px-2 py-1 font-body text-[12px]"
                    />
                    <button
                      type="button"
                      disabled={busyId === `bid-${poll.pollId}`}
                      onClick={() => void handleSubmitBid(poll)}
                      className="px-3.5 py-1 rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary font-label text-label-sm hover:opacity-90 disabled:opacity-50 cursor-pointer"
                    >
                      {busyId === `bid-${poll.pollId}` ? 'Sending…' : 'Send live bid'}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      ) : (
        <section className="rounded-lg bg-light-surface dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant p-4 flex flex-col gap-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="font-headline text-title-sm text-light-on-surface dark:text-dark-on-surface">
                Supply restaurants & cloud kitchens on RestroMart
              </h2>
              <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant mt-0.5">
                {authUser
                  ? 'Activate your wholesale vendor storefront to publish SKU rates and bid live on SOS polls.'
                  : 'Create a vendor account (Email or Google) to list your catalog and stream live quotes.'}
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {authUser ? (
                <button
                  type="button"
                  onClick={() => {
                    setStoreName(authUser.businessName);
                    setShowRegisterStore((v) => !v);
                  }}
                  className="px-4 py-1.5 rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary font-label text-label-sm hover:opacity-90 cursor-pointer"
                >
                  {showRegisterStore ? 'Close' : 'Activate Vendor Store'}
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => onOpenAuth('signin')}
                    className="px-3.5 py-1.5 rounded-full border border-light-outline-variant dark:border-dark-outline-variant font-label text-label-sm text-light-on-surface dark:text-dark-on-surface hover:bg-light-surface-container cursor-pointer"
                  >
                    Vendor sign in
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenAuth('signup', 'SUPPLIER')}
                    className="px-4 py-1.5 rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary font-label text-label-sm hover:opacity-90 cursor-pointer"
                  >
                    Register as Vendor
                  </button>
                </>
              )}
            </div>
          </div>

          {showRegisterStore && authUser && (
            <form
              onSubmit={(e) => void handleRegisterStore(e)}
              className="pt-3 border-t border-light-outline-variant dark:border-dark-outline-variant grid grid-cols-1 sm:grid-cols-5 gap-2.5 items-end"
            >
              <input
                type="text"
                required
                value={storeName}
                onChange={(e) => setStoreName(e.target.value)}
                placeholder="Vendor name"
                className="sm:col-span-2 rounded-[6px] border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low dark:bg-dark-surface px-2.5 py-1.5 font-body text-body-sm"
              />
              <select
                value={storeCategory}
                onChange={(e) => setStoreCategory(e.target.value as VendorCategory)}
                className="rounded-[6px] border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low dark:bg-dark-surface px-2 py-1.5 font-body text-body-sm"
              >
                {VENDOR_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
              <div className="grid grid-cols-2 gap-1.5">
                <input
                  type="number"
                  min={100}
                  value={storeMinOrder}
                  onChange={(e) => setStoreMinOrder(e.target.value)}
                  placeholder="Min ₹"
                  className="rounded-[6px] border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low dark:bg-dark-surface px-2 py-1.5 font-mono text-body-sm tabular-nums"
                />
                <input
                  type="number"
                  min={10}
                  value={storeEta}
                  onChange={(e) => setStoreEta(e.target.value)}
                  placeholder="ETA m"
                  className="rounded-[6px] border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low dark:bg-dark-surface px-2 py-1.5 font-mono text-body-sm tabular-nums"
                />
              </div>
              <button
                type="submit"
                disabled={busyId === 'reg-store'}
                className="h-9 rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary font-label text-label-sm hover:opacity-90 disabled:opacity-50 cursor-pointer"
              >
                {busyId === 'reg-store' ? 'Publishing…' : 'Publish Store'}
              </button>
              <input
                type="text"
                value={storeTagline}
                onChange={(e) => setStoreTagline(e.target.value)}
                placeholder="Short tagline describing your wholesale specialty (optional)"
                className="sm:col-span-5 rounded-[6px] border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low dark:bg-dark-surface px-2.5 py-1.5 font-body text-body-sm"
              />
            </form>
          )}
        </section>
      )}

      {/* Search, Category & Options Filter Bar */}
      <section className="rounded-lg bg-light-surface dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant p-4 flex flex-col gap-3">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search vendor, item (e.g. paneer, chapati, oil), locality, or FSSAI…"
            className="flex-1 rounded-[8px] border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low dark:bg-dark-surface px-3 py-2 font-body text-body-sm text-light-on-surface dark:text-dark-on-surface"
          />
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              aria-label="Filter by category"
              className="rounded-[8px] border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low dark:bg-dark-surface px-2.5 py-2 font-body text-body-sm text-light-on-surface dark:text-dark-on-surface"
            >
              <option value="all">All categories</option>
              {VENDOR_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
            <select
              value={corridor}
              onChange={(e) => setCorridor(e.target.value)}
              aria-label="Filter by corridor"
              className="rounded-[8px] border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low dark:bg-dark-surface px-2.5 py-2 font-body text-body-sm text-light-on-surface dark:text-dark-on-surface"
            >
              <option value="all">All corridors</option>
              <option value="main">Vasai-Virar (Main)</option>
              <option value="andheri">Andheri-Bandra</option>
              <option value="vashi">APMC Vashi</option>
            </select>
            <select
              value={sort}
              onChange={(e) => setSort(e.target.value as 'rating' | 'distance' | 'eta' | 'min_order')}
              aria-label="Sort vendors"
              className="rounded-[8px] border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low dark:bg-dark-surface px-2.5 py-2 font-body text-body-sm text-light-on-surface dark:text-dark-on-surface"
            >
              <option value="rating">Sort: Top rated</option>
              <option value="distance">Sort: Nearest</option>
              <option value="eta">Sort: Fastest ETA</option>
              <option value="min_order">Sort: Lowest min order</option>
            </select>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setInstantOnly((v) => !v)}
              className={toggleBtnCls(instantOnly)}
            >
              Instant Dispatch ({instantCount})
            </button>
            <button
              type="button"
              onClick={() => setKhataOnly((v) => !v)}
              className={toggleBtnCls(khataOnly)}
            >
              Udhaar Khata ({khataCount})
            </button>
            <button
              type="button"
              onClick={() => setOnlineOnly((v) => !v)}
              className={toggleBtnCls(onlineOnly)}
            >
              Online now
            </button>
            <button
              type="button"
              onClick={() => {
                if (!authToken && !favoritesOnly) {
                  onNotify('Sign in to filter saved favorite vendors.');
                  onOpenAuth('signin');
                  return;
                }
                setFavoritesOnly((v) => !v);
              }}
              className={toggleBtnCls(favoritesOnly)}
            >
              Saved ({favCount})
            </button>
          </div>
          <span className="font-mono text-[11px] text-light-outline dark:text-dark-outline tabular-nums">
            Showing {vendors.length} verified vendor{vendors.length === 1 ? '' : 's'}
          </span>
        </div>
      </section>

      {/* Vendors Grid */}
      {loading ? (
        <div className="py-12 text-center font-body text-body-sm text-light-outline">
          Loading verified vendor directory…
        </div>
      ) : vendors.length === 0 ? (
        <div className="rounded-lg bg-light-surface dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant py-12 px-6 text-center">
          <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant mb-3">
            No vendors match your current filter selection.
          </p>
          <button
            type="button"
            onClick={() => {
              setSearch('');
              setCategory('all');
              setCorridor('all');
              setInstantOnly(false);
              setKhataOnly(false);
              setOnlineOnly(false);
              setFavoritesOnly(false);
            }}
            className="px-4 py-1.5 rounded-full border border-light-outline-variant dark:border-dark-outline-variant font-label text-label-sm cursor-pointer"
          >
            Reset filters
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {vendors.map((v) => {
            const isExpanded = expandedId === v.id;
            const firstSku = v.catalog[0];
            return (
              <article
                key={v.id}
                className="rounded-lg bg-light-surface dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant p-5 flex flex-col gap-3"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span
                        className={`w-2 h-2 rounded-full shrink-0 ${
                          v.isOnline ? 'bg-status-online' : 'bg-light-outline'
                        }`}
                        title={v.isOnline ? 'Online & accepting orders' : 'Offline'}
                      />
                      <h3 className="font-title text-title-sm text-light-on-surface dark:text-dark-on-surface truncate">
                        {v.vendorName}
                      </h3>
                      {v.verified && (
                        <span
                          className="material-symbols-outlined text-[15px] text-architect-blue shrink-0"
                          title="FSSAI & RestroMart Verified"
                        >
                          verified
                        </span>
                      )}
                    </div>
                    <p className="font-mono text-[11px] text-light-outline dark:text-dark-outline mt-0.5 tabular-nums">
                      {v.category} · {v.locality} · {v.distanceKm} km · {v.deliveryEtaMins} min ETA
                    </p>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <div className="text-right tabular-nums">
                      <span className="font-mono text-body-sm font-medium text-light-on-surface dark:text-dark-on-surface">
                        ★ {v.rating.toFixed(1)}
                      </span>
                      <span className="block font-mono text-[10px] text-light-outline dark:text-dark-outline">
                        {v.reviewCount} orders
                      </span>
                    </div>
                    <button
                      type="button"
                      disabled={busyId === `fav-${v.id}`}
                      onClick={() => void handleToggleFavorite(v.id)}
                      aria-label={v.isFavorite ? `Remove ${v.vendorName} from saved` : `Save ${v.vendorName}`}
                      className={`p-1.5 rounded-[7px] border transition-colors cursor-pointer ${
                        v.isFavorite
                          ? 'border-accent text-accent bg-accent/10'
                          : 'border-light-outline-variant dark:border-dark-outline-variant text-light-outline hover:text-light-on-surface'
                      }`}
                    >
                      <span className="material-symbols-outlined text-[16px] block">
                        {v.isFavorite ? 'bookmark' : 'bookmark_border'}
                      </span>
                    </button>
                  </div>
                </div>

                <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  {v.tagline}
                </p>

                {/* Concise Key Terms Strip (zero decorative pills) */}
                <div className="grid grid-cols-3 gap-2 py-2 border-y border-light-outline-variant dark:border-dark-outline-variant font-mono text-[11px] tabular-nums">
                  <div>
                    <span className="block text-light-outline dark:text-dark-outline text-[10px]">
                      Min order
                    </span>
                    <span className="text-light-on-surface dark:text-dark-on-surface font-medium">
                      ₹{v.minOrderInr.toLocaleString('en-IN')}
                    </span>
                  </div>
                  <div>
                    <span className="block text-light-outline dark:text-dark-outline text-[10px]">
                      Credit terms
                    </span>
                    <span className="text-light-on-surface dark:text-dark-on-surface font-medium">
                      {v.acceptsKhata ? `${v.khataDays}d Khata` : 'UPI / COD'}
                    </span>
                  </div>
                  <div>
                    <span className="block text-light-outline dark:text-dark-outline text-[10px]">
                      Dispatch
                    </span>
                    <span
                      className={`font-medium ${
                        v.instantDispatch ? 'text-status-online' : 'text-light-on-surface dark:text-dark-on-surface'
                      }`}
                    >
                      {v.instantDispatch ? 'Instant SOS' : 'Scheduled'}
                    </span>
                  </div>
                </div>

                {/* Expandable Live SKU Rate Card */}
                {isExpanded && (
                  <div className="flex flex-col gap-2 text-[12px]">
                    {v.catalog.length === 0 ? (
                      <p className="font-body text-light-outline">
                        No live SKUs published yet — request a custom quote directly.
                      </p>
                    ) : (
                      <div className="divide-y divide-light-outline-variant dark:divide-dark-outline-variant rounded-[8px] border border-light-outline-variant dark:border-dark-outline-variant px-3 bg-light-surface-container-low/60 dark:bg-dark-surface">
                        {v.catalog.map((c) => (
                          <div key={c.sku} className="py-2 flex items-center justify-between gap-2">
                            <div className="min-w-0">
                              <p className="font-title font-medium text-light-on-surface dark:text-dark-on-surface truncate">
                                {c.item}
                              </p>
                              <p className="font-mono text-[10px] text-light-outline dark:text-dark-outline tabular-nums">
                                {c.grade} · MOQ {c.minOrderQty} {c.unit} · {c.updatedAt}
                              </p>
                            </div>
                            <span className="font-mono font-medium text-light-on-surface dark:text-dark-on-surface tabular-nums shrink-0">
                              ₹{c.pricePerUnit.toFixed(2)}/{c.unit}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                    <div className="font-mono text-[10px] text-light-outline dark:text-dark-outline flex flex-wrap gap-x-4 gap-y-1 tabular-nums">
                      <span>Hours: {v.openHours}</span>
                      {v.fssaiNo && <span>FSSAI: {v.fssaiNo}</span>}
                      {v.gstin && <span>GSTIN: {v.gstin}</span>}
                      {v.phone && <span>Tel: {v.phone}</span>}
                    </div>
                  </div>
                )}

                <footer className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                  <button
                    type="button"
                    onClick={() => setExpandedId(isExpanded ? null : v.id)}
                    className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface cursor-pointer"
                  >
                    {isExpanded
                      ? 'Hide catalog & FSSAI'
                      : `View catalog (${v.catalog.length}) & details`}
                  </button>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        onReturnToAssistant(
                          firstSku
                            ? `Create an urgent SOS poll for ${firstSku.minOrderQty} ${firstSku.unit} ${firstSku.item} in ${v.locality}`
                            : `Create an urgent SOS poll for ${v.category} in ${v.locality}`,
                        )
                      }
                      className="px-3 py-1 rounded-full border border-light-outline-variant dark:border-dark-outline-variant font-label text-label-sm text-light-on-surface dark:text-dark-on-surface hover:bg-light-surface-container cursor-pointer"
                    >
                      SOS Poll
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        onReturnToAssistant(
                          firstSku
                            ? `Open deal chat with ${v.vendorName} for ${firstSku.minOrderQty} ${firstSku.unit} ${firstSku.item}`
                            : `Open deal chat with ${v.vendorName} for wholesale supply`,
                        )
                      }
                      className="px-3.5 py-1 rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary font-label text-label-sm hover:opacity-90 cursor-pointer"
                    >
                      Request quote
                    </button>
                  </div>
                </footer>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
