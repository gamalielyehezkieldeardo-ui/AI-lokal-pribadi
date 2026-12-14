# Security Specification — Ads Network (`ads_campaigns`)

## 1. Data Invariants
- Setiap dokumen pada `/ads_campaigns/{campaignId}` wajib memiliki `advertiserName`, `bannerUrl`, `targetUrl`, `budgetPackage`, `maxViews`, `currentViews`, `status`, dan `createdAt`.
- `maxViews` wajib sesuai secara eksak dengan `budgetPackage` (`5.000/Views` -> `5000`, ..., `50.000/Views` -> `50000`).
- `bannerUrl` dibatasi maksimal `750000` karakter agar Base64 terkompresi (<500KB) aman di bawah batas 1MB dokumen Firestore dan mencegah serangan Denial-of-Wallet.
- `targetUrl` wajib diawali `http://` atau `https://`.
- Saat `create`, `status` wajib `'menunggu_bayar'`, `currentViews` wajib `0`, dan `createdAt` wajib `request.time`.
- `createdAt`, `advertiserName`, `bannerUrl`, `targetUrl`, `budgetPackage`, dan `maxViews` bersifat immutable setelah dibuat.
- Perubahan `currentViews` hanya boleh naik `+1` saat status `'resmi_tayang'` (atau di-reset ke `0` saat pengiklan membayar ulang dari status `'kuota_habis'`).

## 2. Adversarial Payloads ("Dirty Dozen")
1. Shadow/ghost field injection (`isAdmin: true`) pada `create` -> ditolak `hasOnly`.
2. Membuat iklan langsung berstatus `'resmi_tayang'` pada `create` -> ditolak (`status == 'menunggu_bayar'`).
3. Membuat iklan dengan `currentViews: 9999` pada `create` -> ditolak (`currentViews == 0`).
4. Memanipulasi `maxViews` tidak sesuai paket (`budgetPackage: '5.000/Views'`, `maxViews: 500000`) -> ditolak mapping paket.
5. Injeksi `targetUrl` berbahaya (`javascript:alert(1)`) -> ditolak regex `^https?://.*`.
6. Injeksi string > 1MB ke `bannerUrl` atau `advertiserName` -> ditolak batas `.size()`.
7. Document ID tidak valid (`../admin` atau >128 char) -> ditolak `isValidId(campaignId)`.
8. Memalsukan `createdAt` dengan waktu lampau saat `create` -> ditolak `createdAt == request.time`.
9. Mengubah `maxViews` atau `budgetPackage` saat `update` -> ditolak immutability check.
10. Melompati status `menunggu_bayar` langsung ke `menunggu_tinjauan` tanpa melewati `ditahan_konfirmasi` -> ditolak transisi state.
11. Menaikkan `currentViews` sebesar `+500` sekaligus saat update -> ditolak (`currentViews == existing().currentViews + 1`).
12. Menghapus dokumen `ads_campaigns` dari klien -> ditolak (`allow delete: if false`).
