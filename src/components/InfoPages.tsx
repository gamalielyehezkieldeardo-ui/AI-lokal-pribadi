import {
  Check,
  Clock,
  Copy,
  FileText,
  Globe,
  MessageCircle,
  MessageSquare,
  Phone,
  ShieldCheck,
} from 'lucide-react';
import React, { useState } from 'react';

export type SiteTab = 'beranda' | 'tentang' | 'privasi' | 'ketentuan' | 'hubungi';

export interface SiteTabMeta {
  id: SiteTab;
  label: string;
  hash: string;
  pageTitle: string;
}

export const SITE_TABS: SiteTabMeta[] = [
  {
    id: 'beranda',
    label: 'Beranda',
    hash: '#beranda',
    pageTitle: 'AI Lokal Pribadi',
  },
  {
    id: 'tentang',
    label: 'Tentang Kami',
    hash: '#tentang-kami',
    pageTitle: 'Tentang Kami – AI Lokal Pribadi',
  },
  {
    id: 'privasi',
    label: 'Kebijakan Privasi',
    hash: '#kebijakan-privasi',
    pageTitle: 'Kebijakan Privasi – AI Lokal Pribadi',
  },
  {
    id: 'ketentuan',
    label: 'Syarat & Ketentuan',
    hash: '#syarat-ketentuan',
    pageTitle: 'Syarat & Ketentuan – AI Lokal Pribadi',
  },
  {
    id: 'hubungi',
    label: 'Hubungi Kami',
    hash: '#hubungi-kami',
    pageTitle: 'Hubungi Kami – AI Lokal Pribadi',
  },
];

export const CONTACT_PHONE_DISPLAY = '0895-3209-50607';
export const CONTACT_PHONE_TEL = 'tel:+62895320950607';
export const CONTACT_WHATSAPP_URL = 'https://wa.me/62895320950607';
export const SITE_URL = 'https://ai-lokal-pribadi.vercel.app/';

interface InfoPagesProps {
  tab: Exclude<SiteTab, 'beranda'>;
  onSelectTab: (tab: SiteTab) => void;
}

export const SiteFooter: React.FC<{ onSelectTab: (tab: SiteTab) => void }> = ({
  onSelectTab,
}) => {
  return (
    <footer className="mt-10 border-t border-slate-200/80 pt-5 pb-4 text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p>© 2026 AI Lokal Pribadi · {CONTACT_PHONE_DISPLAY}</p>
        <nav aria-label="Tautan halaman wajib" className="flex flex-wrap items-center gap-x-4 gap-y-2">
          {SITE_TABS.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectTab(item.id)}
              className="min-h-[32px] font-medium text-slate-600 transition-colors hover:text-[#2B4ACB] hover:underline dark:text-slate-400 dark:hover:text-[#5C7CFA] whitespace-nowrap"
            >
              {item.label}
            </button>
          ))}
        </nav>
      </div>
    </footer>
  );
};

export const InfoPages: React.FC<InfoPagesProps> = ({ tab, onSelectTab }) => {
  const [copiedPhone, setCopiedPhone] = useState(false);
  const [senderName, setSenderName] = useState('');
  const [topic, setTopic] = useState('Pertanyaan Umum');
  const [messageBody, setMessageBody] = useState('');

  const handleCopyPhone = async () => {
    try {
      await navigator.clipboard.writeText(CONTACT_PHONE_DISPLAY);
      setCopiedPhone(true);
      setTimeout(() => setCopiedPhone(false), 1800);
    } catch {
      // Ignore clipboard failure
    }
  };

  const whatsappMessageLines = [
    `Halo Admin AI Lokal Pribadi,`,
    senderName.trim() ? `Nama: ${senderName.trim()}` : null,
    `Topik: ${topic}`,
    messageBody.trim() ? `Pesan: ${messageBody.trim()}` : null,
  ].filter(Boolean);
  const whatsappComposeUrl = `${CONTACT_WHATSAPP_URL}?text=${encodeURIComponent(
    whatsappMessageLines.join('\n')
  )}`;

  return (
    <div className="mx-auto w-full max-w-[820px] px-4 py-7 sm:px-6 sm:py-10">
      {tab === 'tentang' && (
        <article className="space-y-6">
          <header className="border-b border-slate-200/80 pb-5 dark:border-slate-800">
            <p className="text-xs font-medium text-[#2B4ACB] dark:text-[#5C7CFA]">
              Tentang AI Lokal Pribadi
            </p>
            <h1 className="mt-1.5 text-balance text-2xl font-bold tracking-tight text-slate-900 dark:text-white sm:text-3xl">
              Asisten AI Offline yang Mengutamakan Privasi dan Kendali Penuh di Perangkat Anda
            </h1>
            <p className="mt-3 text-[15px] leading-relaxed text-slate-600 dark:text-slate-400">
              Diperbarui 15 Desember 2026 · {SITE_URL}
            </p>
          </header>

          <section className="space-y-4 text-[15px] leading-relaxed text-slate-700 dark:text-slate-300">
            <p>
              <strong>AI Lokal Pribadi</strong> adalah aplikasi web progresif (PWA) berbasis peramban yang dirancang agar pengguna di Indonesia dapat berinteraksi dengan asisten AI secara cepat, hemat kuota, dan tetap berjalan meskipun perangkat dalam keadaan <strong>100% offline</strong>.
            </p>
            <p>
              Berbeda dengan layanan obrolan berbasis cloud yang mewajibkan akun serta mengunggah seluruh riwayat percakapan ke server eksternal, AI Lokal Pribadi memproses jawaban langsung di dalam perangkat pengguna (HP Android/iOS maupun Laptop Windows, Linux, dan macOS) melalui <strong>Mode Ringan Instan</strong> berbahasa Indonesia yang kompatibel di Google Chrome, Mozilla Firefox, Microsoft Edge, serta Safari.
            </p>
          </section>

          <section className="grid gap-4 sm:grid-cols-2">
            <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#161B22]">
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                01. Penyimpanan Chat Berbasis File
              </h2>
              <p className="mt-2 text-sm leading-relaxed text-slate-600 dark:text-slate-400">
                Pengguna dapat menyimpan seluruh sesi percakapan ke file fisik berformat <code className="font-mono text-xs">.json</code>, <code className="font-mono text-xs">.aichat</code>, maupun <code className="font-mono text-xs">.txt</code>, mengaktifkan sinkronisasi Auto-Save otomatis, dan membuka kembali file lama untuk melanjutkan obrolan kapan saja.
              </p>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#161B22]">
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                02. Mode Offline Total & PWA
              </h2>
              <p className="mt-2 text-sm leading-relaxed text-slate-600 dark:text-slate-400">
                Setelah dibuka atau diinstal ke layar utama sebagai PWA, aset aplikasi dan <strong>Mode Ringan Instan</strong> langsung tersimpan dalam cache peramban sehingga tetap siap menjawab di perjalanan, area tanpa sinyal, atau mode pesawat.
              </p>
            </div>
          </section>

          <section className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#161B22]">
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
              Misi & Layanan Dukungan Pengguna
            </h2>
            <p className="text-sm leading-relaxed text-slate-600 dark:text-slate-400">
              Kami berkomitmen menghadirkan alat produktivitas harian—mulai dari penyusunan daftar kerja, ringkasan teks, perhitungan cepat, hingga draf tulisan—dengan antarmuka yang bersih, ringan, dan transparan. Apabila Anda memiliki pertanyaan, saran pengembangan, atau laporan kendala, tim kami dapat dihubungi melalui nomor resmi <strong>{CONTACT_PHONE_DISPLAY}</strong> dengan batas waktu pembalasan <strong>24 – 48 Jam</strong>.
            </p>
            <div className="flex flex-wrap gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => onSelectTab('beranda')}
                className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-[#2B4ACB] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#233DA8] dark:bg-[#3B5BDB] dark:hover:bg-[#2B4ACB]"
              >
                <MessageSquare className="h-4 w-4" />
                <span>Mulai Ngobrol dengan AI</span>
              </button>
              <button
                type="button"
                onClick={() => onSelectTab('hubungi')}
                className="inline-flex min-h-[42px] items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-800 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-[#0D1117] dark:text-slate-200 dark:hover:bg-slate-800"
              >
                <Phone className="h-4 w-4 text-[#2B4ACB] dark:text-[#5C7CFA]" />
                <span>Hubungi Kami</span>
              </button>
            </div>
          </section>
        </article>
      )}

      {tab === 'privasi' && (
        <article className="space-y-6">
          <header className="border-b border-slate-200/80 pb-5 dark:border-slate-800">
            <p className="text-xs font-medium text-[#2B4ACB] dark:text-[#5C7CFA]">
              Transparansi Data & Kepatuhan Periklanan
            </p>
            <h1 className="mt-1.5 text-balance text-2xl font-bold tracking-tight text-slate-900 dark:text-white sm:text-3xl">
              Kebijakan Privasi
            </h1>
            <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
              Terakhir diperbarui: 15 Desember 2026 · Berlaku untuk {SITE_URL}
            </p>
          </header>

          <div className="space-y-6 text-[15px] leading-relaxed text-slate-700 dark:text-slate-300">
            <section className="space-y-2">
              <h2 className="text-lg font-semibold text-slate-900 dark:text-white">
                1. Privasi Percakapan dan Penyimpanan Lokal
              </h2>
              <p>
                Di <strong>AI Lokal Pribadi</strong>, privasi percakapan Anda adalah prioritas utama. Seluruh pesan yang Anda ketikkan, jawaban yang dihasilkan oleh <strong>Mode Ringan Instan</strong>, serta file obrolan (<code className="font-mono text-xs">.json</code>, <code className="font-mono text-xs">.aichat</code>, <code className="font-mono text-xs">.txt</code>) diproses dan disimpan <strong>hanya di perangkat Anda sendiri</strong> (menggunakan penyimpanan peramban seperti IndexedDB, localStorage, OPFS, atau file yang Anda unduh). Kami tidak mengumpulkan, membaca, atau menyimpan isi percakapan pribadi Anda di server kami.
              </p>
            </section>

            <section className="space-y-2">
              <h2 className="text-lg font-semibold text-slate-900 dark:text-white">
                2. Informasi Log Teknis Hosting
              </h2>
              <p>
                Seperti situs web pada umumnya, penyedia infrastruktur hosting kami (Vercel) dapat mencatat log akses standar secara otomatis ketika Anda mengakses halaman saat terhubung ke internet, seperti alamat IP, jenis peramban, sistem operasi, halaman rujukan, dan stempel waktu. Data teknis ini digunakan semata-mata untuk menjaga keandalan jaringan, keamanan situs, serta mencegah penyalahgunaan layanan.
              </p>
            </section>

            <section className="space-y-2">
              <h2 className="text-lg font-semibold text-slate-900 dark:text-white">
                3. Cookie dan Kebijakan Google AdSense
              </h2>
              <p>
                Situs ini dapat menggunakan layanan periklanan pihak ketiga seperti <strong>Google AdSense</strong> untuk mendukung keberlangsungan operasional layanan gratis bagi pengguna.
              </p>
              <ul className="list-disc space-y-1.5 pl-5 text-sm text-slate-700 dark:text-slate-300">
                <li>
                  Google sebagai vendor pihak ketiga menggunakan cookie (termasuk cookie periklanan Google) untuk menayangkan iklan berdasarkan kunjungan Anda sebelumnya ke situs ini maupun situs lain di internet.
                </li>
                <li>
                  Penggunaan cookie periklanan memungkinkan Google dan mitranya menayangkan iklan yang relevan kepada pengguna sesuai minat dan riwayat kunjungan mereka.
                </li>
                <li>
                  Pengguna dapat memilih untuk menonaktifkan iklan yang dipersonalisasi kapan saja melalui halaman{' '}
                  <a
                    href="https://adssettings.google.com"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-medium text-[#2B4ACB] underline underline-offset-2 dark:text-[#5C7CFA]"
                  >
                    Pengaturan Iklan Google (adssettings.google.com)
                  </a>{' '}
                  atau mengelola preferensi cookie pihak ketiga melalui{' '}
                  <a
                    href="https://www.aboutads.info/choices/"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-medium text-[#2B4ACB] underline underline-offset-2 dark:text-[#5C7CFA]"
                  >
                    aboutads.info
                  </a>
                  .
                </li>
              </ul>
            </section>

            <section className="space-y-2">
              <h2 className="text-lg font-semibold text-slate-900 dark:text-white">
                4. Penghapusan Data & Kendali Pengguna
              </h2>
              <p>
                Anda memiliki kendali penuh atas seluruh data obrolan Anda. Melalui menu <strong>Riwayat</strong> di tab Beranda, Anda dapat menghapus setiap riwayat sesi sekaligus file salinan terkait secara permanen dari aplikasi. Selain itu, Anda dapat mengatur atau menghapus cookie melalui pengaturan peramban yang Anda gunakan.
              </p>
            </section>

            <section className="space-y-2">
              <h2 className="text-lg font-semibold text-slate-900 dark:text-white">
                5. Persetujuan & Kontak Kebijakan Privasi
              </h2>
              <p>
                Dengan mengakses dan menggunakan AI Lokal Pribadi, Anda menyetujui ketentuan Kebijakan Privasi ini. Jika Anda memiliki pertanyaan terkait privasi data atau penggunaan cookie, silakan hubungi kami di nomor <strong>{CONTACT_PHONE_DISPLAY}</strong> (batas pembalasan <strong>24 – 48 Jam</strong>) atau melalui halaman{' '}
                <button
                  type="button"
                  onClick={() => onSelectTab('hubungi')}
                  className="font-medium text-[#2B4ACB] underline underline-offset-2 dark:text-[#5C7CFA]"
                >
                  Hubungi Kami
                </button>
                .
              </p>
            </section>
          </div>
        </article>
      )}

      {tab === 'ketentuan' && (
        <article className="space-y-6">
          <header className="border-b border-slate-200/80 pb-5 dark:border-slate-800">
            <p className="text-xs font-medium text-[#2B4ACB] dark:text-[#5C7CFA]">
              Ketentuan Penggunaan & Penafian (Disclaimer)
            </p>
            <h1 className="mt-1.5 text-balance text-2xl font-bold tracking-tight text-slate-900 dark:text-white sm:text-3xl">
              Syarat & Ketentuan
            </h1>
            <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
              Terakhir diperbarui: 15 Desember 2026 · {SITE_URL}
            </p>
          </header>

          <div className="space-y-6 text-[15px] leading-relaxed text-slate-700 dark:text-slate-300">
            <section className="space-y-2">
              <h2 className="text-lg font-semibold text-slate-900 dark:text-white">
                1. Penerimaan Syarat Layanan
              </h2>
              <p>
                Dengan mengakses situs web atau aplikasi PWA <strong>AI Lokal Pribadi</strong>, Anda dianggap telah membaca, memahami, dan menyetujui seluruh Syarat & Ketentuan yang berlaku di halaman ini. Apabila Anda tidak menyetujui bagian mana pun, harap hentikan penggunaan layanan ini.
              </p>
            </section>

            <section className="space-y-2">
              <h2 className="text-lg font-semibold text-slate-900 dark:text-white">
                2. Penafian (Disclaimer) Hasil Jawaban AI Lokal
              </h2>
              <p>
                Seluruh respons yang dihasilkan oleh <strong>Mode Ringan Instan</strong> pada aplikasi ini ditujukan untuk bantuan produktivitas, ringkasan catatan, kalkulasi cepat, serta referensi umum secara offline. Hasil jawaban tidak dimaksudkan sebagai pengganti nasihat profesional di bidang medis, hukum, keuangan, maupun keputusan kritis lainnya. Pengguna bertanggung jawab memverifikasi ulang setiap informasi penting sebelum mengambil keputusan.
              </p>
            </section>

            <section className="space-y-2">
              <h2 className="text-lg font-semibold text-slate-900 dark:text-white">
                3. Penyimpanan File & Keamanan Perangkat
              </h2>
              <p>
                Fitur ekspor, impor, Auto-Save, dan penghapusan riwayat file (<code className="font-mono text-xs">.json</code>, <code className="font-mono text-xs">.aichat</code>, <code className="font-mono text-xs">.txt</code>) bekerja langsung pada penyimpanan perangkat Anda. Anda bertanggung jawab penuh menjaga salinan cadangan file penting Anda sebelum menekan konfirmasi hapus permanen.
              </p>
            </section>

            <section className="space-y-2">
              <h2 className="text-lg font-semibold text-slate-900 dark:text-white">
                4. Penggunaan yang Wajar & Hak Kekayaan Intelektual
              </h2>
              <p>
                Pengguna dilarang memanfaatkan layanan ini untuk tujuan yang melanggar hukum, menyebarkan perangkat lunak berbahaya, atau mengganggu ketersediaan situs. Seluruh tata letak, kode sumber aplikasi, dan materi asli pada AI Lokal Pribadi dilindungi oleh ketentuan hak cipta yang berlaku, kecuali pustaka sumber terbuka (open-source) sesuai lisensi masing-masing.
              </p>
            </section>

            <section className="space-y-2">
              <h2 className="text-lg font-semibold text-slate-900 dark:text-white">
                5. Perubahan Ketentuan & Kontak Resmi
              </h2>
              <p>
                Kami berhak memperbarui Syarat & Ketentuan ini sewaktu-waktu tanpa pemberitahuan sebelumnya guna menyesuaikan perkembangan fitur maupun regulasi. Pertanyaan lebih lanjut dapat dikirim melalui nomor layanan resmi <strong>{CONTACT_PHONE_DISPLAY}</strong> dengan batas waktu pembalasan <strong>24 – 48 Jam</strong>.
              </p>
            </section>
          </div>
        </article>
      )}

      {tab === 'hubungi' && (
        <article className="space-y-6">
          <header className="border-b border-slate-200/80 pb-5 dark:border-slate-800">
            <p className="text-xs font-medium text-[#2B4ACB] dark:text-[#5C7CFA]">
              Layanan Bantuan & Komunikasi Resmi
            </p>
            <h1 className="mt-1.5 text-balance text-2xl font-bold tracking-tight text-slate-900 dark:text-white sm:text-3xl">
              Hubungi Kami
            </h1>
            <p className="mt-2.5 text-[15px] leading-relaxed text-slate-600 dark:text-slate-400">
              Punya pertanyaan, laporan kendala teknis, masukan fitur, atau hal terkait kebijakan & Google AdSense? Hubungi pengelola AI Lokal Pribadi secara langsung melalui kontak resmi di bawah ini.
            </p>
          </header>

          {/* Informasi Nomor Telepon & SLA Balasan */}
          <section className="grid gap-4 sm:grid-cols-2">
            <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#161B22]">
              <div className="flex items-center gap-2 text-xs font-medium text-slate-500 dark:text-slate-400">
                <Phone className="h-4 w-4 text-[#2B4ACB] dark:text-[#5C7CFA]" />
                <span>Nomor Telepon / WhatsApp</span>
              </div>
              <p className="mt-2 font-mono text-xl font-bold tracking-tight text-slate-900 dark:text-white tabular-nums">
                {CONTACT_PHONE_DISPLAY}
              </p>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                Tersedia untuk panggilan telepon maupun pesan WhatsApp resmi pengelola AI Lokal Pribadi.
              </p>

              <div className="mt-4 flex flex-wrap gap-2">
                <a
                  href={CONTACT_PHONE_TEL}
                  className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-[#2B4ACB] px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#233DA8] dark:bg-[#3B5BDB] dark:hover:bg-[#2B4ACB]"
                >
                  <Phone className="h-3.5 w-3.5" />
                  <span>Telepon Sekarang</span>
                </a>
                <a
                  href={CONTACT_WHATSAPP_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-emerald-700"
                >
                  <MessageCircle className="h-3.5 w-3.5" />
                  <span>Chat WhatsApp</span>
                </a>
                <button
                  type="button"
                  onClick={() => void handleCopyPhone()}
                  className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:bg-[#0D1117] dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  {copiedPhone ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                      <span className="text-emerald-700 dark:text-emerald-400">Tersalin</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" />
                      <span>Salin Nomor</span>
                    </>
                  )}
                </button>
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#161B22]">
              <div className="flex items-center gap-2 text-xs font-medium text-slate-500 dark:text-slate-400">
                <Clock className="h-4 w-4 text-[#2B4ACB] dark:text-[#5C7CFA]" />
                <span>Batas Waktu Pembalasan</span>
              </div>
              <p className="mt-2 text-xl font-bold tracking-tight text-slate-900 dark:text-white">
                24 – 48 Jam
              </p>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                Setiap pesan atau telepon yang masuk akan ditinjau dan dibalas maksimal dalam waktu <strong>24 hingga 48 jam</strong> (mengikuti antrean pesan yang masuk).
              </p>

              <div className="mt-4 space-y-1.5 border-t border-slate-200/80 pt-3 text-xs text-slate-600 dark:border-slate-800 dark:text-slate-400">
                <div className="flex items-center gap-2">
                  <Globe className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                  <span className="truncate">{SITE_URL}</span>
                </div>
                <div className="flex items-center gap-2">
                  <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                  <span>Dukungan Mode Ringan Instan, PWA & File Chat</span>
                </div>
              </div>
            </div>
          </section>

          {/* Pesan Cepat ke WhatsApp */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 dark:border-slate-800 dark:bg-[#161B22]">
            <div className="flex items-center gap-2">
              <FileText className="h-4 w-4 text-[#2B4ACB] dark:text-[#5C7CFA]" />
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                Kirim Pesan Cepat ke {CONTACT_PHONE_DISPLAY}
              </h2>
            </div>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Isi formulir di bawah untuk langsung menyusun pesan WhatsApp ke nomor pengelola (balasan maksimal 24 – 48 Jam).
            </p>

            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="contact-name"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  Nama Anda
                </label>
                <input
                  id="contact-name"
                  type="text"
                  value={senderName}
                  onChange={(e) => setSenderName(e.target.value)}
                  placeholder="Contoh: Budi Santoso"
                  className="mt-1.5 w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900 focus:border-[#2B4ACB] focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-[#0D1117] dark:text-white dark:focus:border-[#5C7CFA] dark:focus:bg-[#0D1117]"
                />
              </div>

              <div>
                <label
                  htmlFor="contact-topic"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  Topik Pesan
                </label>
                <select
                  id="contact-topic"
                  value={topic}
                  onChange={(e) => setTopic(e.target.value)}
                  className="mt-1.5 w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900 focus:border-[#2B4ACB] focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-[#0D1117] dark:text-white dark:focus:border-[#5C7CFA] dark:focus:bg-[#0D1117]"
                >
                  <option value="Pertanyaan Umum">Pertanyaan Umum</option>
                  <option value="Bantuan Mode Ringan Instan & File Chat">Bantuan Mode Ringan Instan & File Chat</option>
                  <option value="Kebijakan Privasi & Google AdSense">Kebijakan Privasi & Google AdSense</option>
                  <option value="Laporan Bug & Saran Fitur">Laporan Bug & Saran Fitur</option>
                </select>
              </div>
            </div>

            <div className="mt-4">
              <label
                htmlFor="contact-message"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Isi Pesan
              </label>
              <textarea
                id="contact-message"
                rows={4}
                required
                value={messageBody}
                onChange={(e) => setMessageBody(e.target.value)}
                placeholder="Tuliskan pertanyaan atau keperluan Anda di sini..."
                className="mt-1.5 w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900 focus:border-[#2B4ACB] focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-[#0D1117] dark:text-white dark:focus:border-[#5C7CFA] dark:focus:bg-[#0D1117]"
              />
            </div>

            <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
              <span className="text-xs text-slate-500 dark:text-slate-400">
                Batas pembalasan resmi: <strong>24 – 48 Jam</strong>
              </span>
              {messageBody.trim() ? (
                <a
                  href={whatsappComposeUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-emerald-600 px-5 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-emerald-700"
                >
                  <MessageCircle className="h-4 w-4" />
                  <span>Kirim ke WhatsApp ({CONTACT_PHONE_DISPLAY})</span>
                </a>
              ) : (
                <span className="inline-flex min-h-[44px] cursor-not-allowed items-center gap-2 rounded-xl bg-emerald-600/50 px-5 py-2.5 text-xs font-semibold text-white">
                  <MessageCircle className="h-4 w-4" />
                  <span>Isi Pesan untuk Kirim WhatsApp</span>
                </span>
              )}
            </div>
          </div>
        </article>
      )}

      <SiteFooter onSelectTab={onSelectTab} />
    </div>
  );
};
