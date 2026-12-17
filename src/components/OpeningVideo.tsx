import React, { useEffect, useRef, useState } from 'react';
import { Play, Volume2, VolumeX } from 'lucide-react';

interface OpeningVideoProps {
  onComplete: () => void;
}

const OPENING_VIDEO_SRC = '/assets/opening_logo_5s.mp4';
const OPENING_DURATION_SEC = 5;

/**
 * Full-screen 5-second startup video player for Yeswanth Jewellery Works.
 * Plays the edited logo-only golden peacock & YJ reveal over a matching obsidian
 * backdrop, displays the store name cleanly beside the bottom loading bar,
 * and automatically navigates to the main screen when playback finishes.
 */
export const OpeningVideo: React.FC<OpeningVideoProps> = ({ onComplete }) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const completedRef = useRef(false);
  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;

  const [exiting, setExiting] = useState(false);
  const [muted, setMuted] = useState(true);
  const [progress, setProgress] = useState(0);
  const [autoplayBlocked, setAutoplayBlocked] = useState(false);
  const [videoReady, setVideoReady] = useState(false);

  const finish = () => {
    if (completedRef.current) return;
    completedRef.current = true;
    setExiting(true);
    window.setTimeout(() => {
      onCompleteRef.current();
    }, 340);
  };

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;

    video.muted = true;
    const playPromise = video.play();
    if (playPromise && typeof playPromise.catch === 'function') {
      playPromise.catch(() => {
        setAutoplayBlocked(true);
      });
    }

    const safetyTimer = window.setTimeout(() => {
      if (!completedRef.current && video.paused && video.currentTime === 0) {
        finish();
      }
    }, 6500);

    return () => {
      window.clearTimeout(safetyTimer);
    };
  }, []);

  const handleToggleMute = () => {
    const video = videoRef.current;
    if (!video) return;
    const nextMuted = !muted;
    video.muted = nextMuted;
    setMuted(nextMuted);
    if (video.paused) {
      video.play().catch(() => {});
    }
  };

  const handleManualPlay = () => {
    const video = videoRef.current;
    if (!video) return;
    setAutoplayBlocked(false);
    video.muted = false;
    setMuted(false);
    video.play().catch(() => {
      video.muted = true;
      setMuted(true);
      video.play().catch(finish);
    });
  };

  const handleTimeUpdate = () => {
    const video = videoRef.current;
    if (!video) return;
    const total =
      video.duration && Number.isFinite(video.duration) ? video.duration : OPENING_DURATION_SEC;
    setProgress(Math.min(1, video.currentTime / total));
    if (video.currentTime >= OPENING_DURATION_SEC) {
      finish();
    }
  };

  return (
    <div
      data-testid="opening-video"
      className={`fixed inset-0 z-50 flex items-center justify-center overflow-hidden bg-[#050403] select-none transition-opacity duration-400 ${
        exiting ? 'opacity-0 pointer-events-none' : 'opacity-100'
      }`}
    >
      {/* Subtle obsidian-to-burnished-gold radial ambient glow matching the store logo */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            'radial-gradient(circle at 50% 48%, rgba(232, 188, 110, 0.14) 0%, rgba(20, 16, 8, 0.72) 45%, #050403 100%)',
        }}
      />

      {/* 5-second logo-only startup video (no animated text inside the video) */}
      <video
        ref={videoRef}
        src={OPENING_VIDEO_SRC}
        autoPlay
        muted={muted}
        playsInline
        preload="auto"
        onLoadedData={() => setVideoReady(true)}
        onPlaying={() => setVideoReady(true)}
        onTimeUpdate={handleTimeUpdate}
        onEnded={finish}
        onError={finish}
        className={`relative z-10 w-full h-full object-contain transition-opacity duration-300 ${
          videoReady ? 'opacity-100' : 'opacity-0'
        }`}
      />

      {/* Store name anchored cleanly right above the loading hairline */}
      <div className="pointer-events-none absolute bottom-7 inset-x-4 z-20 flex flex-col items-center text-center gap-2.5">
        <div className="flex flex-col items-center">
          <div
            className="text-lg sm:text-xl font-bold tracking-[0.22em] uppercase text-[#F2C57C]"
            style={{
              fontFamily: 'var(--font-display)',
              textShadow: '0 2px 14px rgba(5, 4, 3, 0.95)',
            }}
          >
            Yeswanth
          </div>
          <div
            className="text-lg sm:text-xl leading-none text-[#F8DFAA]/90 -mt-0.5"
            style={{
              fontFamily: 'var(--font-script)',
              textShadow: '0 2px 12px rgba(5, 4, 3, 0.95)',
            }}
          >
            Jewellery Works
          </div>
        </div>

        {/* Burnished-gold 5-second loading hairline */}
        <div className="w-44 h-0.5 bg-white/15 rounded-full overflow-hidden">
          <div
            className="h-full bg-gradient-to-r from-[#B8822A] via-[#F8DFAA] to-[#E8BC6E] transition-[width] duration-150"
            style={{ width: `${Math.round(progress * 100)}%` }}
          />
        </div>
      </div>

      {/* Fallback tap-to-play prompt only if the device explicitly blocks autoplay */}
      {autoplayBlocked && (
        <button
          type="button"
          onClick={handleManualPlay}
          className="absolute z-30 flex items-center gap-2.5 min-h-[48px] px-6 py-3 rounded-2xl border border-[#E8BC6E]/60 bg-[#141008]/90 text-[#F8DFAA] text-base font-semibold shadow-2xl hover:bg-[#1E180C] transition-colors"
        >
          <Play className="w-5 h-5 fill-current" />
          Play Opening Video
        </button>
      )}

      {/* Top controls: Sound toggle & Skip (minimum 44px touch targets) */}
      <div className="absolute top-5 left-5 right-5 z-20 flex items-center justify-between pointer-events-none">
        <button
          type="button"
          onClick={handleToggleMute}
          aria-label={muted ? 'Unmute opening video' : 'Mute opening video'}
          className="pointer-events-auto min-h-[44px] min-w-[44px] px-3.5 py-2 rounded-xl border border-[#E8BC6E]/30 bg-[#14110C]/70 backdrop-blur-md text-sm font-medium text-[#F5EFE2] hover:border-[#E8BC6E]/70 hover:bg-[#221D15] transition-colors inline-flex items-center gap-2"
        >
          {muted ? <VolumeX className="w-4 h-4 text-[#E8BC6E]" /> : <Volume2 className="w-4 h-4 text-[#E8BC6E]" />}
          <span className="hidden sm:inline">{muted ? 'Sound off' : 'Sound on'}</span>
        </button>

        <button
          type="button"
          onClick={finish}
          className="pointer-events-auto min-h-[44px] min-w-[44px] px-4 py-2 rounded-xl border border-[#E8BC6E]/30 bg-[#14110C]/70 backdrop-blur-md text-sm font-medium text-[#F5EFE2] hover:border-[#E8BC6E]/70 hover:bg-[#221D15] transition-colors whitespace-nowrap"
        >
          Skip
        </button>
      </div>
    </div>
  );
};
