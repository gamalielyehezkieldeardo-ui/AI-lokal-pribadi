import { ExternalLink } from 'lucide-react';
import React, { useEffect, useRef, useState } from 'react';
import { recordAdImpression, subscribeLiveAds } from '../services/adNetworkSdk';
import type { AdCampaign } from '../types/ads';

interface AdBannerSlotProps {
  isOnline: boolean;
}

export const AdBannerSlot: React.FC<AdBannerSlotProps> = ({ isOnline }) => {
  const [liveAds, setLiveAds] = useState<AdCampaign[]>([]);
  const [activeIndex, setActiveIndex] = useState(0);
  const [imgFailed, setImgFailed] = useState(false);
  const trackedKeysRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    if (!isOnline) {
      setLiveAds([]);
      return;
    }

    const unsubscribe = subscribeLiveAds(
      (ads) => {
        setLiveAds(ads);
        setImgFailed(false);
      },
      () => {
        setLiveAds([]);
      }
    );

    return () => unsubscribe();
  }, [isOnline]);

  // Rotasi iklan otomatis setiap 25 detik jika ada lebih dari 1 iklan tayang
  useEffect(() => {
    if (liveAds.length <= 1) return;
    const timer = setInterval(() => {
      setActiveIndex((prev) => (prev + 1) % liveAds.length);
      setImgFailed(false);
    }, 25000);
    return () => clearInterval(timer);
  }, [liveAds.length]);

  const currentAd = liveAds.length > 0 ? liveAds[activeIndex % liveAds.length] : null;

  // Catat +1 tayangan menggunakan increment(1) setiap kali iklan tampil di slot
  useEffect(() => {
    if (!isOnline || !currentAd) return;
    const renderKey = `${currentAd.id}::${activeIndex}`;
    if (trackedKeysRef.current.has(renderKey)) return;

    trackedKeysRef.current.add(renderKey);
    void recordAdImpression(currentAd);
  }, [isOnline, currentAd, activeIndex]);

  if (!isOnline || !currentAd) {
    return null;
  }

  return (
    <aside
      aria-label="Slot Iklan Sponsor"
      className="mb-4 overflow-hidden rounded-2xl border border-slate-200/90 bg-white transition-colors dark:border-slate-800 dark:bg-[#161B22]"
    >
      <a
        href={currentAd.targetUrl}
        target="_blank"
        rel="noopener noreferrer"
        className="group block focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2B4ACB]"
      >
        <div className="relative h-24 w-full overflow-hidden bg-slate-100 dark:bg-[#0D1117] sm:h-28">
          {!imgFailed ? (
            <img
              src={currentAd.bannerUrl}
              alt={`Banner iklan ${currentAd.advertiserName}`}
              referrerPolicy="no-referrer"
              onError={() => setImgFailed(true)}
              className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.01]"
            />
          ) : (
            <div className="flex h-full w-full items-center justify-center bg-gradient-to-r from-[#2B4ACB]/15 via-slate-100 to-emerald-500/10 px-4 dark:from-[#5C7CFA]/20 dark:via-[#161B22] dark:to-emerald-500/15">
              <span className="text-sm font-semibold text-slate-800 dark:text-slate-100">
                {currentAd.advertiserName}
              </span>
            </div>
          )}
        </div>

        <div className="flex items-center justify-between gap-3 border-t border-slate-100 px-3.5 py-2 text-xs dark:border-slate-800/80">
          <div className="flex min-w-0 items-center gap-2 text-slate-600 dark:text-slate-400">
            <span className="font-semibold text-slate-800 dark:text-slate-200">Iklan</span>
            <span aria-hidden="true">·</span>
            <span className="truncate">{currentAd.advertiserName}</span>
          </div>
          <span className="inline-flex shrink-0 items-center gap-1 font-medium text-[#2B4ACB] group-hover:underline dark:text-[#5C7CFA]">
            <span>Kunjungi</span>
            <ExternalLink className="h-3 w-3" />
          </span>
        </div>
      </a>
    </aside>
  );
};
