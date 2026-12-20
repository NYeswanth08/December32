import { useCallback, useEffect, useRef, useState } from 'react';

interface DeskCalendarProps {
  paused: boolean;
  reducedMotion: boolean;
}

type SheetPhase = 'front' | 'tearing' | 'revealed';

const TEAR_DURATION_MS = 1100;
const AUTO_START_MS = 950;

export function DeskCalendar({ paused, reducedMotion }: DeskCalendarProps) {
  const [phase, setPhase] = useState<SheetPhase>(reducedMotion ? 'revealed' : 'front');
  const [runId, setRunId] = useState(0);
  const timersRef = useRef<number[]>([]);
  const rootRef = useRef<HTMLDivElement | null>(null);

  const clearTimers = useCallback(() => {
    for (const id of timersRef.current) window.clearTimeout(id);
    timersRef.current = [];
  }, []);

  const tear = useCallback(
    (delay = 0) => {
      clearTimers();
      if (reducedMotion) {
        setPhase('revealed');
        return;
      }
      setPhase('front');
      setRunId((value) => value + 1);
      const startId = window.setTimeout(() => {
        setPhase('tearing');
        const endId = window.setTimeout(() => setPhase('revealed'), TEAR_DURATION_MS);
        timersRef.current.push(endId);
      }, Math.max(30, delay));
      timersRef.current.push(startId);
    },
    [clearTimers, reducedMotion]
  );

  const pausedRef = useRef(paused);
  pausedRef.current = paused;

  useEffect(() => {
    clearTimers();
    if (reducedMotion || pausedRef.current) {
      setPhase('revealed');
      return clearTimers;
    }
    setPhase('front');
    setRunId((value) => value + 1);
    const startId = window.setTimeout(() => {
      setPhase('tearing');
      const endId = window.setTimeout(() => setPhase('revealed'), TEAR_DURATION_MS);
      timersRef.current.push(endId);
    }, AUTO_START_MS);
    timersRef.current.push(startId);
    return clearTimers;
  }, [reducedMotion, clearTimers]);

  useEffect(() => {
    if (reducedMotion || paused) {
      clearTimers();
      setPhase('revealed');
    }
  }, [paused, reducedMotion, clearTimers]);

  const handleReplay = useCallback(() => {
    tear(20);
  }, [tear]);

  const handlePointerMove = useCallback(
    (event: React.PointerEvent<HTMLDivElement>) => {
      if (paused || reducedMotion) return;
      const el = rootRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return;
      const px = (event.clientX - rect.left) / rect.width - 0.5;
      const py = (event.clientY - rect.top) / rect.height - 0.5;
      el.style.setProperty('--tilt-y', `${(px * 9).toFixed(2)}deg`);
      el.style.setProperty('--tilt-x', `${(-py * 7).toFixed(2)}deg`);
    },
    [paused, reducedMotion]
  );

  const handlePointerLeave = useCallback(() => {
    const el = rootRef.current;
    if (!el) return;
    el.style.setProperty('--tilt-y', '0deg');
    el.style.setProperty('--tilt-x', '0deg');
  }, []);

  const revealed = phase === 'revealed';

  return (
    <div className="deskCalendarStage">
      <div
        ref={rootRef}
        className={`deskCalendar${paused || reducedMotion ? ' is-still' : ''}`}
        role="button"
        tabIndex={0}
        aria-label="December 32 tear-off calendar. Activate to replay the page tear."
        data-testid="desk-calendar"
        data-revealed={revealed ? 'true' : 'false'}
        onClick={handleReplay}
        onKeyDown={(event) => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            handleReplay();
          }
        }}
        onPointerMove={handlePointerMove}
        onPointerLeave={handlePointerLeave}
      >
        <div className="deskCalendar__float">
          <div className="deskCalendar__inner">
            <div className="deskCalendar__rings" aria-hidden="true">
              {[0, 1, 2, 3, 4].map((i) => (
                <span key={i} className="deskCalendar__ring" />
              ))}
            </div>

            <div className="deskCalendar__board">
              <div className="deskCalendar__header">
                <span className="deskCalendar__month">December</span>
                <span className="deskCalendar__year">2027</span>
              </div>
              <div className="deskCalendar__body">
                <div className="deskCalendar__weekday">One extra day</div>
                <div className="deskCalendar__dayWrap">
                  <div className="deskCalendar__number" aria-label="Day 32">
                    32
                  </div>
                  <svg
                    className="deskCalendar__circle"
                    viewBox="0 0 220 130"
                    fill="none"
                    aria-hidden="true"
                  >
                    <path
                      d="M52 66 C56 28, 150 14, 184 46 C204 66, 188 102, 132 112 C74 122, 24 96, 36 60 C42 40, 68 26, 96 22"
                      stroke="#D9553F"
                      strokeWidth="5"
                      strokeLinecap="round"
                    />
                  </svg>
                </div>
                <p className="deskCalendar__tagline">
                  One extra day to test your New Year&apos;s resolution.
                </p>
                <div className="deskCalendar__meta">
                  <span>5 hrs / week</span>
                  <i aria-hidden="true" />
                  <span>4 weeks to plan</span>
                  <i aria-hidden="true" />
                  <span>2 weeks to test</span>
                </div>
              </div>
            </div>

            {phase !== 'revealed' && (
              <div
                key={runId}
                className={`deskCalendar__sheet${phase === 'tearing' ? ' is-tearing' : ''}`}
                aria-hidden="true"
              >
                <div className="deskCalendar__header deskCalendar__header--front">
                  <span className="deskCalendar__month">December</span>
                  <span className="deskCalendar__year">2026</span>
                </div>
                <div className="deskCalendar__body">
                  <div className="deskCalendar__weekday">Thursday</div>
                  <div className="deskCalendar__dayWrap">
                    <div className="deskCalendar__number deskCalendar__number--front">31</div>
                  </div>
                  <p className="deskCalendar__tagline">Tomorrow, everything changes.</p>
                </div>
                <div className="deskCalendar__curl" />
              </div>
            )}
          </div>
          <div className="deskCalendar__shadow" aria-hidden="true" />
        </div>
      </div>
      <p className="deskCalendar__hint">
        <span aria-hidden="true">↻</span> Click or tap the calendar to replay the page tear
      </p>
    </div>
  );
}
