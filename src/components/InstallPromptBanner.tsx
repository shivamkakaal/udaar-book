'use client';

import { useState, useEffect } from 'react';
import { Download, Share, X } from 'lucide-react';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

export function InstallPromptBanner({ alwaysShowInSettings = false }: { alwaysShowInSettings?: boolean }) {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isIOS, setIsIOS] = useState(false);
  const [isInstalled, setIsInstalled] = useState(false);
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js').catch(() => {});
    }

    const isStandalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      (window.navigator as unknown as { standalone?: boolean }).standalone === true;

    if (isStandalone) {
      setIsInstalled(true);
      return;
    }

    const ua = window.navigator.userAgent.toLowerCase();
    if (/iphone|ipad|ipod/.test(ua)) {
      setIsIOS(true);
    }

    const handler = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };
    window.addEventListener('beforeinstallprompt', handler);
    return () => window.removeEventListener('beforeinstallprompt', handler);
  }, []);

  if (!alwaysShowInSettings && (dismissed || (!deferredPrompt && !isIOS) || isInstalled)) return null;

  const handleAndroidInstall = async () => {
    if (!deferredPrompt) return;
    await deferredPrompt.prompt();
    const choice = await deferredPrompt.userChoice;
    if (choice.outcome === 'accepted') {
      setDeferredPrompt(null);
    }
  };

  return (
    <div className="mx-4 mt-3 p-3 bg-slate-900 text-white rounded-2xl flex items-center justify-between gap-2 shadow-sm">
      <div className="flex items-center gap-2.5 min-w-0">
        <img src="/logo.jpg" alt="UdhaarBook" className="h-8 w-8 rounded-lg object-cover shrink-0" />
        <div className="min-w-0">
          <div className="text-xs font-bold truncate">
            {isInstalled ? 'App Installed Hai ✓' : 'App Install Karo'}
          </div>
          {isInstalled ? (
            <div className="text-[11px] text-emerald-300">UdhaarBook aapke phone par installed hai</div>
          ) : isIOS ? (
            <div className="text-[11px] text-slate-300 flex items-center gap-1">
              <span>Tap</span>
              <Share className="h-3 w-3 inline" />
              <span>→ &quot;Add to Home Screen&quot;</span>
            </div>
          ) : (
            <div className="text-[11px] text-slate-300">1-touch mein phone par install karein</div>
          )}
        </div>
      </div>

      <div className="flex items-center gap-1.5 shrink-0">
        {deferredPrompt && (
          <button
            onClick={handleAndroidInstall}
            className="flex items-center gap-1 bg-emerald-600 hover:bg-emerald-700 text-white px-3 py-1.5 rounded-xl text-xs font-bold"
          >
            <Download className="h-3.5 w-3.5" />
            Install
          </button>
        )}
        <button
          onClick={() => setDismissed(true)}
          className="p-1 text-slate-400 hover:text-white"
          aria-label="Dismiss"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
