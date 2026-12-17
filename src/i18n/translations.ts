export type DeviceLanguage = 'id' | 'en';

export function detectDeviceLanguage(): DeviceLanguage {
  if (typeof navigator === 'undefined') return 'en';
  const candidates =
    Array.isArray(navigator.languages) && navigator.languages.length > 0
      ? navigator.languages
      : [navigator.language || 'en'];

  for (const raw of candidates) {
    const lower = String(raw || '').toLowerCase();
    if (lower.startsWith('id') || lower.startsWith('in')) {
      return 'id';
    }
    if (lower.startsWith('en')) {
      return 'en';
    }
  }
  return 'en';
}

export interface AppStrings {
  locale: string;
  brandTitle: string;
  pageTitle: string;
  metaDescription: string;
  engineDescription: string;
  starterPrompts: string[];
  header: {
    historyTitle: string;
    historyLabel: string;
    openFileTitle: string;
    openFileLabel: string;
    saveTitle: string;
    saveLabel: string;
    newChatTitle: string;
    newChatLabel: string;
    lightTheme: string;
    darkTheme: string;
    switchToLight: string;
    switchToDark: string;
  };
  install: {
    buttonHeader: string;
    buttonHeaderTitle: string;
    mobileBannerTitle: string;
    mobileBannerSubtitle: string;
    mobileButton: string;
    modalTitle: string;
    modalSubtitle: string;
    closeGuideAria: string;
    safariTitle: string;
    safariSteps: [string, string, string];
    firefoxTitle: string;
    firefoxSteps: [string, string];
    gotIt: string;
  };
  metadata: {
    activeFile: string;
    autoSaveActive: string;
    offlineMode: string;
    statusReady: string;
    statusDownloading: (pct: number) => string;
    statusLoading: string;
    statusChecking: string;
    statusError: string;
    statusCanDownload: string;
    statusInactive: string;
  };
  activation: {
    downloadAndActivate: (size: string) => string;
    lowRamWarning: (gb: number | null) => string;
    checkingCache: string;
    readyToDownload: (size: string) => string;
    loadingFromCache: (pct?: number) => string;
    downloadingModel: (pct: number, loaded: string, total: string) => string;
    downloadingFile: (file: string, pct: number) => string;
    initializingRuntime: string;
    preparingPipeline: string;
    readyOffline: string;
    failedToLoad: string;
    offlineNotCachedError: (size: string) => string;
    failedWithMessage: (msg: string) => string;
    activatedNotice: string;
    activateFirstNotice: (size: string) => string;
    activateFailed: string;
  };
  hero: {
    title: string;
    subtitleBefore: string;
    subtitleMiddle: string;
    subtitleAfter: string;
    openFileBtn: string;
    historyBtn: (count: number) => string;
    promptsReady: string;
    promptsDisabled: string;
  };
  chat: {
    thinkingToggleLabel: string;
    thinkingOnTitle: string;
    thinkingOffTitle: string;
    thinkingOnBadge: string;
    thinkingOffBadge: string;
    thinkingInProgress: string;
    thinkingDone: string;
    thinkingStreamHint: string;
    showThinking: string;
    hideThinking: string;
    generatingPlaceholder: string;
    composerPlaceholderReady: (thinkingOn: boolean) => string;
    composerPlaceholderLocked: (size: string) => string;
    composerAria: string;
    stopAria: string;
    stopLabel: string;
    sendAria: string;
    sendLabel: string;
    copy: string;
    copied: string;
    codeFallback: string;
    secondsUnit: string;
    stoppedByUser: string;
    canceledText: string;
    unableToProcess: (err: string) => string;
    genericError: string;
    emptyOutputError: string;
    notActiveError: (size: string) => string;
  };
  dragDrop: {
    title: string;
    subtitle: string;
  };
  notices: {
    newSession: string;
    autoSaveFailed: string;
    autoSaveLinked: (name: string) => string;
    autoSaveRestricted: string;
    autoSaveDisconnected: string;
    fileSavedDirect: (name: string) => string;
    fileDownloaded: (name: string) => string;
    restoredFile: (count: number, name: string) => string;
    unrecognizedFile: string;
    pwaLauncherError: string;
    openedHistory: (name: string, count: number) => string;
    deletedWithPhysical: (name: string, files: string) => string;
    deletedWithBrowserNote: (name: string, files: string) => string;
    deletedHistoryOnly: (name: string) => string;
  };
  historySheet: {
    title: string;
    subtitle: (count: number) => string;
    closeAria: string;
    emptyTitle: string;
    emptySubtitle: string;
    currentlyOpen: string;
    emptyConversation: string;
    messagesCount: (count: number) => string;
    savedFilesCount: (count: number) => string;
    deleteBtn: string;
    deleteAria: (name: string) => string;
    confirmTitle: string;
    confirmBody: (name: string, count: number) => string;
    linkedFilesHeader: string;
    deletePhysical: string;
    removeFromApp: string;
    cancel: string;
    deleting: string;
    confirmDeleteBtn: string;
  };
  saveSheet: {
    title: string;
    subtitle: (count: number) => string;
    closeAria: string;
    filenameLabel: string;
    filenamePlaceholder: string;
    autoSaveTitle: string;
    autoSaveSupportedDesc: string;
    autoSaveUnsupportedDesc: string;
    autoSaveActiveFor: string;
    disconnect: string;
    linkAutoSaveBtn: string;
    downloadSectionLabel: string;
    saveJson: string;
    saveAichat: string;
    saveTxt: string;
  };
  fileUtils: {
    defaultBaseName: string;
    defaultNewFilename: string;
    defaultRestoredTitle: string;
    txtHeader: string;
    txtFileLabel: string;
    txtExportedLabel: string;
    txtTotalMessagesLabel: string;
    speakerUser: string;
    speakerAssistantPrefix: string;
    restoredLabel: string;
    fsUnsupported: string;
    txtPickerDesc: string;
    jsonPickerDesc: string;
    allPickerDesc: string;
    noReadableMessages: string;
  };
  errorBoundary: {
    fallbackError: string;
    syncIssue: (op: string, err: string) => string;
    title: string;
    reloadBtn: string;
  };
}

const STRINGS: Record<DeviceLanguage, AppStrings> = {
  id: {
    locale: 'id-ID',
    brandTitle: 'AI Lokal',
    pageTitle: 'AI Lokal Pribadi — Qwen 3 0.6B (WASM)',
    metaDescription:
      'Asisten AI offline pribadi berbasis Qwen 3 0.6B (WASM) dengan fitur Thinking Mode, berjalan lokal di HP dan Laptop dengan penyimpanan chat langsung ke file perangkat.',
    engineDescription:
      'Model Qwen 3 0.6B terkuantisasi (q4, ~393 MB) berjalan penuh di CPU browser melalui WebAssembly (WASM) dengan dukungan Thinking Mode tanpa mengirim obrolan ke server mana pun.',
    starterPrompts: [
      'Jelaskan secara singkat cara kerja fotosintesis dengan bahasa yang mudah dipahami.',
      'Berikan 5 ide menu sarapan sehat yang praktis dan hemat biaya.',
      'Bantu buatkan draf pesan sopan untuk menjadwalkan ulang rapat besok pagi.',
    ],
    header: {
      historyTitle: 'Riwayat Pesan & Hapus',
      historyLabel: 'Riwayat',
      openFileTitle: 'Buka & Lanjutkan File Chat (.json, .aichat, .txt)',
      openFileLabel: 'Buka File',
      saveTitle: 'Simpan Chat ke File Perangkat',
      saveLabel: 'Simpan',
      newChatTitle: 'Mulai Chat Baru',
      newChatLabel: 'Baru',
      lightTheme: 'Tema Terang',
      darkTheme: 'Tema Gelap',
      switchToLight: 'Aktifkan tema terang',
      switchToDark: 'Aktifkan tema gelap',
    },
    install: {
      buttonHeader: 'Instal Aplikasi',
      buttonHeaderTitle: 'Instal Aplikasi PWA ke HP atau Laptop',
      mobileBannerTitle: 'Instal Aplikasi AI Lokal',
      mobileBannerSubtitle: 'Pakai offline langsung dari layar utama',
      mobileButton: 'Instal',
      modalTitle: 'Instal AI Lokal ke Perangkat',
      modalSubtitle: 'Berjalan mandiri seperti aplikasi asli & siap offline total',
      closeGuideAria: 'Tutup panduan instalasi',
      safariTitle: 'Panduan Safari (iPhone / iPad)',
      safariSteps: [
        'Ketuk tombol Bagikan (Share) di bilah Safari.',
        'Gulir ke bawah dan pilih Tambahkan ke Layar Utama (Add to Home Screen).',
        'Ketuk Tambah (Add) untuk memasang aplikasi.',
      ],
      firefoxTitle: 'Panduan Mozilla Firefox Android',
      firefoxSteps: [
        'Ketuk ikon menu titik tiga (⋮) di bilah browser Firefox.',
        'Pilih Instal atau Tambahkan ke Layar Beranda.',
      ],
      gotIt: 'Mengerti',
    },
    metadata: {
      activeFile: 'File Aktif',
      autoSaveActive: 'Auto-Save Aktif',
      offlineMode: 'Mode Offline',
      statusReady: 'Qwen 3 0.6B Siap Offline',
      statusDownloading: (pct) => `Mengunduh (${pct}%)`,
      statusLoading: 'Memuat Model...',
      statusChecking: 'Memeriksa Cache...',
      statusError: 'Gagal Memuat',
      statusCanDownload: 'Siap Diunduh',
      statusInactive: 'Belum Aktif',
    },
    activation: {
      downloadAndActivate: (size) => `Unduh & Aktifkan Qwen 3 (${size})`,
      lowRamWarning: (gb) =>
        `Catatan perangkat: RAM terdeteksi di bawah 4 GB${gb ? ` (${gb} GB)` : ''}. Pemuatan dan jawaban model mungkin sedikit lebih lambat.`,
      checkingCache: 'Memeriksa cache model Qwen 3 0.6B di browser...',
      readyToDownload: (size) => `Menunggu konfirmasi unduhan (${size})`,
      loadingFromCache: (pct) =>
        typeof pct === 'number'
          ? `Memuat Qwen 3 0.6B (WASM) dari cache (${pct}%)...`
          : 'Memuat Qwen 3 0.6B (WASM) dari cache browser...',
      downloadingModel: (pct, loaded, total) =>
        `Mengunduh Qwen 3 0.6B (WASM): ${pct}% (${loaded} / ${total})`,
      downloadingFile: (file, pct) => `Mengunduh ${file}: ${pct}%`,
      initializingRuntime: 'Menginisialisasi runtime WebAssembly Qwen 3...',
      preparingPipeline: 'Menyiapkan pipeline Qwen 3 0.6B...',
      readyOffline: 'Qwen 3 0.6B (WASM) Siap Offline',
      failedToLoad: 'Gagal memuat model',
      offlineNotCachedError: (size) =>
        `Perangkat sedang offline dan file model Qwen 3 0.6B (WASM) belum tersimpan di cache browser. Sambungkan internet sekali untuk mengunduh (${size}).`,
      failedWithMessage: (msg) => `Gagal memuat Qwen 3 0.6B (WASM): ${msg}`,
      activatedNotice:
        'Qwen 3 0.6B (WASM) aktif dan tersimpan di cache browser. Kunjungan berikutnya otomatis siap offline.',
      activateFirstNotice: (size) =>
        `Silakan klik tombol "Unduh & Aktifkan Qwen 3 (${size})" terlebih dahulu sebelum mulai chat.`,
      activateFailed: 'Gagal mengaktifkan Qwen 3 0.6B (WASM).',
    },
    hero: {
      title: 'AI Lokal Pribadi di Perangkat Anda',
      subtitleBefore: 'Ditenagai ',
      subtitleMiddle:
        ' dengan fitur Thinking Mode yang berjalan langsung di CPU HP maupun Laptop via WebAssembly tanpa mengirim obrolan ke server mana pun. Simpan percakapan ke file ',
      subtitleAfter: ' untuk dibuka dan dilanjutkan kapan saja.',
      openFileBtn: 'Buka & Lanjutkan File Chat',
      historyBtn: (count) => `Riwayat Pesan (${count})`,
      promptsReady: 'Coba mulai percakapan dengan Qwen 3 0.6B',
      promptsDisabled: 'Contoh percakapan (aktif setelah Qwen 3 selesai diunduh)',
    },
    chat: {
      thinkingToggleLabel: 'Thinking Mode',
      thinkingOnTitle: 'Thinking Mode aktif — model berpikir langkah demi langkah sebelum menjawab',
      thinkingOffTitle: 'Thinking Mode nonaktif — model langsung menjawab cepat',
      thinkingOnBadge: 'Thinking Aktif',
      thinkingOffBadge: 'Thinking Mati',
      thinkingInProgress: 'Sedang berpikir...',
      thinkingDone: 'Proses berpikir',
      thinkingStreamHint: 'Menyusun pemikiran kata demi kata...',
      showThinking: 'Lihat proses berpikir',
      hideThinking: 'Sembunyikan proses berpikir',
      generatingPlaceholder: 'Qwen 3 0.6B sedang menyusun jawaban...',
      composerPlaceholderReady: (thinkingOn) =>
        thinkingOn
          ? 'Ketik pesan untuk Qwen 3 (Thinking Mode aktif)... (Enter kirim · Shift+Enter baris baru)'
          : 'Ketik pesan untuk Qwen 3 (Mode cepat)... (Enter kirim · Shift+Enter baris baru)',
      composerPlaceholderLocked: (size) =>
        `Aktifkan Qwen 3 0.6B WASM (${size}) terlebih dahulu di atas...`,
      composerAria: 'Pesan untuk AI Lokal',
      stopAria: 'Hentikan jawaban',
      stopLabel: 'Stop',
      sendAria: 'Kirim pesan',
      sendLabel: 'Kirim',
      copy: 'Salin',
      copied: 'Tersalin',
      codeFallback: 'kode',
      secondsUnit: 'dtk',
      stoppedByUser: '_(Dihentikan oleh pengguna)_',
      canceledText: 'Pembuatan jawaban dibatalkan.',
      unableToProcess: (err) => `Tidak dapat memproses pesan saat ini: ${err}`,
      genericError: 'Terjadi kendala saat memproses jawaban Qwen 3 0.6B.',
      emptyOutputError: 'Model tidak menghasilkan teks balasan. Silakan coba kirim ulang pertanyaan.',
      notActiveError: (size) =>
        `Qwen 3 0.6B (WASM) belum aktif. Klik tombol "Unduh & Aktifkan Qwen 3 (${size})" terlebih dahulu.`,
    },
    dragDrop: {
      title: 'Lepaskan file chat (.json, .aichat, .txt) di sini',
      subtitle: 'Riwayat dan konteks akan langsung dimuat untuk dilanjutkan',
    },
    notices: {
      newSession: 'Sesi obrolan baru dimulai.',
      autoSaveFailed: 'Gagal menulis otomatis ke file. Gunakan tombol Simpan untuk mengunduh cadangan.',
      autoSaveLinked: (name) => `Auto-Save real-time terhubung ke "${name}".`,
      autoSaveRestricted:
        'Mode Auto-Save langsung dibatasi oleh browser ini. Gunakan tombol Simpan .JSON/.AICHAT/.TXT.',
      autoSaveDisconnected: 'Mode Auto-Save file diputuskan.',
      fileSavedDirect: (name) =>
        `File "${name}" tersimpan langsung ke perangkat dan tertaut dengan riwayat ini.`,
      fileDownloaded: (name) => `File "${name}" berhasil diunduh.`,
      restoredFile: (count, name) =>
        `Memulihkan ${count} pesan dari "${name}". Konteks siap dilanjutkan secara offline.`,
      unrecognizedFile: 'Format file tidak dikenali.',
      pwaLauncherError: 'Tidak dapat membuka file dari peluncur PWA.',
      openedHistory: (name, count) => `Membuka riwayat "${name}" (${count} pesan).`,
      deletedWithPhysical: (name, files) =>
        `Riwayat "${name}" dan file fisik (${files}) berhasil dihapus selamanya.`,
      deletedWithBrowserNote: (name, files) =>
        `Riwayat "${name}" dan salinan file di aplikasi (${files}) telah dihapus selamanya. Jika masih ada salinan di folder Downloads browser, hapus manual dari File Manager.`,
      deletedHistoryOnly: (name) => `Riwayat "${name}" berhasil dihapus selamanya.`,
    },
    historySheet: {
      title: 'Riwayat Pesan Tersimpan',
      subtitle: (count) => `${count} sesi percakapan tersimpan lokal di perangkat`,
      closeAria: 'Tutup riwayat pesan',
      emptyTitle: 'Belum ada riwayat pesan',
      emptySubtitle: 'Setiap obrolan yang Anda mulai atau buka dari file akan muncul di sini.',
      currentlyOpen: '· Sedang Dibuka',
      emptyConversation: 'Percakapan kosong',
      messagesCount: (count) => `${count} pesan`,
      savedFilesCount: (count) => `${count} file tersimpan`,
      deleteBtn: 'Hapus',
      deleteAria: (name) => `Hapus riwayat ${name}`,
      confirmTitle: 'Konfirmasi Hapus Selamanya',
      confirmBody: (name, count) =>
        `Riwayat pesan ${name} (${count} pesan) akan dihapus selamanya dan tidak bisa dikembalikan.`,
      linkedFilesHeader: 'File dari chat ini yang juga ikut dihapus:',
      deletePhysical: 'Hapus file fisik',
      removeFromApp: 'Hapus dari aplikasi',
      cancel: 'Batal',
      deleting: 'Menghapus...',
      confirmDeleteBtn: 'Konfirmasi Hapus Selamanya',
    },
    saveSheet: {
      title: 'Simpan Chat ke File Perangkat',
      subtitle: (count) => `${count} pesan siap disimpan ke penyimpanan lokal`,
      closeAria: 'Tutup dialog simpan file',
      filenameLabel: 'Nama File Percakapan',
      filenamePlaceholder: 'obrolan-pribadi.json',
      autoSaveTitle: 'Mode Auto-Save Real-Time',
      autoSaveSupportedDesc:
        'Pilih lokasi file di File Manager sekali saja. Setiap pesan baru tertulis otomatis ke file fisik (.json) dan dapat ikut terhapus permanen saat riwayat dihapus.',
      autoSaveUnsupportedDesc:
        'Browser ini (Firefox / Safari) tidak mendukung penulisan langsung File System Access API. Gunakan tombol unduh universal di bawah.',
      autoSaveActiveFor: 'Auto-Save aktif ke',
      disconnect: 'Putuskan',
      linkAutoSaveBtn: 'Hubungkan File Auto-Save (.json)',
      downloadSectionLabel: 'Simpan / Unduh File Chat (Terhubung dengan Riwayat)',
      saveJson: 'Simpan .JSON',
      saveAichat: 'Simpan .AICHAT',
      saveTxt: 'Simpan .TXT',
    },
    fileUtils: {
      defaultBaseName: 'obrolan-lokal',
      defaultNewFilename: 'obrolan-baru.json',
      defaultRestoredTitle: 'obrolan-pulihan',
      txtHeader: 'AI LOKAL PRIBADI — ARSIP PERCAKAPAN',
      txtFileLabel: 'File',
      txtExportedLabel: 'Diekspor',
      txtTotalMessagesLabel: 'Total Pesan',
      speakerUser: 'Anda',
      speakerAssistantPrefix: 'AI Lokal',
      restoredLabel: 'Dipulihkan dari File',
      fsUnsupported: 'Browser tidak mendukung File System Access API',
      txtPickerDesc: 'Transkrip Chat Teks (.txt)',
      jsonPickerDesc: 'File Chat AI Lokal (.json, .aichat)',
      allPickerDesc: 'File Chat AI Lokal (.json, .aichat, .txt)',
      noReadableMessages: 'File tidak berisi pesan percakapan yang dapat dibaca.',
    },
    errorBoundary: {
      fallbackError: 'Terjadi kesalahan pada aplikasi.',
      syncIssue: (op, err) => `Kendala sinkronisasi data (${op}): ${err}`,
      title: 'Terjadi Gangguan Sementara',
      reloadBtn: 'Muat Ulang Tampilan',
    },
  },
  en: {
    locale: 'en-US',
    brandTitle: 'Local AI',
    pageTitle: 'Local Private AI — Qwen 3 0.6B (WASM)',
    metaDescription:
      'Private offline AI assistant powered by Qwen 3 0.6B (WASM) with Thinking Mode on phone and laptop with direct local file chat storage (.json, .aichat, .txt) and PWA.',
    engineDescription:
      'Quantized Qwen 3 0.6B (q4, ~393 MB) runs directly in your browser CPU via WebAssembly (WASM) with Thinking Mode support without sending chats to any server.',
    starterPrompts: [
      'Explain briefly how photosynthesis works in simple terms.',
      'Suggest 5 healthy, quick, and budget-friendly breakfast ideas.',
      'Help draft a polite email to reschedule tomorrow morning’s meeting.',
    ],
    header: {
      historyTitle: 'Saved Chat History & Delete',
      historyLabel: 'History',
      openFileTitle: 'Open & Continue Chat File (.json, .aichat, .txt)',
      openFileLabel: 'Open File',
      saveTitle: 'Save Chat to Device File',
      saveLabel: 'Save',
      newChatTitle: 'Start New Chat',
      newChatLabel: 'New',
      lightTheme: 'Light Theme',
      darkTheme: 'Dark Theme',
      switchToLight: 'Switch to light theme',
      switchToDark: 'Switch to dark theme',
    },
    install: {
      buttonHeader: 'Install App',
      buttonHeaderTitle: 'Install PWA App to Phone or Laptop',
      mobileBannerTitle: 'Install Local AI App',
      mobileBannerSubtitle: 'Use offline from your home screen',
      mobileButton: 'Install',
      modalTitle: 'Install Local AI on Your Device',
      modalSubtitle: 'Runs standalone like a native app & ready for full offline use',
      closeGuideAria: 'Close installation guide',
      safariTitle: 'Safari Guide (iPhone / iPad)',
      safariSteps: [
        'Tap the Share button in the Safari toolbar.',
        'Scroll down and choose Add to Home Screen.',
        'Tap Add to install the app.',
      ],
      firefoxTitle: 'Mozilla Firefox Android Guide',
      firefoxSteps: [
        'Tap the three-dot menu (⋮) icon in the Firefox toolbar.',
        'Select Install or Add to Home Screen.',
      ],
      gotIt: 'Got It',
    },
    metadata: {
      activeFile: 'Active File',
      autoSaveActive: 'Auto-Save Active',
      offlineMode: 'Offline Mode',
      statusReady: 'Qwen 3 0.6B Ready Offline',
      statusDownloading: (pct) => `Downloading (${pct}%)`,
      statusLoading: 'Loading Model...',
      statusChecking: 'Checking Cache...',
      statusError: 'Load Failed',
      statusCanDownload: 'Ready to Download',
      statusInactive: 'Not Active',
    },
    activation: {
      downloadAndActivate: (size) => `Download & Activate Qwen 3 (${size})`,
      lowRamWarning: (gb) =>
        `Device note: Detected RAM is under 4 GB${gb ? ` (${gb} GB)` : ''}. Model loading and responses may feel slower.`,
      checkingCache: 'Checking Qwen 3 0.6B cache in browser...',
      readyToDownload: (size) => `Ready to download (${size})`,
      loadingFromCache: (pct) =>
        typeof pct === 'number'
          ? `Loading Qwen 3 0.6B (WASM) from cache (${pct}%)...`
          : 'Loading Qwen 3 0.6B (WASM) from browser cache...',
      downloadingModel: (pct, loaded, total) =>
        `Downloading Qwen 3 0.6B (WASM): ${pct}% (${loaded} / ${total})`,
      downloadingFile: (file, pct) => `Downloading ${file}: ${pct}%`,
      initializingRuntime: 'Initializing Qwen 3 WebAssembly runtime...',
      preparingPipeline: 'Preparing Qwen 3 0.6B pipeline...',
      readyOffline: 'Qwen 3 0.6B (WASM) Ready Offline',
      failedToLoad: 'Failed to Load Model',
      offlineNotCachedError: (size) =>
        `Your device is offline and Qwen 3 0.6B (WASM) model files are not yet cached in this browser. Connect to the internet once to download (${size}).`,
      failedWithMessage: (msg) => `Failed to load Qwen 3 0.6B (WASM): ${msg}`,
      activatedNotice:
        'Qwen 3 0.6B (WASM) is active and cached in your browser. Future visits will automatically load offline.',
      activateFirstNotice: (size) =>
        `Please click "Download & Activate Qwen 3 (${size})" before starting a chat.`,
      activateFailed: 'Failed to activate Qwen 3 0.6B (WASM).',
    },
    hero: {
      title: 'Private Local AI on Your Device',
      subtitleBefore: 'Powered by ',
      subtitleMiddle:
        ' with Thinking Mode, running locally in your browser CPU via WebAssembly on phone or laptop without sending chats to any server. Save conversations to ',
      subtitleAfter: ' files to reopen and continue anytime.',
      openFileBtn: 'Open & Continue Chat File',
      historyBtn: (count) => `Chat History (${count})`,
      promptsReady: 'Try starting a conversation with Qwen 3 0.6B',
      promptsDisabled: 'Example prompts (enabled once Qwen 3 finishes downloading)',
    },
    chat: {
      thinkingToggleLabel: 'Thinking Mode',
      thinkingOnTitle: 'Thinking Mode ON — model reasons step by step before answering',
      thinkingOffTitle: 'Thinking Mode OFF — model answers directly and faster',
      thinkingOnBadge: 'Thinking On',
      thinkingOffBadge: 'Thinking Off',
      thinkingInProgress: 'Thinking...',
      thinkingDone: 'Thought process',
      thinkingStreamHint: 'Reasoning word by word...',
      showThinking: 'Show thinking',
      hideThinking: 'Hide thinking',
      generatingPlaceholder: 'Qwen 3 0.6B is generating a response...',
      composerPlaceholderReady: (thinkingOn) =>
        thinkingOn
          ? 'Message Qwen 3 (Thinking Mode on)... (Enter to send · Shift+Enter for new line)'
          : 'Message Qwen 3 (Fast mode)... (Enter to send · Shift+Enter for new line)',
      composerPlaceholderLocked: (size) =>
        `Activate Qwen 3 0.6B WASM (${size}) above first...`,
      composerAria: 'Message for Local AI',
      stopAria: 'Stop response',
      stopLabel: 'Stop',
      sendAria: 'Send message',
      sendLabel: 'Send',
      copy: 'Copy',
      copied: 'Copied',
      codeFallback: 'code',
      secondsUnit: 's',
      stoppedByUser: '_(Stopped by user)_',
      canceledText: 'Response generation was canceled.',
      unableToProcess: (err) => `Unable to process message right now: ${err}`,
      genericError: 'An error occurred while generating a response with Qwen 3 0.6B.',
      emptyOutputError: 'The model did not produce any output. Please try rephrasing your question.',
      notActiveError: (size) =>
        `Qwen 3 0.6B (WASM) is not active yet. Click "Download & Activate Qwen 3 (${size})" first.`,
    },
    dragDrop: {
      title: 'Drop your chat file (.json, .aichat, .txt) here',
      subtitle: 'History and context will load immediately so you can continue chatting',
    },
    notices: {
      newSession: 'Started a new conversation.',
      autoSaveFailed: 'Auto-Save failed to write to the file. Use the Save button to download a backup.',
      autoSaveLinked: (name) => `Real-time Auto-Save linked to "${name}".`,
      autoSaveRestricted:
        'Direct Auto-Save is restricted in this browser context. Use the Save .JSON/.AICHAT/.TXT buttons instead.',
      autoSaveDisconnected: 'File Auto-Save mode disconnected.',
      fileSavedDirect: (name) =>
        `Saved "${name}" directly to your device and linked it to this history.`,
      fileDownloaded: (name) => `Downloaded "${name}".`,
      restoredFile: (count, name) =>
        `Restored ${count} messages from "${name}". Ready to continue offline.`,
      unrecognizedFile: 'Unrecognized file format.',
      pwaLauncherError: 'Unable to open file from PWA launcher.',
      openedHistory: (name, count) =>
        `Opened history "${name}" (${count} ${count === 1 ? 'message' : 'messages'}).`,
      deletedWithPhysical: (name, files) =>
        `History "${name}" and physical files (${files}) were permanently deleted.`,
      deletedWithBrowserNote: (name, files) =>
        `History "${name}" and in-app file copies (${files}) were permanently deleted. If copies remain in your browser Downloads folder, remove them manually in your File Manager.`,
      deletedHistoryOnly: (name) => `History "${name}" was permanently deleted.`,
    },
    historySheet: {
      title: 'Saved Chat History',
      subtitle: (count) =>
        `${count} conversation ${count === 1 ? 'session' : 'sessions'} stored locally on this device`,
      closeAria: 'Close chat history',
      emptyTitle: 'No chat history yet',
      emptySubtitle: 'Any conversation you start or open from a file will appear here.',
      currentlyOpen: '· Currently Open',
      emptyConversation: 'Empty conversation',
      messagesCount: (count) => `${count} ${count === 1 ? 'message' : 'messages'}`,
      savedFilesCount: (count) => `${count} saved ${count === 1 ? 'file' : 'files'}`,
      deleteBtn: 'Delete',
      deleteAria: (name) => `Delete history ${name}`,
      confirmTitle: 'Confirm Permanent Deletion',
      confirmBody: (name, count) =>
        `Chat history ${name} (${count} ${count === 1 ? 'message' : 'messages'}) will be permanently deleted and cannot be recovered.`,
      linkedFilesHeader: 'Linked files from this chat that will also be deleted:',
      deletePhysical: 'Delete physical file',
      removeFromApp: 'Remove from app',
      cancel: 'Cancel',
      deleting: 'Deleting...',
      confirmDeleteBtn: 'Confirm Permanent Deletion',
    },
    saveSheet: {
      title: 'Save Chat to Device File',
      subtitle: (count) =>
        `${count} ${count === 1 ? 'message' : 'messages'} ready to save to local storage`,
      closeAria: 'Close save dialog',
      filenameLabel: 'Conversation Filename',
      filenamePlaceholder: 'private-chat.json',
      autoSaveTitle: 'Real-Time Auto-Save Mode',
      autoSaveSupportedDesc:
        'Pick a file location in your File Manager once. Every new message writes directly to that physical (.json) file and can also be permanently deleted when removing history.',
      autoSaveUnsupportedDesc:
        'This browser (Firefox / Safari) does not support direct File System Access API writing. Use the universal download buttons below.',
      autoSaveActiveFor: 'Auto-Save active for',
      disconnect: 'Disconnect',
      linkAutoSaveBtn: 'Link Auto-Save File (.json)',
      downloadSectionLabel: 'Save / Download Chat File (Linked to History)',
      saveJson: 'Save .JSON',
      saveAichat: 'Save .AICHAT',
      saveTxt: 'Save .TXT',
    },
    fileUtils: {
      defaultBaseName: 'local-chat',
      defaultNewFilename: 'new-chat.json',
      defaultRestoredTitle: 'restored-chat',
      txtHeader: 'LOCAL PRIVATE AI — CONVERSATION ARCHIVE',
      txtFileLabel: 'File',
      txtExportedLabel: 'Exported',
      txtTotalMessagesLabel: 'Total Messages',
      speakerUser: 'You',
      speakerAssistantPrefix: 'Local AI',
      restoredLabel: 'Restored from File',
      fsUnsupported: 'This browser does not support the File System Access API',
      txtPickerDesc: 'Text Chat Transcript (.txt)',
      jsonPickerDesc: 'Local AI Chat File (.json, .aichat)',
      allPickerDesc: 'Local AI Chat File (.json, .aichat, .txt)',
      noReadableMessages: 'This file does not contain any readable chat messages.',
    },
    errorBoundary: {
      fallbackError: 'An unexpected error occurred in the application.',
      syncIssue: (op, err) => `Data sync issue (${op}): ${err}`,
      title: 'Temporary Issue Occurred',
      reloadBtn: 'Reload View',
    },
  },
};

export function getAppStrings(lang: DeviceLanguage = detectDeviceLanguage()): AppStrings {
  return STRINGS[lang];
}
