import React, { useState, useEffect, useMemo, useRef } from 'react';
import { Clock, Calendar, Sparkles, Palette, Maximize2, Minimize2 } from 'lucide-react';

interface Colorful3DDigitalClockProps {
  reducedMotion?: boolean;
}

export type ClockTheme = 'cyber' | 'sunset' | 'matrix' | 'neon_purple' | 'rainbow';

interface ThemeConfig {
  id: ClockTheme;
  name: string;
  hourGradient: string;
  hourGlow: string;
  hourBorder: string;
  minGradient: string;
  minGlow: string;
  minBorder: string;
  secGradient: string;
  secGlow: string;
  secBorder: string;
  colonColor: string;
  badgeBg: string;
  accentColor: string;
  backdropGlow: string;
}

const THEMES: Record<ClockTheme, ThemeConfig> = {
  cyber: {
    id: 'cyber',
    name: 'Cyber Neon',
    hourGradient: 'from-cyan-400 via-sky-300 to-blue-500',
    hourGlow: 'rgba(34, 211, 238, 0.45)',
    hourBorder: 'border-cyan-400/50',
    minGradient: 'from-emerald-400 via-teal-300 to-green-500',
    minGlow: 'rgba(52, 211, 153, 0.45)',
    minBorder: 'border-emerald-400/50',
    secGradient: 'from-fuchsia-400 via-pink-400 to-rose-500',
    secGlow: 'rgba(236, 72, 153, 0.45)',
    secBorder: 'border-pink-400/50',
    colonColor: '#38bdf8',
    badgeBg: 'bg-cyan-500/20 text-cyan-300 border-cyan-400/40',
    accentColor: '#22d3ee',
    backdropGlow: 'radial-gradient(ellipse at center, rgba(34,211,238,0.22) 0%, rgba(16,185,129,0.14) 45%, transparent 75%)',
  },
  sunset: {
    id: 'sunset',
    name: 'Solar Sunset',
    hourGradient: 'from-amber-400 via-orange-300 to-amber-500',
    hourGlow: 'rgba(251, 191, 36, 0.45)',
    hourBorder: 'border-amber-400/50',
    minGradient: 'from-rose-400 via-pink-300 to-rose-600',
    minGlow: 'rgba(244, 63, 94, 0.45)',
    minBorder: 'border-rose-400/50',
    secGradient: 'from-violet-400 via-purple-300 to-indigo-500',
    secGlow: 'rgba(168, 85, 247, 0.45)',
    secBorder: 'border-purple-400/50',
    colonColor: '#fbbf24',
    badgeBg: 'bg-amber-500/20 text-amber-300 border-amber-400/40',
    accentColor: '#f59e0b',
    backdropGlow: 'radial-gradient(ellipse at center, rgba(245,158,11,0.22) 0%, rgba(244,63,94,0.14) 45%, transparent 75%)',
  },
  matrix: {
    id: 'matrix',
    name: 'Emerald Matrix',
    hourGradient: 'from-emerald-300 via-green-400 to-teal-500',
    hourGlow: 'rgba(16, 185, 129, 0.45)',
    hourBorder: 'border-emerald-400/50',
    minGradient: 'from-lime-300 via-emerald-400 to-green-500',
    minGlow: 'rgba(132, 204, 22, 0.45)',
    minBorder: 'border-lime-400/50',
    secGradient: 'from-teal-300 via-cyan-400 to-emerald-500',
    secGlow: 'rgba(20, 184, 166, 0.45)',
    secBorder: 'border-teal-400/50',
    colonColor: '#34d399',
    badgeBg: 'bg-emerald-500/20 text-emerald-300 border-emerald-400/40',
    accentColor: '#10b981',
    backdropGlow: 'radial-gradient(ellipse at center, rgba(16,185,129,0.24) 0%, rgba(20,184,166,0.14) 45%, transparent 75%)',
  },
  neon_purple: {
    id: 'neon_purple',
    name: 'Royal Vaporwave',
    hourGradient: 'from-purple-400 via-violet-300 to-indigo-500',
    hourGlow: 'rgba(168, 85, 247, 0.45)',
    hourBorder: 'border-purple-400/50',
    minGradient: 'from-pink-400 via-fuchsia-300 to-rose-500',
    minGlow: 'rgba(236, 72, 153, 0.45)',
    minBorder: 'border-pink-400/50',
    secGradient: 'from-cyan-400 via-sky-300 to-blue-500',
    secGlow: 'rgba(56, 189, 248, 0.45)',
    secBorder: 'border-sky-400/50',
    colonColor: '#c084fc',
    badgeBg: 'bg-purple-500/20 text-purple-300 border-purple-400/40',
    accentColor: '#a855f7',
    backdropGlow: 'radial-gradient(ellipse at center, rgba(168,85,247,0.24) 0%, rgba(236,72,153,0.14) 45%, transparent 75%)',
  },
  rainbow: {
    id: 'rainbow',
    name: 'Prism Spectrum',
    hourGradient: 'from-rose-400 via-amber-300 to-yellow-400',
    hourGlow: 'rgba(251, 146, 60, 0.45)',
    hourBorder: 'border-amber-400/50',
    minGradient: 'from-emerald-400 via-teal-300 to-cyan-400',
    minGlow: 'rgba(45, 212, 191, 0.45)',
    minBorder: 'border-teal-400/50',
    secGradient: 'from-blue-400 via-indigo-400 to-violet-500',
    secGlow: 'rgba(129, 140, 248, 0.45)',
    secBorder: 'border-indigo-400/50',
    colonColor: '#f43f5e',
    badgeBg: 'bg-rose-500/20 text-rose-300 border-rose-400/40',
    accentColor: '#f43f5e',
    backdropGlow: 'radial-gradient(ellipse at center, rgba(244,63,94,0.2) 0%, rgba(59,130,246,0.15) 50%, transparent 75%)',
  },
};

export const Colorful3DDigitalClock: React.FC<Colorful3DDigitalClockProps> = ({
  reducedMotion = false,
}) => {
  const [time, setTime] = useState<Date>(() => new Date());
  const [is24Hour, setIs24Hour] = useState<boolean>(() => {
    try {
      return localStorage.getItem('ams_clock_24h') === 'true';
    } catch {
      return false;
    }
  });

  const [currentTheme, setCurrentTheme] = useState<ClockTheme>(() => {
    try {
      const saved = localStorage.getItem('ams_clock_theme') as ClockTheme;
      return THEMES[saved] ? saved : 'cyber';
    } catch {
      return 'cyber';
    }
  });

  const [tilt, setTilt] = useState<{ rx: number; ry: number }>({ rx: 0, ry: 0 });
  const [isHovering, setIsHovering] = useState<boolean>(false);
  const [isCompact, setIsCompact] = useState<boolean>(false);

  // Accurate ticking clock loop
  useEffect(() => {
    const tick = () => setTime(new Date());
    const interval = setInterval(tick, 1000);
    return () => clearInterval(interval);
  }, []);

  const handleToggle24Hour = () => {
    setIs24Hour((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('ams_clock_24h', String(next));
      } catch {
        // Ignore
      }
      return next;
    });
  };

  const handleChangeTheme = (theme: ClockTheme) => {
    setCurrentTheme(theme);
    try {
      localStorage.setItem('ams_clock_theme', theme);
    } catch {
      // Ignore
    }
  };

  // 3D Tilt calculation
  const containerRef = useRef<HTMLDivElement>(null);
  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (reducedMotion) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = (e.clientX - rect.left) / rect.width - 0.5;
    const y = (e.clientY - rect.top) / rect.height - 0.5;
    setTilt({
      rx: -y * 12,
      ry: x * 15,
    });
  };

  const handleMouseLeave = () => {
    setTilt({ rx: 0, ry: 0 });
    setIsHovering(false);
  };

  const handleMouseEnter = () => {
    if (!reducedMotion) setIsHovering(true);
  };

  const themeConfig = THEMES[currentTheme];

  // Time components
  const hoursRaw = time.getHours();
  const minutesRaw = time.getMinutes();
  const secondsRaw = time.getSeconds();

  const isPm = hoursRaw >= 12;
  const displayHours = is24Hour
    ? String(hoursRaw).padStart(2, '0')
    : String(hoursRaw % 12 || 12).padStart(2, '0');
  const displayMinutes = String(minutesRaw).padStart(2, '0');
  const displaySeconds = String(secondsRaw).padStart(2, '0');

  // Formatted date string
  const dateFormatted = useMemo(() => {
    return time.toLocaleDateString('en-GB', {
      weekday: 'long',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
  }, [time]);

  // Second progress percentage (0 - 100%)
  const secondsProgressPercent = ((secondsRaw + 1) / 60) * 100;

  return (
    <div
      ref={containerRef}
      onMouseMove={handleMouseMove}
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
      style={{
        perspective: '1000px',
      }}
      className="relative w-full rounded-2xl p-4 sm:p-5 select-none transition-all duration-300"
    >
      {/* 3D Atmospheric Ambient Backdrop Glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 rounded-2xl overflow-hidden transition-all duration-700"
        style={{
          background: themeConfig.backdropGlow,
          filter: 'blur(30px)',
          opacity: isHovering ? 0.95 : 0.75,
        }}
      />

      {/* Main 3D Tilted Card Platform */}
      <div
        style={{
          transform: reducedMotion
            ? 'none'
            : `rotateX(${tilt.rx}deg) rotateY(${tilt.ry}deg) translateZ(${isHovering ? 15 : 0}px)`,
          transformStyle: 'preserve-3d',
          transition: isHovering ? 'transform 0.08s ease-out' : 'transform 0.4s cubic-bezier(0.16, 1, 0.3, 1)',
        }}
        className="relative z-10 rounded-2xl bg-[#09122a]/90 backdrop-blur-xl border border-cyan-400/25 shadow-[0_20px_50px_-20px_rgba(0,0,0,0.8),inset_0_1px_2px_rgba(255,255,255,0.15)] p-4 sm:p-5"
      >
        {/* Top Control Bar: Title, Date, Format Switch & Themes */}
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-cyan-400/15 text-xs">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-cyan-500/25 to-blue-600/35 border border-cyan-400/40 text-cyan-300 flex items-center justify-center shadow-[0_0_15px_rgba(34,211,238,0.35)]">
              <Clock className="w-4 h-4 animate-spin-slow" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="font-extrabold tracking-wide uppercase text-white text-[11px] sm:text-xs">
                  Executive Live Chronometer
                </span>
                <span className="px-1.5 py-0.5 rounded text-[9px] font-mono font-bold uppercase tracking-wider bg-emerald-500/15 text-emerald-300 border border-emerald-400/30">
                  PST UTC+5
                </span>
              </div>
              <div className="flex items-center gap-1.5 text-[11px] text-slate-400 font-mono mt-0.5">
                <Calendar className="w-3 h-3 text-cyan-400" />
                <span>{dateFormatted}</span>
              </div>
            </div>
          </div>

          {/* Right Toolbar Controls */}
          <div className="flex items-center gap-2">
            {/* Theme Swatches */}
            <div className="flex items-center gap-1 bg-[#060c1d] px-2 py-1 rounded-xl border border-white/10">
              <Palette className="w-3.5 h-3.5 text-slate-400 mr-1 hidden sm:block" />
              {(Object.keys(THEMES) as ClockTheme[]).map((thmKey) => {
                const thm = THEMES[thmKey];
                const isActive = currentTheme === thmKey;
                return (
                  <button
                    key={thmKey}
                    type="button"
                    onClick={() => handleChangeTheme(thmKey)}
                    title={`Theme: ${thm.name}`}
                    style={{ backgroundColor: thm.accentColor }}
                    className={`w-3.5 h-3.5 rounded-full transition-transform cursor-pointer ${
                      isActive
                        ? 'ring-2 ring-white ring-offset-1 ring-offset-[#060c1d] scale-125'
                        : 'opacity-50 hover:opacity-100 hover:scale-110'
                    }`}
                  />
                );
              })}
            </div>

            {/* 12H / 24H Toggle */}
            <button
              type="button"
              onClick={handleToggle24Hour}
              className="px-2.5 py-1 rounded-xl bg-[#060c1d] hover:bg-[#0c1836] border border-cyan-400/25 text-cyan-300 font-mono font-bold text-[10px] tracking-wider cursor-pointer shadow-xs transition-colors"
              title="Toggle 12-Hour or 24-Hour time format"
            >
              {is24Hour ? '24H' : '12H'}
            </button>

            {/* Compact Toggle */}
            <button
              type="button"
              onClick={() => setIsCompact((p) => !p)}
              className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-white/5 cursor-pointer transition-colors"
              title={isCompact ? 'Expand clock view' : 'Compact clock view'}
            >
              {isCompact ? <Maximize2 className="w-3.5 h-3.5" /> : <Minimize2 className="w-3.5 h-3.5" />}
            </button>
          </div>
        </div>

        {/* 3D Segmented Digital Chamber Stage */}
        <div
          className={`relative pt-4 pb-2 flex flex-col items-center justify-center transition-all ${
            isCompact ? 'scale-90' : 'scale-100'
          }`}
          style={{ transformStyle: 'preserve-3d' }}
        >
          {/* Main 3D Digits Row */}
          <div
            className="flex items-center justify-center gap-2 sm:gap-4 md:gap-6 flex-wrap"
            style={{ transformStyle: 'preserve-3d' }}
          >
            {/* HOURS 3D CHAMBER */}
            <div
              style={{
                transform: 'translateZ(30px)',
                boxShadow: `0 14px 30px -10px ${themeConfig.hourGlow}, inset 0 2px 4px rgba(255,255,255,0.25), inset 0 -4px 8px rgba(0,0,0,0.6)`,
              }}
              className={`relative px-4 sm:px-6 py-3 sm:py-4 rounded-2xl bg-gradient-to-b from-[#111f42] to-[#080f24] border-2 ${themeConfig.hourBorder} text-center min-w-[85px] sm:min-w-[125px] md:min-w-[145px] overflow-hidden group`}
            >
              {/* Glass Glare Line */}
              <div className="pointer-events-none absolute inset-x-0 top-0 h-1/2 bg-gradient-to-b from-white/15 to-transparent rounded-t-xl" />
              {/* 3D Digit Cutout */}
              <div
                className={`font-mono font-black text-3xl sm:text-5xl md:text-6xl tracking-tight text-transparent bg-clip-text bg-gradient-to-br ${themeConfig.hourGradient} drop-shadow-[0_4px_12px_${themeConfig.hourGlow}] tabular-nums select-all`}
              >
                {displayHours}
              </div>
              <div className="text-[9px] sm:text-[10px] font-bold uppercase tracking-widest text-cyan-300/80 mt-1">
                Hours
              </div>
            </div>

            {/* 3D PULSING COLON 1 */}
            <div
              style={{ transform: 'translateZ(40px)' }}
              className="flex flex-col gap-2.5 sm:gap-3 items-center justify-center"
            >
              <div
                style={{
                  backgroundColor: themeConfig.colonColor,
                  boxShadow: `0 0 16px ${themeConfig.colonColor}, 0 0 30px ${themeConfig.colonColor}`,
                }}
                className="w-2 sm:w-3 h-2 sm:h-3 rounded-full animate-pulse"
              />
              <div
                style={{
                  backgroundColor: themeConfig.colonColor,
                  boxShadow: `0 0 16px ${themeConfig.colonColor}, 0 0 30px ${themeConfig.colonColor}`,
                }}
                className="w-2 sm:w-3 h-2 sm:h-3 rounded-full animate-pulse"
              />
            </div>

            {/* MINUTES 3D CHAMBER */}
            <div
              style={{
                transform: 'translateZ(30px)',
                boxShadow: `0 14px 30px -10px ${themeConfig.minGlow}, inset 0 2px 4px rgba(255,255,255,0.25), inset 0 -4px 8px rgba(0,0,0,0.6)`,
              }}
              className={`relative px-4 sm:px-6 py-3 sm:py-4 rounded-2xl bg-gradient-to-b from-[#111f42] to-[#080f24] border-2 ${themeConfig.minBorder} text-center min-w-[85px] sm:min-w-[125px] md:min-w-[145px] overflow-hidden group`}
            >
              <div className="pointer-events-none absolute inset-x-0 top-0 h-1/2 bg-gradient-to-b from-white/15 to-transparent rounded-t-xl" />
              <div
                className={`font-mono font-black text-3xl sm:text-5xl md:text-6xl tracking-tight text-transparent bg-clip-text bg-gradient-to-br ${themeConfig.minGradient} drop-shadow-[0_4px_12px_${themeConfig.minGlow}] tabular-nums select-all`}
              >
                {displayMinutes}
              </div>
              <div className="text-[9px] sm:text-[10px] font-bold uppercase tracking-widest text-emerald-300/80 mt-1">
                Minutes
              </div>
            </div>

            {/* 3D PULSING COLON 2 */}
            <div
              style={{ transform: 'translateZ(40px)' }}
              className="flex flex-col gap-2.5 sm:gap-3 items-center justify-center"
            >
              <div
                style={{
                  backgroundColor: themeConfig.colonColor,
                  boxShadow: `0 0 16px ${themeConfig.colonColor}, 0 0 30px ${themeConfig.colonColor}`,
                }}
                className="w-2 sm:w-3 h-2 sm:h-3 rounded-full animate-pulse"
              />
              <div
                style={{
                  backgroundColor: themeConfig.colonColor,
                  boxShadow: `0 0 16px ${themeConfig.colonColor}, 0 0 30px ${themeConfig.colonColor}`,
                }}
                className="w-2 sm:w-3 h-2 sm:h-3 rounded-full animate-pulse"
              />
            </div>

            {/* SECONDS 3D CHAMBER */}
            <div
              style={{
                transform: 'translateZ(30px)',
                boxShadow: `0 14px 30px -10px ${themeConfig.secGlow}, inset 0 2px 4px rgba(255,255,255,0.25), inset 0 -4px 8px rgba(0,0,0,0.6)`,
              }}
              className={`relative px-4 sm:px-6 py-3 sm:py-4 rounded-2xl bg-gradient-to-b from-[#111f42] to-[#080f24] border-2 ${themeConfig.secBorder} text-center min-w-[85px] sm:min-w-[125px] md:min-w-[145px] overflow-hidden group`}
            >
              <div className="pointer-events-none absolute inset-x-0 top-0 h-1/2 bg-gradient-to-b from-white/15 to-transparent rounded-t-xl" />
              <div
                className={`font-mono font-black text-3xl sm:text-5xl md:text-6xl tracking-tight text-transparent bg-clip-text bg-gradient-to-br ${themeConfig.secGradient} drop-shadow-[0_4px_12px_${themeConfig.secGlow}] tabular-nums select-all`}
              >
                {displaySeconds}
              </div>
              <div className="text-[9px] sm:text-[10px] font-bold uppercase tracking-widest text-pink-300/80 mt-1">
                Seconds
              </div>
            </div>

            {/* AM / PM 3D BADGE (if in 12H mode) */}
            {!is24Hour && (
              <div
                style={{
                  transform: 'translateZ(35px)',
                  boxShadow: '0 8px 20px -6px rgba(0,0,0,0.6)',
                }}
                className={`flex flex-col items-center justify-center px-3 sm:px-4 py-2 sm:py-3 rounded-xl border font-mono font-black text-xs sm:text-sm tracking-wider uppercase ${themeConfig.badgeBg}`}
              >
                <span>{isPm ? 'PM' : 'AM'}</span>
                <span className="text-[8px] font-semibold text-slate-400 tracking-normal mt-0.5">
                  Daylight
                </span>
              </div>
            )}
          </div>

          {/* 60-Second Linear Neon Track Gauge */}
          <div className="w-full max-w-xl mt-4 sm:mt-5 px-2">
            <div className="flex items-center justify-between text-[10px] font-mono text-slate-400 mb-1">
              <span className="flex items-center gap-1">
                <Sparkles className="w-2.5 h-2.5 text-cyan-400" />
                <span>Second Cadence</span>
              </span>
              <span className="font-bold text-white tabular-nums">
                {secondsRaw} / 60s ({Math.round(secondsProgressPercent)}%)
              </span>
            </div>

            <div className="h-1.5 sm:h-2 w-full rounded-full bg-[#050b1a] border border-white/10 overflow-hidden p-0.5 shadow-inner">
              <div
                style={{
                  width: `${secondsProgressPercent}%`,
                  transition: reducedMotion ? 'none' : 'width 0.8s cubic-bezier(0.4, 0, 0.2, 1)',
                  boxShadow: `0 0 12px ${themeConfig.accentColor}`,
                }}
                className={`h-full rounded-full bg-gradient-to-r ${themeConfig.hourGradient}`}
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default Colorful3DDigitalClock;
