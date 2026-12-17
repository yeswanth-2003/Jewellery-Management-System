import React, { useEffect, useState } from 'react';
import { Download } from 'lucide-react';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

export function usePWAInstall() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState(false);
  const [isIOS, setIsIOS] = useState(false);

  useEffect(() => {
    const isStandalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      (window.navigator as unknown as { standalone?: boolean }).standalone === true;
    setIsInstalled(isStandalone);

    const ua = window.navigator.userAgent.toLowerCase();
    setIsIOS(/iphone|ipad|ipod/.test(ua));

    const handleBeforeInstall = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };

    const handleInstalled = () => {
      setIsInstalled(true);
      setDeferredPrompt(null);
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstall);
    window.addEventListener('appinstalled', handleInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstall);
      window.removeEventListener('appinstalled', handleInstalled);
    };
  }, []);

  const install = async () => {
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

  return {
    isInstallable: Boolean(deferredPrompt),
    isInstalled,
    isIOS,
    install,
  };
}

export const PWAInstallButton: React.FC<{ variant?: 'compact' | 'full' }> = ({
  variant = 'compact',
}) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) return null;

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={install}
        className={`inline-flex items-center justify-center gap-2 rounded-xl bg-[#875B15] dark:bg-[#E8BC6E] text-white dark:text-[#12100C] font-semibold transition-colors hover:bg-[#6E490F] dark:hover:bg-[#F2C57C] whitespace-nowrap shrink-0 min-h-[44px] ${
          variant === 'full' ? 'w-full px-4 py-3 text-base' : 'px-3.5 py-2 text-sm'
        }`}
      >
        <Download className="w-4 h-4" />
        Install Android App
      </button>
    );
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setShowGuide(true)}
        className={`inline-flex items-center justify-center gap-2 rounded-xl border border-[#DFD6C6] dark:border-[#332E25] bg-white dark:bg-[#1B1814] text-[#1C1915] dark:text-[#F5EFE2] font-medium hover:border-[#A97624] dark:hover:border-[#E8BC6E] transition-colors whitespace-nowrap shrink-0 min-h-[44px] ${
          variant === 'full' ? 'w-full px-4 py-3 text-base' : 'px-3.5 py-2 text-sm'
        }`}
      >
        <Download className="w-4 h-4 text-[#875B15] dark:text-[#E8BC6E]" />
        {isIOS ? 'Install on iPhone' : 'Install on Phone'}
      </button>

      {showGuide && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-xs p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="install-guide-title"
        >
          <div className="w-full max-w-sm rounded-2xl bg-white dark:bg-[#191612] border border-[#E6DFD1] dark:border-[#332E25] p-6">
            <h3 id="install-guide-title" className="text-lg font-semibold text-[#1C1915] dark:text-[#F5EFE2]">
              Install Yeswanth Jewellery Works
            </h3>
            {isIOS ? (
              <p className="mt-3 text-base text-[#595246] dark:text-[#BFB5A3] leading-relaxed">
                1. Tap the <strong>Share</strong> icon in Safari.<br />
                2. Scroll down and tap <strong>Add to Home Screen</strong>.<br />
                3. Tap <strong>Add</strong> for full-screen offline access.
              </p>
            ) : (
              <p className="mt-3 text-base text-[#595246] dark:text-[#BFB5A3] leading-relaxed">
                1. Open your Android Chrome menu (three dots).<br />
                2. Tap <strong>Install app</strong> or <strong>Add to Home screen</strong>.<br />
                3. Launch straight from your phone like a native app, even offline.
              </p>
            )}
            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="mt-5 w-full min-h-[44px] rounded-xl bg-[#875B15] dark:bg-[#E8BC6E] text-white dark:text-[#12100C] font-semibold"
            >
              Got it
            </button>
          </div>
        </div>
      )}
    </>
  );
};
