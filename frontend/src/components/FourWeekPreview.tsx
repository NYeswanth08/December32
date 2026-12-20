import { useEffect, useMemo, useState } from 'react';
import type {
  ScheduleScore,
  SlotLabel,
  WeekDateInfo,
} from '../types/contract';
import { DAYS, SLOTS_BY_DAY, deriveScoreSummary, getSlotDay } from '../lib/slots';
import { useCountUp } from '../hooks/useCountUp';
import { WeekLegend } from './WeekGrid';

interface FourWeekPreviewProps {
  originalPlan: readonly SlotLabel[];
  planningWeeks: readonly (readonly SlotLabel[])[];
  originalScore: ScheduleScore;
  weekInfos: readonly WeekDateInfo[];
  reducedMotion: boolean;
}

export function FourWeekPreview({
  originalPlan,
  planningWeeks,
  originalScore,
  weekInfos,
  reducedMotion,
}: FourWeekPreviewProps) {
  const [visibleCount, setVisibleCount] = useState(reducedMotion ? 4 : 1);
  const done = visibleCount >= 4;

  useEffect(() => {
    if (reducedMotion) {
      setVisibleCount(4);
      return;
    }
    setVisibleCount(1);
    const timers = [2, 3, 4].map((count) =>
      window.setTimeout(() => setVisibleCount((prev) => Math.max(prev, count)), (count - 1) * 520)
    );
    return () => timers.forEach((id) => window.clearTimeout(id));
  }, [reducedMotion, originalScore]);

  const planSet = useMemo(() => new Set<string>(originalPlan), [originalPlan]);
  const summary = useMemo(() => deriveScoreSummary(originalScore), [originalScore]);
  const fitsShown = useCountUp(summary.sessionsThatFit, reducedMotion);
  const fitDayNames = Array.from(
    new Set(originalPlan.map((slot) => getSlotDay(slot)))
  );

  return (
    <div className="fourWeeksBlock">
      <div className="fourWeeks" data-testid="four-week-preview">
        {[0, 1, 2, 3].map((weekIdx) => {
          const info = weekInfos[weekIdx];
          const conflicts = originalScore.conflicts_by_week[weekIdx] ?? [];
          const busy = planningWeeks[weekIdx] ?? [];
          const busySet = new Set<string>(busy);
          const conflictSet = new Set<string>(conflicts);
          const fits = 5 - conflicts.length;
          const visible = weekIdx < visibleCount;

          return (
            <div
              key={weekIdx}
              className={`miniWeek${visible ? ' is-visible' : ''}${
                conflicts.length > 0 ? ' miniWeek--hasConflict' : ''
              }`}
              data-testid={`mini-week-${weekIdx + 1}`}
              data-visible={visible ? 'true' : 'false'}
              aria-label={`Week ${weekIdx + 1}, ${info?.label ?? ''}: ${fits} of 5 planned sessions fit`}
            >
              <div className="miniWeek__head">
                <span className="miniWeek__title">Week {weekIdx + 1}</span>
                <span className="miniWeek__dates">{info?.shortLabel}</span>
              </div>
              <div className="miniWeek__grid" aria-hidden="true">
                {DAYS.map((day) => (
                  <div className="miniWeek__col" key={day}>
                    <span className="miniWeek__day">{day.slice(0, 1)}</span>
                    {SLOTS_BY_DAY[day].map((slot) => {
                      const planned = planSet.has(slot);
                      const isConflict = planned && conflictSet.has(slot);
                      const isBusy = busySet.has(slot);
                      let stateClass = 'miniCell';
                      let mark = '';
                      if (isConflict) {
                        stateClass += ' miniCell--conflict';
                        mark = '!';
                      } else if (planned) {
                        stateClass += ' miniCell--study';
                      } else if (isBusy) {
                        stateClass += ' miniCell--busy';
                      }
                      return (
                        <span
                          key={slot}
                          className={stateClass}
                          title={`${slot}${isConflict ? ' — collision' : planned ? ' — study' : isBusy ? ' — busy' : ''}`}
                        >
                          {visible && mark ? mark : ''}
                        </span>
                      );
                    })}
                  </div>
                ))}
              </div>
              <div className="miniWeek__foot">
                <span className={`miniWeek__count${conflicts.length > 0 ? ' is-warn' : ''}`}>
                  {fits} of 5 fit
                </span>
              </div>
            </div>
          );
        })}
      </div>

      <WeekLegend />

      <div className="realityRow">
        <div className="realityCount" data-testid="reality-count">
          <span className="realityCount__big tabular">{fitsShown}</span>
          <span className="realityCount__of tabular">of {summary.sessionsPlanned}</span>
          <span className="realityCount__label">planned sessions fit in the first four weeks</span>
        </div>
        {!done && !reducedMotion && (
          <button
            type="button"
            className="btn btn--quiet btn--small"
            onClick={() => setVisibleCount(4)}
          >
            Skip animation
          </button>
        )}
      </div>

      <p className="srOnly" aria-live="polite">
        {done
          ? `All four weeks shown. ${summary.sessionsThatFit} of ${summary.sessionsPlanned} sessions fit. Planned days: ${fitDayNames.join(', ')}.`
          : 'Revealing the first four weeks.'}
      </p>
    </div>
  );
}
