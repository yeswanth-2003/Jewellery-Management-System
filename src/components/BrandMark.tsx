import React from 'react';

interface BrandMarkProps {
  compact?: boolean;
  className?: string;
}

/**
 * Filigree peacock crest SVG drawn directly from the Yeswanth Jewellery Works YJ emblem.
 */
export const PeacockCrestSvg: React.FC<{ className?: string; strokeWidth?: number }> = ({
  className = 'w-10 h-10',
  strokeWidth = 2.1,
}) => (
  <svg
    viewBox="0 0 120 116"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={className}
    aria-hidden="true"
  >
    <defs>
      <linearGradient id="yj-crest-gold" x1="12%" y1="4%" x2="88%" y2="96%">
        <stop offset="0%" stopColor="#FFF0C2" />
        <stop offset="45%" stopColor="#F2C57C" />
        <stop offset="100%" stopColor="#B8822A" />
      </linearGradient>
    </defs>
    {/* Outer teardrop fan silhouette */}
    <path
      d="M60 110 C22 96 6 62 20 30 C32 8 52 3 60 2 C68 3 88 8 100 30 C114 62 98 96 60 110 Z"
      stroke="url(#yj-crest-gold)"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    {/* Five radiating feather ribs */}
    <path
      d="M60 108 L60 56 M60 108 C46 92 34 74 28 54 M60 108 C74 92 86 74 92 54 M44 104 C28 90 18 72 16 56 M76 104 C92 90 102 72 104 56"
      stroke="url(#yj-crest-gold)"
      strokeWidth={strokeWidth * 0.72}
      strokeOpacity="0.85"
      strokeLinecap="round"
    />
    {/* Center feather eye */}
    <ellipse cx="60" cy="34" rx="11" ry="18" stroke="url(#yj-crest-gold)" strokeWidth={strokeWidth * 0.85} />
    <ellipse cx="60" cy="35" rx="6.5" ry="10.5" stroke="url(#yj-crest-gold)" strokeWidth={strokeWidth * 0.7} />
    <circle cx="60" cy="36" r="3" fill="url(#yj-crest-gold)" />
    {/* Left feather eye */}
    <ellipse
      cx="34"
      cy="46"
      rx="9.5"
      ry="15.5"
      transform="rotate(-22 34 46)"
      stroke="url(#yj-crest-gold)"
      strokeWidth={strokeWidth * 0.85}
    />
    <ellipse
      cx="34.5"
      cy="47"
      rx="5"
      ry="8.5"
      transform="rotate(-22 34.5 47)"
      stroke="url(#yj-crest-gold)"
      strokeWidth={strokeWidth * 0.65}
    />
    <circle cx="35" cy="48" r="2.5" fill="url(#yj-crest-gold)" />
    {/* Right feather eye */}
    <ellipse
      cx="86"
      cy="46"
      rx="9.5"
      ry="15.5"
      transform="rotate(22 86 46)"
      stroke="url(#yj-crest-gold)"
      strokeWidth={strokeWidth * 0.85}
    />
    <ellipse
      cx="85.5"
      cy="47"
      rx="5"
      ry="8.5"
      transform="rotate(22 85.5 47)"
      stroke="url(#yj-crest-gold)"
      strokeWidth={strokeWidth * 0.65}
    />
    <circle cx="85" cy="48" r="2.5" fill="url(#yj-crest-gold)" />
    {/* Outer side eyes */}
    <ellipse
      cx="20"
      cy="66"
      rx="6"
      ry="10"
      transform="rotate(-38 20 66)"
      stroke="url(#yj-crest-gold)"
      strokeWidth={strokeWidth * 0.72}
    />
    <circle cx="20.5" cy="67" r="1.8" fill="url(#yj-crest-gold)" />
    <ellipse
      cx="100"
      cy="66"
      rx="6"
      ry="10"
      transform="rotate(38 100 66)"
      stroke="url(#yj-crest-gold)"
      strokeWidth={strokeWidth * 0.72}
    />
    <circle cx="99.5" cy="67" r="1.8" fill="url(#yj-crest-gold)" />
    {/* Graceful peacock silhouette perched at base */}
    <path
      d="M46 108 C47 86 58 70 67 66 C73 63 79 67 78 73 C77 77 72 79 69 78 C66 84 72 91 79 94 C83 96 84 103 78 108"
      stroke="url(#yj-crest-gold)"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      fill="#0E0D0B"
      fillOpacity="0.65"
    />
    {/* Peacock crown & beak */}
    <path
      d="M66 65 L63 59 M69 65 L69 58 M72 66 L75 60 M78 70 L83 71"
      stroke="url(#yj-crest-gold)"
      strokeWidth={strokeWidth * 0.75}
      strokeLinecap="round"
    />
    <circle cx="72" cy="70" r="1.6" fill="url(#yj-crest-gold)" />
    {/* Base wave */}
    <path
      d="M42 108 Q51 104 60 108 Q69 104 78 108"
      stroke="url(#yj-crest-gold)"
      strokeWidth={strokeWidth * 0.85}
      strokeLinecap="round"
    />
  </svg>
);

export const BrandMark: React.FC<BrandMarkProps> = ({ compact = false, className = '' }) => {
  if (compact) {
    return (
      <div className={`flex items-center gap-2.5 min-w-0 ${className}`}>
        <div className="w-9 h-9 rounded-xl bg-[#0E0D0B] border border-[#E8BC6E]/40 flex items-center justify-center shrink-0 overflow-hidden">
          <img
            src="/assets/aistudio/e7b2e027-50fd-46aa-9af2-cad5b9b1c67d_f2f5dbb1.jfif"
            alt="Yeswanth Jewellery Works"
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover"
          />
        </div>
        <span
          className="font-semibold tracking-tight text-base text-[#1C1915] dark:text-[#F5EFE2] whitespace-nowrap truncate"
          style={{ fontFamily: 'var(--font-display)' }}
        >
          Yeswanth Jewellery
        </span>
      </div>
    );
  }

  return (
    <div className={`flex flex-col items-center text-center select-none ${className}`}>
      <div className="w-24 h-24 rounded-2xl bg-[#0E0D0B] border border-[#E8BC6E]/35 p-1.5 flex items-center justify-center shadow-sm overflow-hidden">
        <img
          src="/assets/aistudio/e7b2e027-50fd-46aa-9af2-cad5b9b1c67d_f2f5dbb1.jfif"
          alt="Yeswanth Jewellery Works Logo"
          referrerPolicy="no-referrer"
          className="w-full h-full object-contain"
        />
      </div>
      <h2
        className="mt-3 text-lg font-semibold tracking-[0.12em] text-[#875B15] dark:text-[#F2C57C]"
        style={{ fontFamily: 'var(--font-display)' }}
      >
        YESWANTH
      </h2>
      <p
        className="text-xl leading-none text-[#A97624] dark:text-[#E8BC6E] -mt-0.5"
        style={{ fontFamily: 'var(--font-script)' }}
      >
        Jewellery Works
      </p>
    </div>
  );
};
