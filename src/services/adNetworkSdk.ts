import {
  addDoc,
  collection,
  doc,
  getDocs,
  increment,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  updateDoc,
  where,
  type Unsubscribe,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebaseConfig';
import {
  AD_BUDGET_PACKAGES,
  type AdCampaign,
  type AdCampaignStatus,
  type BudgetPackageId,
} from '../types/ads';

const ADS_COLLECTION = 'ads_campaigns';
export const VERIFICATION_CODE = '12345678910';

export function getPackageDetails(pkgId: BudgetPackageId) {
  return AD_BUDGET_PACKAGES.find((p) => p.id === pkgId) || AD_BUDGET_PACKAGES[0];
}

/**
 * Mengompres file gambar banner menjadi Data URI Base64 di bawah 500KB
 * agar muat disimpan langsung di dokumen Firestore tanpa Firebase Storage.
 */
export async function compressBannerToBase64(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('File yang dipilih harus berupa gambar (PNG, JPG, WebP, GIF).');
  }

  const imageBitmap = await createImageBitmap(file);
  const maxWidth = 1080;
  const maxHeight = 540;

  let width = imageBitmap.width;
  let height = imageBitmap.height;

  const scale = Math.min(1, maxWidth / width, maxHeight / height);
  width = Math.max(1, Math.round(width * scale));
  height = Math.max(1, Math.round(height * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    imageBitmap.close();
    throw new Error('Gagal memproses kanvas kompresi gambar.');
  }

  ctx.drawImage(imageBitmap, 0, 0, width, height);
  imageBitmap.close();

  // Turunkan kualitas & skala secara bertahap hingga ukuran string < 650.000 char (< 500KB binary)
  const MAX_DATA_URI_CHARS = 650000;
  const qualities = [0.85, 0.72, 0.58, 0.45, 0.32];

  for (const q of qualities) {
    const dataUrl = canvas.toDataURL('image/webp', q);
    if (dataUrl.length <= MAX_DATA_URI_CHARS && dataUrl.startsWith('data:image/webp')) {
      return dataUrl;
    }
    const jpegUrl = canvas.toDataURL('image/jpeg', q);
    if (jpegUrl.length <= MAX_DATA_URI_CHARS) {
      return jpegUrl;
    }
  }

  // Fallback jika gambar sangat kompleks: perkecil dimensi 50%
  const smallerCanvas = document.createElement('canvas');
  smallerCanvas.width = Math.max(1, Math.round(width * 0.6));
  smallerCanvas.height = Math.max(1, Math.round(height * 0.6));
  const smallCtx = smallerCanvas.getContext('2d');
  if (smallCtx) {
    smallCtx.drawImage(canvas, 0, 0, smallerCanvas.width, smallerCanvas.height);
    const compressed = smallerCanvas.toDataURL('image/jpeg', 0.5);
    if (compressed.length <= MAX_DATA_URI_CHARS) {
      return compressed;
    }
  }

  throw new Error('Ukuran gambar terlalu besar setelah dikompres. Pilih gambar di bawah 2MB.');
}

function mapSnapshotDoc(id: string, data: Record<string, unknown>): AdCampaign {
  return {
    id,
    advertiserName: String(data.advertiserName || ''),
    bannerUrl: String(data.bannerUrl || ''),
    targetUrl: String(data.targetUrl || ''),
    budgetPackage: (data.budgetPackage as BudgetPackageId) || '5.000/Views',
    maxViews: Number(data.maxViews || 5000),
    currentViews: Number(data.currentViews || 0),
    status: (data.status as AdCampaignStatus) || 'menunggu_bayar',
    createdAt: (data.createdAt as AdCampaign['createdAt']) || null,
  };
}

export async function createAdCampaign(input: {
  advertiserName: string;
  bannerUrl: string;
  targetUrl: string;
  budgetPackage: BudgetPackageId;
}): Promise<string> {
  const pkg = getPackageDetails(input.budgetPackage);
  const name = input.advertiserName.trim().slice(0, 120);
  const banner = input.bannerUrl.trim();
  const target = input.targetUrl.trim();

  if (!name) throw new Error('Nama brand / pengiklan wajib diisi.');
  if (!banner) throw new Error('Gambar banner wajib diisi atau diunggah.');
  if (banner.length > 740000) {
    throw new Error('Ukuran data gambar melebihi batas 500KB.');
  }
  if (!/^https?:\/\/.+/i.test(target)) {
    throw new Error('Link website tujuan harus diawali http:// atau https://.');
  }

  try {
    const docRef = await addDoc(collection(db, ADS_COLLECTION), {
      advertiserName: name,
      bannerUrl: banner,
      targetUrl: target.slice(0, 500),
      budgetPackage: pkg.id,
      maxViews: pkg.maxViews,
      currentViews: 0,
      status: 'menunggu_bayar',
      createdAt: serverTimestamp(),
    });
    return docRef.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, ADS_COLLECTION);
  }
}

export async function markAdPaymentSubmitted(
  campaignId: string,
  fromQuotaExhausted = false
): Promise<void> {
  const path = `${ADS_COLLECTION}/${campaignId}`;
  try {
    const payload: Record<string, unknown> = {
      status: 'ditahan_konfirmasi',
    };
    if (fromQuotaExhausted) {
      payload.currentViews = 0;
    }
    await updateDoc(doc(db, ADS_COLLECTION, campaignId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function verifyAdPaymentCode(campaignId: string, code: string): Promise<void> {
  if (code.trim() !== VERIFICATION_CODE) {
    throw new Error('Kode verifikasi tidak valid. Pastikan kode sesuai dari konfirmasi admin.');
  }
  const path = `${ADS_COLLECTION}/${campaignId}`;
  try {
    await updateDoc(doc(db, ADS_COLLECTION, campaignId), {
      status: 'menunggu_tinjauan',
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function reviewAdCampaign(
  campaignId: string,
  decision: 'resmi_tayang' | 'ditolak'
): Promise<void> {
  const path = `${ADS_COLLECTION}/${campaignId}`;
  try {
    await updateDoc(doc(db, ADS_COLLECTION, campaignId), {
      status: decision,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export function subscribeAllCampaigns(
  onUpdate: (campaigns: AdCampaign[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const q = query(
    collection(db, ADS_COLLECTION),
    orderBy('createdAt', 'desc'),
    limit(50)
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const items = snapshot.docs.map((d) =>
        mapSnapshotDoc(d.id, d.data() as Record<string, unknown>)
      );
      onUpdate(items);
    },
    (error) => {
      if (onError) {
        onError(error instanceof Error ? error : new Error(String(error)));
      } else {
        handleFirestoreError(error, OperationType.LIST, ADS_COLLECTION);
      }
    }
  );
}

/**
 * SDK PENAYANGAN IKLAN:
 * Membaca iklan berstatus "resmi_tayang" dari Firestore dan mencatat tayangan (+1 via increment(1)).
 */
export async function fetchActiveLiveAds(): Promise<AdCampaign[]> {
  try {
    const q = query(
      collection(db, ADS_COLLECTION),
      where('status', '==', 'resmi_tayang'),
      limit(20)
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => mapSnapshotDoc(d.id, d.data() as Record<string, unknown>))
      .filter((ad) => ad.currentViews < ad.maxViews);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, ADS_COLLECTION);
  }
}

export function subscribeLiveAds(
  onUpdate: (ads: AdCampaign[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const q = query(
    collection(db, ADS_COLLECTION),
    where('status', '==', 'resmi_tayang'),
    limit(20)
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const active = snapshot.docs
        .map((d) => mapSnapshotDoc(d.id, d.data() as Record<string, unknown>))
        .filter((ad) => ad.currentViews < ad.maxViews);
      onUpdate(active);
    },
    (error) => {
      if (onError) {
        onError(error instanceof Error ? error : new Error(String(error)));
      }
    }
  );
}

export async function recordAdImpression(ad: AdCampaign): Promise<void> {
  if (ad.status !== 'resmi_tayang' || ad.currentViews >= ad.maxViews) {
    return;
  }
  const path = `${ADS_COLLECTION}/${ad.id}`;
  const willExhaustQuota = ad.currentViews + 1 >= ad.maxViews;

  try {
    const updatePayload: Record<string, unknown> = {
      currentViews: increment(1),
    };
    if (willExhaustQuota) {
      updatePayload.status = 'kuota_habis';
    }
    await updateDoc(doc(db, ADS_COLLECTION, ad.id), updatePayload);
  } catch (error) {
    // Jika gagal karena race condition tepat di batas kuota atau offline, abaikan agar tidak mengganggu chat utama
    console.warn(`Gagal mencatat tayangan iklan (${path}):`, error);
  }
}
