-- ============================================================================
-- Skema Database SQL (PostgreSQL / Firebase Data Connect / Cloud SQL)
-- Proyek Firebase: ai-lokal-pribadi (sesuai firebase-applet-config.json)
-- Koleksi / Tabel: ads_campaigns (Jaringan Iklan Mandiri AI Lokal Pribadi)
-- ============================================================================

CREATE TABLE IF NOT EXISTS ads_campaigns (
  id VARCHAR(128) PRIMARY KEY,
  advertiser_name VARCHAR(120) NOT NULL CHECK (char_length(advertiser_name) >= 1),
  banner_url TEXT NOT NULL CHECK (char_length(banner_url) BETWEEN 5 AND 750000),
  target_url VARCHAR(500) NOT NULL CHECK (target_url ~* '^https?://.+'),
  budget_package VARCHAR(32) NOT NULL CHECK (
    budget_package IN (
      '5.000/Views',
      '10.000/Views',
      '20.000/Views',
      '30.000/Views',
      '40.000/Views',
      '50.000/Views'
    )
  ),
  max_views INTEGER NOT NULL CHECK (
    (budget_package = '5.000/Views' AND max_views = 5000) OR
    (budget_package = '10.000/Views' AND max_views = 10000) OR
    (budget_package = '20.000/Views' AND max_views = 20000) OR
    (budget_package = '30.000/Views' AND max_views = 30000) OR
    (budget_package = '40.000/Views' AND max_views = 40000) OR
    (budget_package = '50.000/Views' AND max_views = 50000)
  ),
  current_views INTEGER NOT NULL DEFAULT 0 CHECK (
    current_views >= 0 AND current_views <= max_views
  ),
  status VARCHAR(32) NOT NULL DEFAULT 'menunggu_bayar' CHECK (
    status IN (
      'menunggu_bayar',
      'ditahan_konfirmasi',
      'menunggu_tinjauan',
      'resmi_tayang',
      'ditolak',
      'kuota_habis'
    )
  ),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Indeks untuk query iklan aktif (SDK Penayangan) & urutan dashboard Admin
CREATE INDEX IF NOT EXISTS idx_ads_campaigns_status_created
  ON ads_campaigns (status, created_at DESC);

-- ============================================================================
-- Contoh Query Operasional (Opsional untuk Pengujian SQL)
-- ============================================================================

-- 1. Ambil iklan yang resmi tayang dan kuotanya masih tersedia:
-- SELECT * FROM ads_campaigns
-- WHERE status = 'resmi_tayang' AND current_views < max_views
-- ORDER BY created_at DESC
-- LIMIT 20;

-- 2. Tambah +1 tayangan dan otomatis ubah ke 'kuota_habis' bila mencapai max_views:
-- UPDATE ads_campaigns
-- SET
--   current_views = current_views + 1,
--   status = CASE
--     WHEN current_views + 1 >= max_views THEN 'kuota_habis'
--     ELSE status
--   END
-- WHERE id = $1 AND status = 'resmi_tayang' AND current_views < max_views;
