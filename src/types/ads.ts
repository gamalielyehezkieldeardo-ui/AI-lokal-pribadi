import type { Timestamp } from 'firebase/firestore';

export type AdCampaignStatus =
  | 'menunggu_bayar'
  | 'ditahan_konfirmasi'
  | 'menunggu_tinjauan'
  | 'resmi_tayang'
  | 'ditolak'
  | 'kuota_habis';

export type BudgetPackageId =
  | '5.000/Views'
  | '10.000/Views'
  | '20.000/Views'
  | '30.000/Views'
  | '40.000/Views'
  | '50.000/Views';

export interface BudgetPackageOption {
  id: BudgetPackageId;
  priceLabel: string;
  nominalFormatted: string;
  priceNumber: number;
  maxViews: number;
  badge?: string;
}

export const AD_BUDGET_PACKAGES: BudgetPackageOption[] = [
  {
    id: '5.000/Views',
    priceLabel: 'Rp 5.000 / Views',
    nominalFormatted: 'Rp 5.000',
    priceNumber: 5000,
    maxViews: 5000,
    badge: 'Paling Murah dan Terjangkau',
  },
  {
    id: '10.000/Views',
    priceLabel: 'Rp 10.000 / Views',
    nominalFormatted: 'Rp 10.000',
    priceNumber: 10000,
    maxViews: 10000,
  },
  {
    id: '20.000/Views',
    priceLabel: 'Rp 20.000 / Views',
    nominalFormatted: 'Rp 20.000',
    priceNumber: 20000,
    maxViews: 20000,
  },
  {
    id: '30.000/Views',
    priceLabel: 'Rp 30.000 / Views',
    nominalFormatted: 'Rp 30.000',
    priceNumber: 30000,
    maxViews: 30000,
  },
  {
    id: '40.000/Views',
    priceLabel: 'Rp 40.000 / Views',
    nominalFormatted: 'Rp 40.000',
    priceNumber: 40000,
    maxViews: 40000,
  },
  {
    id: '50.000/Views',
    priceLabel: 'Rp 50.000 / Views',
    nominalFormatted: 'Rp 50.000',
    priceNumber: 50000,
    maxViews: 50000,
    badge: 'Paket Tertinggi',
  },
];

export interface AdCampaign {
  id: string;
  advertiserName: string;
  bannerUrl: string;
  targetUrl: string;
  budgetPackage: BudgetPackageId;
  maxViews: number;
  currentViews: number;
  status: AdCampaignStatus;
  createdAt: Timestamp | null;
}

export const AD_STATUS_LABELS: Record<AdCampaignStatus, string> = {
  menunggu_bayar: 'Menunggu Pembayaran',
  ditahan_konfirmasi: 'Ditahan — Konfirmasi Pembayaran',
  menunggu_tinjauan: 'Menunggu Tinjauan Admin (1–4 Minggu)',
  resmi_tayang: 'Resmi Tayang',
  ditolak: 'Ditolak',
  kuota_habis: 'Kuota Habis — Perlu Bayar Ulang',
};
