import React, { useState, useEffect } from 'react';

interface Colorful3DDigitalClockProps {
  reducedMotion?: boolean;
}

export const Colorful3DDigitalClock: React.FC<Colorful3DDigitalClockProps> = ({
  reducedMotion = false,
}) => {
  const [time, setTime] = useState<Date>(() => new Date());
  const [tilt, setTilt] = useState<{ rx: number; ry: number }>({ rx: 0, ry: 0 });
  const [isHovering, setIsHovering] = useState<boolean>(false);

  useEffect(() => {
    const interval = setInterval(() => setTime(new Date()), 1000);
    return () => clearInterval(interval);
  }, []);

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (reducedMotion) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = (e.clientX - rect.left) / rect.width - 0.5;
    const y = (e.clientY - rect.top) / rect.height - 0.5;
    setTilt({
      rx: -y * 10,
      ry: x * 12,
    });
  };

  const handleMouseLeave = () => {
    setTilt({ rx: 0, ry: 0 });
    setIsHovering(false);
  };

  const handleMouseEnter = () => {
    if (!reducedMotion) setIsHovering(true);
  };

  const hoursRaw = time.getHours();
  const minutesRaw = time.getMinutes();
  const secondsRaw = time.getSeconds();

  const isPm = hoursRaw >= 12;
  const displayHours = String(hoursRaw % 12 || 12).padStart(2, '0');
  const displayMinutes = String(minutesRaw).padStart(2, '0');
  const displaySeconds = String(secondsRaw).padStart(2, '0');

  return (
    <div
      onMouseMove={handleMouseMove}
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
      style={{ perspective: '700px' }}
      className="inline-flex select-none"
    >
      <div
        style={{
          transform: reducedMotion
            ? 'none'
            : `rotateX(${tilt.rx}deg) rotateY(${tilt.ry}deg) translateZ(${isHovering ? 6 : 0}px)`,
          transformStyle: 'preserve-3d',
          transition: isHovering
            ? 'transform 0.08s ease-out'
            : 'transform 0.35s cubic-bezier(0.16, 1, 0.3, 1)',
        }}
        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#09122a]/90 backdrop-blur-md border border-cyan-400/25 shadow-[0_8px_20px_-8px_rgba(0,0,0,0.75),inset_0_1px_1px_rgba(255,255,255,0.12)]"
      >
        {/* Hours */}
        <div
          style={{
            transform: 'translateZ(10px)',
            boxShadow:
              '0 4px 12px -4px rgba(34,211,238,0.35), inset 0 1px 2px rgba(255,255,255,0.2), inset 0 -2px 4px rgba(0,0,0,0.55)',
          }}
          className="relative px-2 py-1 rounded-lg bg-gradient-to-b from-[#111f42] to-[#080f24] border border-cyan-400/45 overflow-hidden"
        >
          <div className="pointer-events-none absolute inset-x-0 top-0 h-1/2 bg-gradient-to-b from-white/15 to-transparent" />
          <span className="font-mono font-black text-lg sm:text-xl leading-none tracking-tight text-transparent bg-clip-text bg-gradient-to-br from-cyan-400 via-sky-300 to-blue-500 tabular-nums">
            {displayHours}
          </span>
        </div>

        {/* Colon */}
        <div className="flex flex-col gap-1 items-center justify-center px-0.5">
          <span className="w-1 h-1 rounded-full bg-sky-400 shadow-[0_0_6px_#38bdf8] animate-pulse" />
          <span className="w-1 h-1 rounded-full bg-sky-400 shadow-[0_0_6px_#38bdf8] animate-pulse" />
        </div>

        {/* Minutes */}
        <div
          style={{
            transform: 'translateZ(10px)',
            boxShadow:
              '0 4px 12px -4px rgba(52,211,153,0.35), inset 0 1px 2px rgba(255,255,255,0.2), inset 0 -2px 4px rgba(0,0,0,0.55)',
          }}
          className="relative px-2 py-1 rounded-lg bg-gradient-to-b from-[#111f42] to-[#080f24] border border-emerald-400/45 overflow-hidden"
        >
          <div className="pointer-events-none absolute inset-x-0 top-0 h-1/2 bg-gradient-to-b from-white/15 to-transparent" />
          <span className="font-mono font-black text-lg sm:text-xl leading-none tracking-tight text-transparent bg-clip-text bg-gradient-to-br from-emerald-400 via-teal-300 to-green-500 tabular-nums">
            {displayMinutes}
          </span>
        </div>

        {/* Colon */}
        <div className="flex flex-col gap-1 items-center justify-center px-0.5">
          <span className="w-1 h-1 rounded-full bg-sky-400 shadow-[0_0_6px_#38bdf8] animate-pulse" />
          <span className="w-1 h-1 rounded-full bg-sky-400 shadow-[0_0_6px_#38bdf8] animate-pulse" />
        </div>

        {/* Seconds */}
        <div
          style={{
            transform: 'translateZ(10px)',
            boxShadow:
              '0 4px 12px -4px rgba(236,72,153,0.35), inset 0 1px 2px rgba(255,255,255,0.2), inset 0 -2px 4px rgba(0,0,0,0.55)',
          }}
          className="relative px-2 py-1 rounded-lg bg-gradient-to-b from-[#111f42] to-[#080f24] border border-pink-400/45 overflow-hidden"
        >
          <div className="pointer-events-none absolute inset-x-0 top-0 h-1/2 bg-gradient-to-b from-white/15 to-transparent" />
          <span className="font-mono font-black text-lg sm:text-xl leading-none tracking-tight text-transparent bg-clip-text bg-gradient-to-br from-fuchsia-400 via-pink-400 to-rose-500 tabular-nums">
            {displaySeconds}
          </span>
        </div>

        {/* AM / PM */}
        <div
          style={{ transform: 'translateZ(12px)' }}
          className="ml-0.5 px-1.5 py-1 rounded-md bg-cyan-500/15 border border-cyan-400/35 text-cyan-300 font-mono font-bold text-[10px] leading-none uppercase"
        >
          {isPm ? 'PM' : 'AM'}
        </div>
      </div>
    </div>
  );
};

export default Colorful3DDigitalClock;
