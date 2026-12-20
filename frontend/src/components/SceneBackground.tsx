import { useEffect, useRef } from 'react';

interface SceneBackgroundProps {
  paused: boolean;
  reducedMotion: boolean;
}

interface Snowflake {
  x: number;
  y: number;
  radius: number;
  speed: number;
  drift: number;
  phase: number;
  opacity: number;
}

const STARS = Array.from({ length: 46 }, (_, i) => {
  const x = (i * 37.13 + (i % 5) * 11.7) % 100;
  const y = (i * 17.71 + (i % 7) * 5.3) % 62;
  const size = i % 9 === 0 ? 2.2 : i % 4 === 0 ? 1.6 : 1.1;
  const delay = (i % 11) * 0.45;
  const duration = 3.2 + (i % 5) * 0.7;
  return { x, y, size, delay, duration };
});

const PINES = [
  { x: 26, h: 92, w: 30 },
  { x: 62, h: 130, w: 42 },
  { x: 108, h: 84, w: 28 },
  { x: 146, h: 112, w: 38 },
  { x: 196, h: 76, w: 26 },
  { x: 238, h: 106, w: 36 },
  { x: 286, h: 90, w: 30 },
  { x: 332, h: 132, w: 44 },
  { x: 384, h: 82, w: 28 },
  { x: 426, h: 112, w: 38 },
  { x: 474, h: 94, w: 32 },
  { x: 520, h: 126, w: 42 },
  { x: 570, h: 84, w: 28 },
  { x: 614, h: 104, w: 36 },
  { x: 660, h: 88, w: 30 },
  { x: 704, h: 120, w: 40 },
];

function Pine({ x, h, w }: { x: number; h: number; w: number }) {
  const top = 180 - h;
  const tiers = [
    `M${x} ${top} L${x + w * 0.34} ${top + h * 0.38} L${x - w * 0.34} ${top + h * 0.38} Z`,
    `M${x} ${top + h * 0.24} L${x + w * 0.5} ${top + h * 0.68} L${x - w * 0.5} ${top + h * 0.68} Z`,
    `M${x} ${top + h * 0.48} L${x + w * 0.64} ${top + h * 0.94} L${x - w * 0.64} ${top + h * 0.94} Z`,
    `M${x - 3} ${top + h * 0.9} h6 v${h * 0.1} h-6 Z`,
  ];
  return (
    <g>
      {tiers.map((d, i) => (
        <path key={i} d={d} fill="url(#pineGradient)" />
      ))}
    </g>
  );
}

function Snowfall({ paused, reducedMotion }: { paused: boolean; reducedMotion: boolean }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const pausedRef = useRef(paused);
  pausedRef.current = paused;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let ctx: CanvasRenderingContext2D | null = null;
    try {
      ctx = canvas.getContext('2d');
    } catch {
      ctx = null;
    }
    if (!ctx) return;

    const context = ctx;
    let width = 0;
    let height = 0;
    let flakes: Snowflake[] = [];
    let frame: number | null = null;
    let lastTime = 0;
    let visible = typeof document === 'undefined' ? true : !document.hidden;

    const buildFlakes = () => {
      const count = reducedMotion ? 0 : width < 640 ? 26 : width < 1100 ? 48 : 74;
      flakes = Array.from({ length: count }, (_, i) => {
        const seeded = (i * 9301 + 49297) % 233280;
        const r = seeded / 233280;
        return {
          x: r * width,
          y: ((i * 47) % 100) / 100 * height,
          radius: 1 + (i % 4) * 0.55,
          speed: 12 + (i % 7) * 5,
          drift: 6 + (i % 5) * 3,
          phase: i * 0.7,
          opacity: 0.28 + (i % 4) * 0.16,
        };
      });
    };

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      width = Math.max(1, rect.width);
      height = Math.max(1, rect.height);
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      context.setTransform(dpr, 0, 0, dpr, 0, 0);
      buildFlakes();
      if (reducedMotion || pausedRef.current || !visible) {
        context.clearRect(0, 0, width, height);
      }
    };

    resize();
    const onResize = () => resize();
    const onVisibility = () => {
      visible = !document.hidden;
      lastTime = 0;
    };
    window.addEventListener('resize', onResize);
    document.addEventListener('visibilitychange', onVisibility);

    const raf =
      typeof window.requestAnimationFrame === 'function'
        ? window.requestAnimationFrame.bind(window)
        : (cb: FrameRequestCallback) => window.setTimeout(() => cb(Date.now()), 16);
    const caf =
      typeof window.cancelAnimationFrame === 'function'
        ? window.cancelAnimationFrame.bind(window)
        : (id: number) => window.clearTimeout(id);

    const loop = (now: number) => {
      frame = raf(loop);
      if (!visible) return;
      if (reducedMotion || pausedRef.current) {
        context.clearRect(0, 0, width, height);
        lastTime = now;
        return;
      }
      const delta = lastTime === 0 ? 0 : Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;
      context.clearRect(0, 0, width, height);
      const seconds = now / 1000;
      for (const flake of flakes) {
        flake.y += flake.speed * delta;
        if (flake.y > height + 6) {
          flake.y = -6;
          flake.x = (flake.x + 137) % width;
        }
        const swayX = flake.x + Math.sin(seconds * 0.55 + flake.phase) * flake.drift;
        context.beginPath();
        context.arc(swayX, flake.y, flake.radius, 0, Math.PI * 2);
        context.fillStyle = `rgba(244, 250, 255, ${flake.opacity})`;
        context.fill();
      }
    };

    if (!reducedMotion) {
      frame = raf(loop);
    }

    return () => {
      if (frame !== null) caf(frame);
      window.removeEventListener('resize', onResize);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [reducedMotion]);

  return <canvas ref={canvasRef} className="scene__snow" aria-hidden="true" />;
}

export function SceneBackground({ paused, reducedMotion }: SceneBackgroundProps) {
  const frozen = paused || reducedMotion;
  return (
    <div
      className={`scene${frozen ? ' is-frozen' : ''}`}
      aria-hidden="true"
      data-testid="winter-scene"
      data-paused={frozen ? 'true' : 'false'}
    >
      <div className="scene__sky" />
      <div className="scene__aurora scene__aurora--one" />
      <div className="scene__aurora scene__aurora--two" />
      <div className="scene__aurora scene__aurora--three" />

      <svg className="scene__stars" viewBox="0 0 100 100" preserveAspectRatio="none">
        {STARS.map((star, i) => (
          <circle
            key={i}
            cx={star.x}
            cy={star.y}
            r={star.size / 14}
            fill="#F4FAFF"
            className="scene__star"
            style={{
              animationDelay: `${star.delay}s`,
              animationDuration: `${star.duration}s`,
            }}
          />
        ))}
      </svg>

      <svg
        className="scene__mountains scene__mountains--far"
        viewBox="0 0 1200 380"
        preserveAspectRatio="none"
      >
        <path
          d="M0 380 L0 236 L118 160 L212 218 L330 120 L438 202 L560 104 L676 196 L798 128 L902 206 L1032 142 L1130 210 L1200 168 L1200 380 Z"
          fill="#0d2340"
        />
        <path
          d="M438 202 L486 164 L530 196 L560 104 L590 134 L624 122 L676 196 Z"
          fill="#153354"
          opacity="0.7"
        />
      </svg>

      <svg
        className="scene__mountains scene__mountains--near"
        viewBox="0 0 1200 320"
        preserveAspectRatio="none"
      >
        <path
          d="M0 320 L0 270 L140 222 L260 258 L398 196 L520 250 L648 186 L770 248 L902 206 L1040 252 L1140 226 L1200 244 L1200 320 Z"
          fill="#0a1d35"
        />
      </svg>

      <svg
        className="scene__pines"
        viewBox="0 0 740 180"
        preserveAspectRatio="xMidYMax slice"
      >
        <defs>
          <linearGradient id="pineGradient" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#08182d" />
            <stop offset="100%" stopColor="#050f1d" />
          </linearGradient>
        </defs>
        {PINES.map((pine, i) => (
          <Pine key={i} x={pine.x} h={pine.h} w={pine.w} />
        ))}
      </svg>

      <Snowfall paused={paused} reducedMotion={reducedMotion} />
      <div className="scene__vignette" />
    </div>
  );
}
