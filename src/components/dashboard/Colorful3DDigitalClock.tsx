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
      rx: -y * 8,
      ry: x * 10,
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
            : `rotateX(${tilt.rx}deg) rotateY(${tilt.ry}deg) translateZ(${isHovering ? 4 : 0}px)`,
          transformStyle: 'preserve-3d',
          transition: isHovering
            ? 'transform 0.08s ease-out'
            : 'transform 0.3s cubic-bezier(0.16, 1, 0.3, 1)',
          background: 'var(--app-clock-bg)',
          borderColor: 'var(--app-clock-border)',
        }}
        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border shadow-[0_2px_10px_-4px_rgba(15,23,42,0.08)]"
      >
        {/* Hours */}
        <div
          style={{
            transform: 'translateZ(6px)',
            background: 'var(--app-clock-tile)',
            borderColor: 'var(--app-clock-border)',
            color: 'var(--app-text)',
          }}
          className="px-2 py-1 rounded-lg border shadow-[0_1px_2px_rgba(15,23,42,0.05)]"
        >
          <span className="font-mono font-bold text-base sm:text-lg leading-none tracking-tight tabular-nums">
            {displayHours}
          </span>
        </div>

        {/* Colon */}
        <div className="flex flex-col gap-1 items-center justify-center px-0.5">
          <span
            className={`w-1 h-1 rounded-full ${reducedMotion ? '' : 'animate-pulse'}`}
            style={{ background: 'var(--app-primary)' }}
          />
          <span
            className={`w-1 h-1 rounded-full ${reducedMotion ? '' : 'animate-pulse'}`}
            style={{ background: 'var(--app-primary)' }}
          />
        </div>

        {/* Minutes */}
        <div
          style={{
            transform: 'translateZ(6px)',
            background: 'var(--app-clock-tile)',
            borderColor: 'var(--app-clock-border)',
            color: 'var(--app-text)',
          }}
          className="px-2 py-1 rounded-lg border shadow-[0_1px_2px_rgba(15,23,42,0.05)]"
        >
          <span className="font-mono font-bold text-base sm:text-lg leading-none tracking-tight tabular-nums">
            {displayMinutes}
          </span>
        </div>

        {/* Colon */}
        <div className="flex flex-col gap-1 items-center justify-center px-0.5">
          <span
            className={`w-1 h-1 rounded-full ${reducedMotion ? '' : 'animate-pulse'}`}
            style={{ background: 'var(--app-primary)' }}
          />
          <span
            className={`w-1 h-1 rounded-full ${reducedMotion ? '' : 'animate-pulse'}`}
            style={{ background: 'var(--app-primary)' }}
          />
        </div>

        {/* Seconds */}
        <div
          style={{
            transform: 'translateZ(6px)',
            background: 'var(--app-primary-soft)',
            borderColor: 'var(--app-primary-border)',
            color: 'var(--app-primary)',
          }}
          className="px-2 py-1 rounded-lg border shadow-[0_1px_2px_rgba(15,23,42,0.04)]"
        >
          <span className="font-mono font-bold text-base sm:text-lg leading-none tracking-tight tabular-nums">
            {displaySeconds}
          </span>
        </div>

        {/* AM / PM */}
        <div
          style={{
            transform: 'translateZ(8px)',
            background: 'var(--app-primary)',
            color: 'var(--app-primary-text)',
          }}
          className="ml-0.5 px-1.5 py-1 rounded-md font-mono font-bold text-[10px] leading-none uppercase tracking-wide"
        >
          {isPm ? 'PM' : 'AM'}
        </div>
      </div>
    </div>
  );
};

export default Colorful3DDigitalClock;
