import {
  AlertCircle,
  Bell,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  ExternalLink,
  ImagePlus,
  KeyRound,
  Lock,
  Megaphone,
  MessageCircle,
  ShieldCheck,
  Upload,
  X,
  XCircle,
} from 'lucide-react';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  compressBannerToBase64,
  createAdCampaign,
  getPackageDetails,
  markAdPaymentSubmitted,
  reviewAdCampaign,
  subscribeAllCampaigns,
  VERIFICATION_CODE,
  verifyAdPaymentCode,
} from '../services/adNetworkSdk';
import {
  AD_BUDGET_PACKAGES,
  AD_STATUS_LABELS,
  type AdCampaign,
  type BudgetPackageId,
} from '../types/ads';

const MY_ADS_STORAGE_KEY = 'ai_lokal_my_ad_ids_v1';
const DANA_NUMBER_DISPLAY = '0895-3209-50607';
const DANA_WA_LINK = 'https://wa.me/62895320950607';
const DANA_OWNER = 'Lisbet';
const ADMIN_PIN = '12345678910';

interface AdsPortalProps {
  isOnline: boolean;
}

export const AdsPortal: React.FC<AdsPortalProps> = ({ isOnline }) => {
  const [subTab, setSubTab] = useState<'advertiser' | 'admin'>('advertiser');

  // Admin PIN state strictly in memory (NEVER persisted to localStorage/sessionStorage)
  const [adminUnlocked, setAdminUnlocked] = useState(false);
  const [pinInput, setPinInput] = useState('');
  const [pinError, setPinError] = useState('');

  // Campaigns synced real-time from Firestore
  const [campaigns, setCampaigns] = useState<AdCampaign[]>([]);
  const [dbError, setDbError] = useState<string | null>(null);

  // Track IDs submitted from this browser for Advertiser convenience
  const [myAdIds, setMyAdIds] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem(MY_ADS_STORAGE_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });

  // Advertiser Form State
  const [advertiserName, setAdvertiserName] = useState('');
  const [bannerMode, setBannerMode] = useState<'upload' | 'url'>('upload');
  const [bannerUrl, setBannerUrl] = useState('');
  const [targetUrl, setTargetUrl] = useState('');
  const [budgetPackage, setBudgetPackage] = useState<BudgetPackageId>('5.000/Views');
  const [isCompressing, setIsCompressing] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [formFeedback, setFormFeedback] = useState<{
    tone: 'success' | 'error';
    text: string;
  } | null>(null);

  // Payment & Verification Modals
  const [paymentModalAdId, setPaymentModalAdId] = useState<string | null>(null);
  const [danaCopied, setDanaCopied] = useState(false);
  const [waInstructionAdId, setWaInstructionAdId] = useState<string | null>(null);
  const [codeModalAdId, setCodeModalAdId] = useState<string | null>(null);
  const [verificationInput, setVerificationInput] = useState('');
  const [verificationError, setVerificationError] = useState('');
  const [busyAdId, setBusyAdId] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);

  // Reset Admin lock whenever leaving Admin sub-tab
  const handleSwitchSubTab = (next: 'advertiser' | 'admin') => {
    if (next !== 'admin') {
      setAdminUnlocked(false);
      setPinInput('');
      setPinError('');
    }
    setSubTab(next);
  };

  // Real-time Firestore listener
  useEffect(() => {
    const unsubscribe = subscribeAllCampaigns(
      (items) => {
        setCampaigns(items);
        setDbError(null);
      },
      (err) => {
        setDbError(err.message);
      }
    );
    return () => unsubscribe();
  }, []);

  // Persist myAdIds locally
  useEffect(() => {
    try {
      localStorage.setItem(MY_ADS_STORAGE_KEY, JSON.stringify(myAdIds));
    } catch {
      // Ignore storage error
    }
  }, [myAdIds]);

  const myCampaigns = useMemo(() => {
    if (myAdIds.length === 0) return campaigns;
    const mySet = new Set(myAdIds);
    const mine = campaigns.filter((c) => mySet.has(c.id));
    return mine.length > 0 ? mine : campaigns;
  }, [campaigns, myAdIds]);

  const pendingPaymentAds = useMemo(
    () =>
      myCampaigns.filter(
        (c) => c.status === 'menunggu_bayar' || c.status === 'kuota_habis'
      ),
    [myCampaigns]
  );

  const paymentModalAd = useMemo(
    () => campaigns.find((c) => c.id === paymentModalAdId) || pendingPaymentAds[0] || null,
    [campaigns, paymentModalAdId, pendingPaymentAds]
  );

  const waInstructionAd = useMemo(
    () => campaigns.find((c) => c.id === waInstructionAdId) || null,
    [campaigns, waInstructionAdId]
  );

  const handleBannerFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setIsCompressing(true);
    setFormFeedback(null);
    try {
      const compressedBase64 = await compressBannerToBase64(file);
      setBannerUrl(compressedBase64);
      const approxKb = Math.round((compressedBase64.length * 0.75) / 1024);
      setFormFeedback({
        tone: 'success',
        text: `Gambar berhasil dikompres otomatis ke Base64 (~${approxKb} KB, di bawah 500 KB).`,
      });
    } catch (err) {
      setFormFeedback({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Gagal mengompres gambar banner.',
      });
    } finally {
      setIsCompressing(false);
    }
  };

  const handleSubmitCampaign = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting || isCompressing) return;

    setIsSubmitting(true);
    setFormFeedback(null);
    try {
      const newId = await createAdCampaign({
        advertiserName,
        bannerUrl,
        targetUrl,
        budgetPackage,
      });
      setMyAdIds((prev) => [newId, ...prev.filter((id) => id !== newId)]);
      setAdvertiserName('');
      setBannerUrl('');
      setTargetUrl('');
      setPaymentModalAdId(newId);
      setFormFeedback({
        tone: 'success',
        text: `Pengajuan iklan tersimpan (ID: ${newId}) dengan status "menunggu_bayar". Klik tombol Notification untuk melihat instruksi pembayaran DANA.`,
      });
    } catch (err) {
      setFormFeedback({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Gagal mengirim pengajuan iklan.',
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCopyDana = async () => {
    try {
      await navigator.clipboard.writeText('0895320950607');
      setDanaCopied(true);
      setTimeout(() => setDanaCopied(false), 1600);
    } catch {
      // Ignore
    }
  };

  const handleFinishPayment = async (ad: AdCampaign) => {
    setBusyAdId(ad.id);
    try {
      const fromExhausted = ad.status === 'kuota_habis';
      await markAdPaymentSubmitted(ad.id, fromExhausted);
      setPaymentModalAdId(null);
      setWaInstructionAdId(ad.id);
    } catch (err) {
      setFormFeedback({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Gagal memperbarui status pembayaran.',
      });
    } finally {
      setBusyAdId(null);
    }
  };

  const handleVerifyCodeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!codeModalAdId) return;
    setVerificationError('');
    setBusyAdId(codeModalAdId);
    try {
      await verifyAdPaymentCode(codeModalAdId, verificationInput);
      setCodeModalAdId(null);
      setVerificationInput('');
      setFormFeedback({
        tone: 'success',
        text: 'Kode terverifikasi! Status iklan kini "menunggu_tinjauan" (Dalam Antrean Peninjauan Admin 1 – 4 Minggu).',
      });
    } catch (err) {
      setVerificationError(
        err instanceof Error ? err.message : 'Kode verifikasi tidak valid.'
      );
    } finally {
      setBusyAdId(null);
    }
  };

  const handleAdminUnlock = (e: React.FormEvent) => {
    e.preventDefault();
    if (pinInput.trim() === ADMIN_PIN) {
      setAdminUnlocked(true);
      setPinInput('');
      setPinError('');
    } else {
      setPinError('PIN Admin salah. Masukkan PIN yang benar untuk membuka dashboard.');
    }
  };

  const handleAdminDecision = async (adId: string, decision: 'resmi_tayang' | 'ditolak') => {
    setBusyAdId(adId);
    try {
      await reviewAdCampaign(adId, decision);
    } catch (err) {
      setDbError(err instanceof Error ? err.message : 'Gagal memproses keputusan admin.');
    } finally {
      setBusyAdId(null);
    }
  };

  const buildWhatsAppUrl = (ad: AdCampaign) => {
    const pkg = getPackageDetails(ad.budgetPackage);
    const message = [
      `Halo Kak Lisbet, saya ingin mengirim bukti pembayaran DANA untuk iklan AI Lokal Pribadi.`,
      `ID Iklan: ${ad.id}`,
      `Brand: ${ad.advertiserName}`,
      `Paket Budget: ${pkg.priceLabel} (${pkg.maxViews.toLocaleString('id-ID')} Views)`,
    ].join('\n');
    return `${DANA_WA_LINK}?text=${encodeURIComponent(message)}`;
  };

  return (
    <div className="mx-auto w-full max-w-[860px] px-3 py-5 sm:px-5">
      {/* Header & Sub-tab Switcher */}
      <div className="flex flex-col gap-3 border-b border-slate-200/80 pb-4 dark:border-slate-800 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-white">
            Jaringan Iklan Mandiri (Ads)
          </h1>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Kelola pengajuan banner iklan di AI Lokal Pribadi · Terhubung Real-time Firestore
          </p>
        </div>

        <div className="flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-100 p-1 dark:border-slate-800 dark:bg-[#0D1117]">
          <button
            type="button"
            onClick={() => handleSwitchSubTab('advertiser')}
            className={`min-h-[40px] flex-1 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap sm:flex-none ${
              subTab === 'advertiser'
                ? 'bg-white text-slate-900 shadow-xs dark:bg-[#161B22] dark:text-white'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
            }`}
          >
            Pemilik Iklan
          </button>
          <button
            type="button"
            onClick={() => handleSwitchSubTab('admin')}
            className={`inline-flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap sm:flex-none ${
              subTab === 'admin'
                ? 'bg-white text-slate-900 shadow-xs dark:bg-[#161B22] dark:text-white'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
            }`}
          >
            <Lock className="h-3.5 w-3.5" />
            <span>Admin</span>
          </button>
        </div>
      </div>

      {!isOnline && (
        <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200">
          Perangkat sedang offline. Pengajuan dan peninjauan iklan membutuhkan koneksi internet agar tersinkron ke Firebase Firestore.
        </div>
      )}

      {dbError && (
        <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs leading-relaxed text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200">
          <p className="font-semibold">Terjadi kendala Firestore: {dbError}</p>
          {(dbError.toLowerCase().includes('permission') ||
            dbError.toLowerCase().includes('insufficient')) && (
            <p className="mt-1 opacity-90">
              Pastikan aturan keamanan terbaru dari file <code className="font-mono">firestore.rules</code> sudah ditempel pada menu <strong>Firestore Database → Rules</strong> (bukan Realtime Database/Storage) di Firebase Console proyek Anda, lalu klik <strong>Publish</strong>.
            </p>
          )}
        </div>
      )}

      {/* ==================== SUB-TAB 1: PEMILIK IKLAN (ADVERTISER) ==================== */}
      {subTab === 'advertiser' ? (
        <div className="mt-5 space-y-6">
          {/* Notification Bar for Payment / Quota Renewal */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#161B22]">
            <div className="min-w-0">
              <p className="text-sm font-semibold text-slate-900 dark:text-white">
                Status Pembayaran & Notifikasi Pengiklan
              </p>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                {pendingPaymentAds.length > 0
                  ? `Ada ${pendingPaymentAds.length} iklan yang menunggu pembayaran DANA atau bayar ulang kuota.`
                  : 'Belum ada tagihan tertunda. Ajukan iklan baru di bawah atau pantau status kampanye Anda.'}
              </p>
            </div>

            <button
              type="button"
              onClick={() => {
                if (pendingPaymentAds.length > 0) {
                  setPaymentModalAdId(pendingPaymentAds[0].id);
                } else {
                  setFormFeedback({
                    tone: 'error',
                    text: 'Kirim form pengajuan iklan terlebih dahulu untuk memunculkan tagihan DANA.',
                  });
                }
              }}
              className={`relative inline-flex min-h-[44px] items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                pendingPaymentAds.length > 0
                  ? 'bg-rose-600 text-white hover:bg-rose-700'
                  : 'border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700'
              }`}
            >
              <Bell className="h-4 w-4" />
              <span>Notification</span>
              {pendingPaymentAds.length > 0 && (
                <span className="ml-0.5 inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-white px-1.5 font-mono text-[11px] font-bold text-rose-700 tabular-nums">
                  {pendingPaymentAds.length}
                </span>
              )}
            </button>
          </div>

          {formFeedback && (
            <div
              className={`rounded-xl border px-4 py-3 text-xs leading-relaxed ${
                formFeedback.tone === 'error'
                  ? 'border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200'
                  : 'border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-200'
              }`}
            >
              {formFeedback.text}
            </div>
          )}

          {/* Langkah 1: Form Pengajuan Iklan */}
          <form
            onSubmit={(e) => void handleSubmitCampaign(e)}
            className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-6 dark:border-slate-800 dark:bg-[#161B22]"
          >
            <div className="flex items-center gap-2">
              <Megaphone className="h-4 w-4 text-[#2B4ACB] dark:text-[#5C7CFA]" />
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                Form Pengajuan Iklan Baru
              </h2>
            </div>

            <div className="mt-4 space-y-4">
              <div>
                <label
                  htmlFor="ad-brand-name"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  Nama Pengiklan / Brand
                </label>
                <input
                  id="ad-brand-name"
                  type="text"
                  required
                  maxLength={120}
                  value={advertiserName}
                  onChange={(e) => setAdvertiserName(e.target.value)}
                  placeholder="Contoh: Toko Kopi Nusantara"
                  className="mt-1.5 w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900 focus:border-[#2B4ACB] focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-[#0D1117] dark:text-white dark:focus:border-[#5C7CFA] dark:focus:bg-[#0D1117]"
                />
              </div>

              {/* Upload Base64 or URL */}
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                    Gambar Banner Iklan
                  </span>
                  <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-0.5 text-xs dark:bg-[#0D1117]">
                    <button
                      type="button"
                      onClick={() => setBannerMode('upload')}
                      className={`rounded-md px-2.5 py-1 font-medium transition-colors ${
                        bannerMode === 'upload'
                          ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-white'
                          : 'text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      Upload Gambar (&lt;500KB)
                    </button>
                    <button
                      type="button"
                      onClick={() => setBannerMode('url')}
                      className={`rounded-md px-2.5 py-1 font-medium transition-colors ${
                        bannerMode === 'url'
                          ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-white'
                          : 'text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      Link URL Gambar
                    </button>
                  </div>
                </div>

                {bannerMode === 'upload' ? (
                  <div className="mt-2">
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/*"
                      onChange={(e) => void handleBannerFileChange(e)}
                      className="hidden"
                    />
                    <button
                      type="button"
                      disabled={isCompressing}
                      onClick={() => fileInputRef.current?.click()}
                      className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl border border-dashed border-slate-300 bg-slate-50 px-4 py-3 text-xs font-medium text-slate-700 transition-colors hover:border-[#2B4ACB] hover:bg-slate-100 dark:border-slate-700 dark:bg-[#0D1117] dark:text-slate-300 dark:hover:border-[#5C7CFA] dark:hover:bg-slate-800/60"
                    >
                      {isCompressing ? (
                        <span>Mengompres gambar ke Base64...</span>
                      ) : (
                        <>
                          <Upload className="h-4 w-4 text-[#2B4ACB] dark:text-[#5C7CFA]" />
                          <span>
                            {bannerUrl.startsWith('data:image/')
                              ? 'Ganti Gambar Banner (Sudah Dikompres)'
                              : 'Pilih Gambar Banner (Otomatis Kompres Base64 < 500KB)'}
                          </span>
                        </>
                      )}
                    </button>
                  </div>
                ) : (
                  <input
                    type="url"
                    value={bannerUrl.startsWith('data:') ? '' : bannerUrl}
                    onChange={(e) => setBannerUrl(e.target.value)}
                    placeholder="https://contoh.com/banner-iklan.jpg"
                    className="mt-2 w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900 focus:border-[#2B4ACB] focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-[#0D1117] dark:text-white dark:focus:border-[#5C7CFA] dark:focus:bg-[#0D1117]"
                  />
                )}

                {bannerUrl && (
                  <div className="mt-2.5 overflow-hidden rounded-xl border border-slate-200 dark:border-slate-700">
                    <img
                      src={bannerUrl}
                      alt="Pratinjau banner iklan"
                      referrerPolicy="no-referrer"
                      className="h-28 w-full object-cover"
                    />
                  </div>
                )}
              </div>

              <div>
                <label
                  htmlFor="ad-target-url"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  Link Website Tujuan
                </label>
                <input
                  id="ad-target-url"
                  type="url"
                  required
                  maxLength={500}
                  value={targetUrl}
                  onChange={(e) => setTargetUrl(e.target.value)}
                  placeholder="https://website-anda.com"
                  className="mt-1.5 w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900 focus:border-[#2B4ACB] focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-[#0D1117] dark:text-white dark:focus:border-[#5C7CFA] dark:focus:bg-[#0D1117]"
                />
              </div>

              {/* Pilihan Paket Budget */}
              <div>
                <span className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Pilihan Paket Budget Iklan
                </span>
                <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {AD_BUDGET_PACKAGES.map((pkg) => {
                    const selected = budgetPackage === pkg.id;
                    return (
                      <button
                        key={pkg.id}
                        type="button"
                        onClick={() => setBudgetPackage(pkg.id)}
                        className={`flex min-h-[54px] flex-col justify-center rounded-xl border px-3.5 py-2.5 text-left transition-colors ${
                          selected
                            ? 'border-[#2B4ACB] bg-[#2B4ACB]/[0.06] dark:border-[#5C7CFA] dark:bg-[#5C7CFA]/15'
                            : 'border-slate-200 bg-slate-50/70 hover:bg-slate-100 dark:border-slate-800 dark:bg-[#0D1117] dark:hover:bg-slate-800/70'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-sm font-semibold text-slate-900 dark:text-white">
                            {pkg.priceLabel}
                          </span>
                          {selected && (
                            <Check className="h-4 w-4 shrink-0 text-[#2B4ACB] dark:text-[#5C7CFA]" />
                          )}
                        </div>
                        {pkg.badge && (
                          <span className="mt-1 text-[11px] font-medium text-[#2B4ACB] dark:text-[#5C7CFA]">
                            {pkg.badge}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>

              <button
                type="submit"
                disabled={isSubmitting || isCompressing || !isOnline}
                className="flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-[#2B4ACB] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#233DA8] disabled:cursor-not-allowed disabled:opacity-50 dark:bg-[#3B5BDB] dark:hover:bg-[#2B4ACB]"
              >
                <ImagePlus className="h-4 w-4" />
                <span>{isSubmitting ? 'Mengirim Pengajuan...' : 'Ajukan Iklan Sekarang'}</span>
              </button>
            </div>
          </form>

          {/* Daftar Kampanye Pengiklan & Langkah 3-5 */}
          <div className="space-y-3">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
              Daftar Kampanye Iklan ({myCampaigns.length})
            </h2>

            {myCampaigns.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-200 bg-white px-4 py-8 text-center text-xs text-slate-500 dark:border-slate-800 dark:bg-[#161B22] dark:text-slate-400">
                Belum ada pengajuan iklan. Isi formulir di atas untuk mulai beriklan.
              </div>
            ) : (
              myCampaigns.map((ad) => {
                const pkg = getPackageDetails(ad.budgetPackage);
                const progressPct = Math.min(
                  100,
                  Math.round((ad.currentViews / Math.max(1, ad.maxViews)) * 100)
                );

                return (
                  <div
                    key={ad.id}
                    className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#161B22]"
                  >
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                      <div className="flex min-w-0 items-start gap-3">
                        <img
                          src={ad.bannerUrl}
                          alt={ad.advertiserName}
                          referrerPolicy="no-referrer"
                          className="h-16 w-24 shrink-0 rounded-xl border border-slate-200 object-cover dark:border-slate-700"
                        />
                        <div className="min-w-0">
                          <h3 className="truncate text-sm font-semibold text-slate-900 dark:text-white">
                            {ad.advertiserName}
                          </h3>
                          <p className="mt-0.5 truncate font-mono text-[11px] text-slate-500 dark:text-slate-400">
                            ID: {ad.id} · {pkg.priceLabel}
                          </p>
                          <a
                            href={ad.targetUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="mt-1 inline-flex items-center gap-1 text-xs text-[#2B4ACB] hover:underline dark:text-[#5C7CFA]"
                          >
                            <span className="truncate max-w-[220px]">{ad.targetUrl}</span>
                            <ExternalLink className="h-3 w-3 shrink-0" />
                          </a>
                        </div>
                      </div>

                      {/* Status Display */}
                      <div className="flex flex-col items-start gap-1 sm:items-end">
                        {ad.status === 'resmi_tayang' ? (
                          <span className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-2.5 py-1 text-xs font-semibold text-white">
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            <span>Resmi Tayang</span>
                          </span>
                        ) : ad.status === 'ditolak' ? (
                          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-rose-700 dark:text-rose-400">
                            <XCircle className="h-3.5 w-3.5" />
                            <span>{AD_STATUS_LABELS[ad.status]}</span>
                          </span>
                        ) : ad.status === 'kuota_habis' ? (
                          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-rose-700 dark:text-rose-400">
                            <AlertCircle className="h-3.5 w-3.5" />
                            <span>Kuota Habis</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-700 dark:text-amber-400">
                            <Clock className="h-3.5 w-3.5" />
                            <span>{AD_STATUS_LABELS[ad.status]}</span>
                          </span>
                        )}

                        <span className="font-mono text-xs text-slate-600 dark:text-slate-300 tabular-nums">
                          {ad.currentViews.toLocaleString('id-ID')} /{' '}
                          {ad.maxViews.toLocaleString('id-ID')} views ({progressPct}%)
                        </span>
                      </div>
                    </div>

                    {/* Progress Kuota */}
                    <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                      <div
                        className={`h-full rounded-full transition-all ${
                          ad.status === 'kuota_habis'
                            ? 'bg-rose-500'
                            : ad.status === 'resmi_tayang'
                            ? 'bg-emerald-500'
                            : 'bg-[#2B4ACB] dark:bg-[#5C7CFA]'
                        }`}
                        style={{ width: `${progressPct}%` }}
                      />
                    </div>

                    {/* Langkah-langkah aksi sesuai status */}
                    {ad.status === 'menunggu_bayar' && (
                      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50/70 p-3 text-xs dark:border-amber-900/50 dark:bg-amber-950/20">
                        <span className="text-amber-900 dark:text-amber-200">
                          Menunggu pembayaran DANA sebesar <strong>{pkg.nominalFormatted}</strong>.
                        </span>
                        <button
                          type="button"
                          onClick={() => setPaymentModalAdId(ad.id)}
                          className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-[#2B4ACB] px-3 py-1.5 font-semibold text-white hover:bg-[#233DA8]"
                        >
                          <Bell className="h-3.5 w-3.5" />
                          <span>Bayar via DANA</span>
                        </button>
                      </div>
                    )}

                    {ad.status === 'ditahan_konfirmasi' && (
                      <div className="mt-3 space-y-2.5 rounded-xl border border-amber-200 bg-amber-50/80 p-3.5 text-xs dark:border-amber-900/50 dark:bg-amber-950/25">
                        <p className="font-semibold text-amber-950 dark:text-amber-100">
                          Mohon untuk mengonfirmasi pembayaran di website. Dimohon untuk tulis kode berikut setelah klik tombol Masukkan Kode.
                        </p>
                        <div className="space-y-1 text-amber-900/90 dark:text-amber-200/90">
                          <p>
                            • Kirim bukti pembayaran ke WhatsApp: <strong className="font-mono">{DANA_NUMBER_DISPLAY}</strong>
                          </p>
                          <p>• Batas maksimal balasan konfirmasi pembayaran WhatsApp: <strong>24 – 48 Jam</strong>.</p>
                          <p>• Batas waktu pemeriksaan iklan: <strong>Paling cepat 1 Minggu</strong>, dan jika trafik banyak memakan waktu <strong>1 – 4 Minggu</strong>.</p>
                        </div>
                        <div className="flex flex-wrap gap-2 pt-1">
                          <a
                            href={buildWhatsAppUrl(ad)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 font-semibold text-white hover:bg-emerald-700"
                          >
                            <MessageCircle className="h-4 w-4" />
                            <span>Kirim Bukti ke WhatsApp</span>
                          </a>
                          <button
                            type="button"
                            onClick={() => {
                              setCodeModalAdId(ad.id);
                              setVerificationInput('');
                              setVerificationError('');
                            }}
                            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-2 font-semibold text-white hover:bg-slate-800 dark:bg-white dark:text-slate-900 dark:hover:bg-slate-200"
                          >
                            <KeyRound className="h-4 w-4" />
                            <span>Masukkan Kode</span>
                          </button>
                        </div>
                      </div>
                    )}

                    {ad.status === 'menunggu_tinjauan' && (
                      <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700 dark:border-slate-800 dark:bg-[#0D1117] dark:text-slate-300">
                        <strong>Dalam Antrean Peninjauan Admin (1 – 4 Minggu).</strong> Pembayaran telah terkonfirmasi dan sedang menunggu persetujuan Admin.
                      </div>
                    )}

                    {ad.status === 'kuota_habis' && (
                      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs dark:border-rose-900/50 dark:bg-rose-950/30">
                        <span className="text-rose-900 dark:text-rose-200">
                          Kuota tayangan ({ad.maxViews.toLocaleString('id-ID')} views) telah habis. Silakan lakukan pembayaran ulang untuk menayangkan kembali.
                        </span>
                        <button
                          type="button"
                          onClick={() => setPaymentModalAdId(ad.id)}
                          className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-rose-600 px-3 py-1.5 font-semibold text-white hover:bg-rose-700"
                        >
                          <Bell className="h-3.5 w-3.5" />
                          <span>Bayar Ulang Sekarang</span>
                        </button>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      ) : (
        /* ==================== SUB-TAB 2: ADMIN ==================== */
        <div className="mt-5">
          {!adminUnlocked ? (
            <div className="mx-auto max-w-md rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-[#161B22]">
              <div className="flex items-center gap-3">
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#2B4ACB]/10 text-[#2B4ACB] dark:bg-[#5C7CFA]/15 dark:text-[#5C7CFA]">
                  <Lock className="h-5 w-5" />
                </div>
                <div>
                  <h2 className="text-base font-bold text-slate-900 dark:text-white">
                    Verifikasi PIN Admin
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Masukkan PIN keamanan setiap kali membuka Tab Admin
                  </p>
                </div>
              </div>

              <form onSubmit={handleAdminUnlock} className="mt-5 space-y-3">
                <div>
                  <label
                    htmlFor="admin-pin-input"
                    className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                  >
                    PIN Admin
                  </label>
                  <input
                    id="admin-pin-input"
                    type="password"
                    inputMode="numeric"
                    autoFocus
                    required
                    value={pinInput}
                    onChange={(e) => {
                      setPinInput(e.target.value);
                      setPinError('');
                    }}
                    placeholder="Masukkan PIN Admin..."
                    className="mt-1.5 w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 font-mono text-sm text-slate-900 focus:border-[#2B4ACB] focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-[#0D1117] dark:text-white dark:focus:border-[#5C7CFA] dark:focus:bg-[#0D1117]"
                  />
                </div>

                {pinError && (
                  <p className="text-xs font-medium text-rose-600 dark:text-rose-400">
                    {pinError}
                  </p>
                )}

                <button
                  type="submit"
                  className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-[#2B4ACB] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#233DA8]"
                >
                  <ShieldCheck className="h-4 w-4" />
                  <span>Buka Dashboard Admin</span>
                </button>
              </form>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200 bg-white px-4 py-3 dark:border-slate-800 dark:bg-[#161B22]">
                <div>
                  <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                    Dashboard Peninjauan Real-Time ({campaigns.length} Iklan)
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Tinjau banner, URL tujuan, dan setujui atau tolak penayangan iklan.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setAdminUnlocked(false);
                    setPinInput('');
                  }}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                >
                  <Lock className="h-3.5 w-3.5" />
                  <span>Kunci Kembali</span>
                </button>
              </div>

              {campaigns.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-slate-200 bg-white px-4 py-10 text-center text-xs text-slate-500 dark:border-slate-800 dark:bg-[#161B22] dark:text-slate-400">
                  Belum ada permintaan iklan masuk di koleksi <code className="font-mono">ads_campaigns</code>.
                </div>
              ) : (
                <div className="space-y-4">
                  {campaigns.map((ad) => {
                    const pkg = getPackageDetails(ad.budgetPackage);
                    const isBusy = busyAdId === ad.id;

                    return (
                      <div
                        key={ad.id}
                        className="overflow-hidden rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-[#161B22]"
                      >
                        {/* Full Banner Preview */}
                        <div className="bg-slate-100 dark:bg-[#0D1117]">
                          <img
                            src={ad.bannerUrl}
                            alt={`Preview ${ad.advertiserName}`}
                            referrerPolicy="no-referrer"
                            className="max-h-56 w-full object-contain"
                          />
                        </div>

                        <div className="p-4 space-y-3">
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <div>
                              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                                {ad.advertiserName}
                              </h3>
                              <p className="mt-0.5 font-mono text-xs text-slate-500 dark:text-slate-400">
                                ID: {ad.id}
                              </p>
                            </div>
                            <span
                              className={`text-xs font-semibold ${
                                ad.status === 'resmi_tayang'
                                  ? 'text-emerald-700 dark:text-emerald-400'
                                  : ad.status === 'ditolak' || ad.status === 'kuota_habis'
                                  ? 'text-rose-700 dark:text-rose-400'
                                  : 'text-amber-700 dark:text-amber-400'
                              }`}
                            >
                              {AD_STATUS_LABELS[ad.status]}
                            </span>
                          </div>

                          <div className="grid grid-cols-1 gap-2 rounded-xl border border-slate-200/80 bg-slate-50 p-3 text-xs dark:border-slate-800 dark:bg-[#0D1117] sm:grid-cols-3">
                            <div>
                              <span className="text-slate-500 dark:text-slate-400">Paket Budget</span>
                              <p className="mt-0.5 font-semibold text-slate-900 dark:text-white">
                                {pkg.priceLabel}
                              </p>
                            </div>
                            <div>
                              <span className="text-slate-500 dark:text-slate-400">Jumlah Views</span>
                              <p className="mt-0.5 font-mono font-semibold text-slate-900 dark:text-white tabular-nums">
                                {ad.currentViews.toLocaleString('id-ID')} /{' '}
                                {ad.maxViews.toLocaleString('id-ID')}
                              </p>
                            </div>
                            <div className="min-w-0">
                              <span className="text-slate-500 dark:text-slate-400">Link Website Tujuan</span>
                              <a
                                href={ad.targetUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="mt-0.5 flex items-center gap-1 font-medium text-[#2B4ACB] hover:underline dark:text-[#5C7CFA]"
                              >
                                <span className="truncate">{ad.targetUrl}</span>
                                <ExternalLink className="h-3 w-3 shrink-0" />
                              </a>
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                            <button
                              type="button"
                              disabled={isBusy || ad.status === 'ditolak' || ad.status === 'kuota_habis'}
                              onClick={() => void handleAdminDecision(ad.id, 'ditolak')}
                              className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-4 py-2 text-xs font-semibold text-rose-700 transition-colors hover:bg-rose-100 disabled:cursor-not-allowed disabled:opacity-45 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300 dark:hover:bg-rose-900/60"
                            >
                              <XCircle className="h-4 w-4" />
                              <span>Tolak</span>
                            </button>

                            <button
                              type="button"
                              disabled={isBusy || ad.status === 'resmi_tayang' || ad.status === 'kuota_habis'}
                              onClick={() => void handleAdminDecision(ad.id, 'resmi_tayang')}
                              className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-45"
                            >
                              <CheckCircle2 className="h-4 w-4" />
                              <span>Lolos</span>
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* ==================== MODAL: INSTRUKSI PEMBAYARAN DANA ==================== */}
      {paymentModalAd && paymentModalAdId && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/65 p-0 backdrop-blur-xs sm:items-center sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="dana-modal-title"
        >
          <div className="w-full max-w-md rounded-t-3xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-slate-800 dark:bg-[#161B22] sm:rounded-2xl sm:p-6">
            <div className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-slate-300 dark:bg-slate-700 sm:hidden" />

            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 id="dana-modal-title" className="text-base font-bold text-slate-900 dark:text-white">
                  Instruksi Pembayaran DANA
                </h3>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  Kampanye: <strong className="text-slate-800 dark:text-slate-200">{paymentModalAd.advertiserName}</strong>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPaymentModalAdId(null)}
                aria-label="Tutup modal pembayaran"
                className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-4 space-y-2.5 rounded-2xl border border-slate-200 bg-slate-50 p-4 text-sm dark:border-slate-800 dark:bg-[#0D1117]">
              <div className="flex items-center justify-between">
                <span className="text-xs text-slate-500 dark:text-slate-400">Metode</span>
                <span className="font-bold text-[#118EEA]">DANA</span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs text-slate-500 dark:text-slate-400">Nomor DANA</span>
                <div className="flex items-center gap-2">
                  <span className="font-mono font-bold text-slate-900 dark:text-white">
                    {DANA_NUMBER_DISPLAY}
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleCopyDana()}
                    className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                  >
                    {danaCopied ? <Check className="h-3 w-3 text-emerald-500" /> : <Copy className="h-3 w-3" />}
                    <span>{danaCopied ? 'Tersalin' : 'Salin'}</span>
                  </button>
                </div>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-xs text-slate-500 dark:text-slate-400">Atas Nama</span>
                <span className="font-semibold text-slate-900 dark:text-white">{DANA_OWNER}</span>
              </div>
              <div className="flex items-center justify-between border-t border-slate-200 pt-2.5 dark:border-slate-800">
                <span className="text-xs text-slate-500 dark:text-slate-400">Nominal Transfer</span>
                <span className="font-mono text-base font-bold text-[#2B4ACB] dark:text-[#5C7CFA]">
                  {getPackageDetails(paymentModalAd.budgetPackage).nominalFormatted}
                </span>
              </div>
            </div>

            <button
              type="button"
              disabled={busyAdId === paymentModalAd.id}
              onClick={() => void handleFinishPayment(paymentModalAd)}
              className="mt-4 flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-emerald-700 disabled:opacity-50"
            >
              <CheckCircle2 className="h-4 w-4" />
              <span>{busyAdId === paymentModalAd.id ? 'Memproses...' : 'Selesai Bayar'}</span>
            </button>
          </div>
        </div>
      )}

      {/* ==================== MODAL: INSTRUKSI WHATSAPP & SLA SETELAH SELESAI BAYAR ==================== */}
      {waInstructionAd && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/65 p-0 backdrop-blur-xs sm:items-center sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="wa-modal-title"
        >
          <div className="w-full max-w-md rounded-t-3xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-slate-800 dark:bg-[#161B22] sm:rounded-2xl sm:p-6">
            <div className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-slate-300 dark:bg-slate-700 sm:hidden" />
            <div className="flex items-start justify-between gap-3">
              <h3 id="wa-modal-title" className="text-base font-bold text-slate-900 dark:text-white">
                Kirim Bukti Pembayaran ke WhatsApp
              </h3>
              <button
                type="button"
                onClick={() => setWaInstructionAdId(null)}
                aria-label="Tutup instruksi WhatsApp"
                className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-3 space-y-2.5 text-xs leading-relaxed text-slate-700 dark:text-slate-300">
              <p>
                Status iklan kini <strong>ditahan_konfirmasi</strong>. Silakan kirimkan bukti transfer DANA ke WhatsApp <strong className="font-mono">{DANA_NUMBER_DISPLAY}</strong> (a.n. {DANA_OWNER}).
              </p>
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-[#0D1117]">
                <p>
                  <strong>Batas maksimal balasan konfirmasi pembayaran WhatsApp:</strong> 24 – 48 Jam.
                </p>
                <p className="mt-1">
                  <strong>Batas waktu pemeriksaan iklan:</strong> Paling cepat 1 Minggu, dan jika trafik banyak memakan waktu 1 – 4 Minggu.
                </p>
              </div>
              <p className="font-medium text-amber-800 dark:text-amber-300">
                Mohon untuk mengonfirmasi pembayaran di website. Dimohon untuk tulis kode berikut setelah klik tombol Masukkan Kode.
              </p>
            </div>

            <div className="mt-4 flex flex-col gap-2">
              <a
                href={buildWhatsAppUrl(waInstructionAd)}
                target="_blank"
                rel="noopener noreferrer"
                className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700"
              >
                <MessageCircle className="h-4 w-4" />
                <span>Kirim Bukti ke WhatsApp (0895-3209-50607)</span>
              </a>
              <button
                type="button"
                onClick={() => {
                  const targetId = waInstructionAd.id;
                  setWaInstructionAdId(null);
                  setCodeModalAdId(targetId);
                  setVerificationInput('');
                  setVerificationError('');
                }}
                className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 dark:bg-white dark:text-slate-900 dark:hover:bg-slate-200"
              >
                <KeyRound className="h-4 w-4" />
                <span>Masukkan Kode</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ==================== MODAL: INPUT KODE VERIFIKASI (12345678910) ==================== */}
      {codeModalAdId && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/65 p-0 backdrop-blur-xs sm:items-center sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="code-modal-title"
        >
          <div className="w-full max-w-md rounded-t-3xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-slate-800 dark:bg-[#161B22] sm:rounded-2xl sm:p-6">
            <div className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-slate-300 dark:bg-slate-700 sm:hidden" />

            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 id="code-modal-title" className="text-base font-bold text-slate-900 dark:text-white">
                  Masukkan Kode Konfirmasi
                </h3>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  Masukkan kode konfirmasi pembayaran untuk masuk ke antrean tinjauan Admin.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCodeModalAdId(null)}
                aria-label="Tutup modal kode verifikasi"
                className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={(e) => void handleVerifyCodeSubmit(e)} className="mt-4 space-y-3">
              <div>
                <label
                  htmlFor="ad-verify-code"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  Kode Verifikasi
                </label>
                <input
                  id="ad-verify-code"
                  type="text"
                  inputMode="numeric"
                  autoFocus
                  required
                  value={verificationInput}
                  onChange={(e) => {
                    setVerificationInput(e.target.value);
                    setVerificationError('');
                  }}
                  placeholder="Masukkan kode konfirmasi..."
                  className="mt-1.5 w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 font-mono text-sm text-slate-900 focus:border-[#2B4ACB] focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-[#0D1117] dark:text-white dark:focus:border-[#5C7CFA] dark:focus:bg-[#0D1117]"
                />
              </div>

              {verificationError && (
                <p className="text-xs font-medium text-rose-600 dark:text-rose-400">
                  {verificationError}
                </p>
              )}

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setCodeModalAdId(null)}
                  className="min-h-[42px] rounded-xl border border-slate-200 px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={busyAdId === codeModalAdId}
                  className="min-h-[42px] rounded-xl bg-[#2B4ACB] px-4 py-2 text-xs font-semibold text-white hover:bg-[#233DA8] disabled:opacity-50"
                >
                  {busyAdId === codeModalAdId ? 'Memverifikasi...' : 'Konfirmasi Kode'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
