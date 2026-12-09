import { useId } from 'react';

export interface BrandLogoProps {
  size?: number;
  className?: string;
}

/**
 * Vector monogram for ANDREA DSP™ — Digital Serenity Processor.
 * Renders the top cyan-to-gold circular arc, beveled 3D metallic champagne A
 * without a classic crossbar, and horizontal metallic wings converging into
 * a luminous cyan vertical audio waveform.
 */
export function BrandLogo({ size = 32, className }: BrandLogoProps) {
  const uid = useId().replace(/:/g, '');
  const arcGradId = `adsp-arc-${uid}`;
  const goldLightId = `adsp-gold-l-${uid}`;
  const goldDarkId = `adsp-gold-d-${uid}`;
  const wingLeftId = `adsp-wing-l-${uid}`;
  const wingRightId = `adsp-wing-r-${uid}`;
  const waveGradId = `adsp-wave-${uid}`;
  const haloGradId = `adsp-halo-${uid}`;
  const glowFilterId = `adsp-glow-${uid}`;

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 120 120"
      width={size}
      height={size}
      className={className}
      role="img"
      aria-label="ANDREA DSP Logo"
      style={{ display: 'block', flexShrink: 0 }}
    >
      <defs>
        <linearGradient id={arcGradId} x1="12%" y1="22%" x2="90%" y2="62%">
          <stop offset="0%" stopColor="#00E6FF" />
          <stop offset="46%" stopColor="#80F3FF" />
          <stop offset="68%" stopColor="#F6E29C" />
          <stop offset="100%" stopColor="#D4AF37" />
        </linearGradient>

        <linearGradient id={goldLightId} x1="15%" y1="0%" x2="85%" y2="100%">
          <stop offset="0%" stopColor="#FFF2B8" />
          <stop offset="38%" stopColor="#F6E29C" />
          <stop offset="72%" stopColor="#D4AF37" />
          <stop offset="100%" stopColor="#8F6F1A" />
        </linearGradient>

        <linearGradient id={goldDarkId} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#D4AF37" />
          <stop offset="55%" stopColor="#A68221" />
          <stop offset="100%" stopColor="#6D5210" />
        </linearGradient>

        <linearGradient id={wingLeftId} x1="0%" y1="50%" x2="100%" y2="50%">
          <stop offset="0%" stopColor="#00E6FF" stopOpacity="0.1" />
          <stop offset="38%" stopColor="#E2E8F0" />
          <stop offset="72%" stopColor="#F6E29C" />
          <stop offset="100%" stopColor="#D4AF37" />
        </linearGradient>

        <linearGradient id={wingRightId} x1="0%" y1="50%" x2="100%" y2="50%">
          <stop offset="0%" stopColor="#D4AF37" />
          <stop offset="32%" stopColor="#F6E29C" />
          <stop offset="68%" stopColor="#E2E8F0" />
          <stop offset="100%" stopColor="#00E6FF" stopOpacity="0.1" />
        </linearGradient>

        <linearGradient id={waveGradId} x1="50%" y1="0%" x2="50%" y2="100%">
          <stop offset="0%" stopColor="#00E6FF" />
          <stop offset="50%" stopColor="#D8FCFF" />
          <stop offset="100%" stopColor="#00E6FF" />
        </linearGradient>

        <radialGradient id={haloGradId} cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#00E6FF" stopOpacity="0.45" />
          <stop offset="60%" stopColor="#00E6FF" stopOpacity="0.12" />
          <stop offset="100%" stopColor="#00E6FF" stopOpacity="0" />
        </radialGradient>

        <filter id={glowFilterId} x="-30%" y="-30%" width="160%" height="160%">
          <feGaussianBlur stdDeviation="2.2" result="blur" />
          <feMerge>
            <feMergeNode in="blur" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
      </defs>

      {/* Subtle cyan aura behind the central waveform */}
      <circle cx="60" cy="67" r="24" fill={`url(#${haloGradId})`} />

      {/* Upper circular arc: cyan top-left fading into champagne gold on right */}
      <path
        d="M 15.5 72 A 46 46 0 1 1 104.5 72"
        fill="none"
        stroke={`url(#${arcGradId})`}
        strokeWidth="3.2"
        strokeLinecap="round"
        opacity="0.26"
        filter={`url(#${glowFilterId})`}
      />
      <path
        d="M 15.5 72 A 46 46 0 1 1 104.5 72"
        fill="none"
        stroke={`url(#${arcGradId})`}
        strokeWidth="1.75"
        strokeLinecap="round"
      />
      {/* Top-left cyan arc peak gleam */}
      <circle cx="38" cy="22" r="2.2" fill="#00E6FF" opacity="0.85" filter={`url(#${glowFilterId})`} />

      {/* Stylized 3D faceted champagne-gold A (no traditional crossbar) */}
      <g>
        {/* Left leg outer bevel */}
        <polygon points="60,16 21,98 29.5,95 60,26.5" fill={`url(#${goldLightId})`} />
        {/* Left leg inner bevel */}
        <polygon points="60,26.5 29.5,95 37,98 60,36" fill={`url(#${goldDarkId})`} />

        {/* Right leg inner bevel */}
        <polygon points="60,26.5 60,36 83,98 90.5,95" fill={`url(#${goldDarkId})`} />
        {/* Right leg outer bevel */}
        <polygon points="60,16 60,26.5 90.5,95 99,98" fill={`url(#${goldLightId})`} />

        {/* Crisp apex & chamfer highlight lines */}
        <polyline
          points="21,98 60,16 99,98"
          fill="none"
          stroke="#FFF5C8"
          strokeWidth="0.7"
          strokeLinejoin="round"
          opacity="0.72"
        />
      </g>

      {/* Horizontal metallic wings replacing the crossbar */}
      <path
        d="M 9 70 C 22 63.5 34 63.2 46.5 65.8 L 46.5 68.4 C 34 67.2 22 67.8 9 70 Z"
        fill={`url(#${wingLeftId})`}
      />
      <path
        d="M 111 70 C 98 63.5 86 63.2 73.5 65.8 L 73.5 68.4 C 86 67.2 98 67.8 111 70 Z"
        fill={`url(#${wingRightId})`}
      />

      {/* Luminous cyan vertical audio waveform inside the A cavity */}
      <g filter={`url(#${glowFilterId})`}>
        <rect x="47.2" y="63" width="2.4" height="8" rx="1.2" fill={`url(#${waveGradId})`} />
        <rect x="51.2" y="59.5" width="2.4" height="15" rx="1.2" fill={`url(#${waveGradId})`} />
        <rect x="55.1" y="55" width="2.4" height="24" rx="1.2" fill={`url(#${waveGradId})`} />
        <rect x="58.7" y="48.5" width="2.6" height="37" rx="1.3" fill={`url(#${waveGradId})`} />
        <rect x="62.5" y="55" width="2.4" height="24" rx="1.2" fill={`url(#${waveGradId})`} />
        <rect x="66.4" y="59.5" width="2.4" height="15" rx="1.2" fill={`url(#${waveGradId})`} />
        <rect x="70.4" y="63" width="2.4" height="8" rx="1.2" fill={`url(#${waveGradId})`} />
      </g>
    </svg>
  );
}
