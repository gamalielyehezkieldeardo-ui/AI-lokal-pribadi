import { useEffect, useState } from 'react';
import { registerSW } from 'virtual:pwa-register';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

export function usePWAInstall() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState(false);
  const [isIOSSafari, setIsIOSSafari] = useState(false);
  const [isFirefoxAndroid, setIsFirefoxAndroid] = useState(false);
  const [supportsSW, setSupportsSW] = useState(false);

  useEffect(() => {
    const checkStandalone = () => {
      const standaloneMatch =
        window.matchMedia('(display-mode: standalone)').matches ||
        window.matchMedia('(display-mode: minimal-ui)').matches ||
        window.matchMedia('(display-mode: fullscreen)').matches ||
        window.matchMedia('(display-mode: window-controls-overlay)').matches ||
        (window.navigator as unknown as { standalone?: boolean }).standalone === true ||
        document.referrer.startsWith('android-app://');
      setIsInstalled(standaloneMatch);
    };

    checkStandalone();

    const hasSW = typeof navigator !== 'undefined' && 'serviceWorker' in navigator && window.isSecureContext;
    setSupportsSW(hasSW);

    const ua = window.navigator.userAgent.toLowerCase();
    const isIOSDevice =
      /iphone|ipad|ipod/.test(ua) ||
      (window.navigator.platform === 'MacIntel' && window.navigator.maxTouchPoints > 1);
    const isSafariEngine =
      /safari/.test(ua) &&
      !/chrome|crios|fxios|edgios|opios|android|samsungbrowser/.test(ua);

    setIsIOSSafari(isIOSDevice && isSafariEngine);
    setIsFirefoxAndroid(/firefox/.test(ua) && /android/.test(ua));

    const mediaQuery = window.matchMedia('(display-mode: standalone)');
    const handleDisplayChange = () => checkStandalone();
    mediaQuery.addEventListener?.('change', handleDisplayChange);

    const handleBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };

    const handleAppInstalled = () => {
      setIsInstalled(true);
      setDeferredPrompt(null);
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    window.addEventListener('appinstalled', handleAppInstalled);

    return () => {
      mediaQuery.removeEventListener?.('change', handleDisplayChange);
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
      window.removeEventListener('appinstalled', handleAppInstalled);
    };
  }, []);

  const install = async (): Promise<boolean> => {
    if (!deferredPrompt) return false;
    await deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    if (outcome === 'accepted') {
      setIsInstalled(true);
      setDeferredPrompt(null);
      return true;
    }
    return false;
  };

  const isInstallable = !!deferredPrompt;
  const canShowInstall =
    !isInstalled &&
    supportsSW &&
    (isInstallable || isIOSSafari || isFirefoxAndroid);

  return {
    canShowInstall,
    isInstallable,
    isInstalled,
    isIOSSafari,
    isFirefoxAndroid,
    install,
  };
}

export function useOnlineStatus(): boolean {
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  return isOnline;
}

declare const __APP_BUILD_ID__: string;

const CURRENT_SW_CACHE_NAME = 'ai-lokal-pribadi-v12-hybrid';
const MODEL_WEIGHT_CACHE_NAME = 'transformers-cache';

async function cleanupObsoleteCaches(): Promise<void> {
  if (typeof caches === 'undefined') return;
  try {
    const keys = await caches.keys();
    await Promise.all(
      keys
        .filter((key) => key !== CURRENT_SW_CACHE_NAME && key !== MODEL_WEIGHT_CACHE_NAME)
        .map((key) => caches.delete(key))
    );
  } catch {
    // Ignore cache cleanup errors
  }
}

export function useServiceWorkerOfflineReady() {
  const [swReady, setSwReady] = useState(false);

  useEffect(() => {
    void cleanupObsoleteCaches();
    if (!('serviceWorker' in navigator)) return;

    // Attach build ID so every production build updates the precache manifest hash in sw.js
    document.documentElement.dataset.appBuild =
      typeof __APP_BUILD_ID__ !== 'undefined' ? __APP_BUILD_ID__ : 'dev';

    if (import.meta.env.DEV) {
      const hadDevController = Boolean(navigator.serviceWorker.controller);
      void navigator.serviceWorker
        .getRegistrations()
        .then(async (registrations) => {
          if (registrations.length === 0) return;
          await Promise.all(registrations.map((reg) => reg.unregister()));
          if (hadDevController && !sessionStorage.getItem('ai_lokal_dev_sw_unregistered')) {
            sessionStorage.setItem('ai_lokal_dev_sw_unregistered', '1');
            window.location.reload();
          }
        })
        .catch(() => {
          // Ignore unregister errors
        });
      return;
    }

    const hadController = Boolean(navigator.serviceWorker.controller);
    let swRegistration: ServiceWorkerRegistration | undefined;
    let isReloading = false;

    const triggerUpdateCheck = () => {
      if (!navigator.onLine || !swRegistration) return;
      void swRegistration
        .update()
        .then(() => {
          if (swRegistration?.waiting) {
            swRegistration.waiting.postMessage({ type: 'SKIP_WAITING' });
          }
        })
        .catch(() => {
          // Ignore transient network errors when checking SW update
        });
    };

    const handleControllerChange = () => {
      if (!hadController || isReloading) return;
      isReloading = true;
      window.location.reload();
    };

    navigator.serviceWorker.addEventListener('controllerchange', handleControllerChange);

    const updateSW = registerSW({
      immediate: true,
      onOfflineReady() {
        setSwReady(true);
      },
      onNeedRefresh() {
        void updateSW(true);
      },
      onRegisteredSW(_swUrl, registration) {
        setSwReady(true);
        swRegistration = registration;
        if (registration?.waiting) {
          registration.waiting.postMessage({ type: 'SKIP_WAITING' });
        }
        triggerUpdateCheck();
      },
    });

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        triggerUpdateCheck();
      }
    };

    window.addEventListener('online', triggerUpdateCheck);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    const intervalId = window.setInterval(triggerUpdateCheck, 30 * 60 * 1000);

    navigator.serviceWorker.ready
      .then((reg) => {
        setSwReady(true);
        if (!swRegistration) {
          swRegistration = reg;
        }
      })
      .catch(() => {
        // Ignore registration errors in restricted contexts
      });

    return () => {
      navigator.serviceWorker.removeEventListener('controllerchange', handleControllerChange);
      window.removeEventListener('online', triggerUpdateCheck);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.clearInterval(intervalId);
    };
  }, []);

  return swReady;
}
