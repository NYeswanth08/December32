import { useState } from 'react';
import { Check, X } from 'lucide-react';
import type { ScheduleScore, SlotLabel, WeekDateInfo } from '../types/contract';
import { deriveScoreSummary, getSlotDay } from '../lib/slots';
import { formatFullDate } from '../lib/timezone';
import { useCountUp } from '../hooks/useCountUp';

interface ScoreComparisonProps {
  original: ScheduleScore;
  revised: ScheduleScore;
  originalPlan?: readonly SlotLabel[];
  revisedPlan?: readonly SlotLabel[];
  weekInfos: readonly WeekDateInfo[];
  weekOffset: number;
  reducedMotion: boolean;
  originalLabel?: string;
  revisedLabel?: string;
  originalTestId?: string;
  revisedTestId?: string;
}

interface SelectedMiss {
  plan: 'original' | 'revised';
  weekIdx: number;
  slot: SlotLabel;
}

interface ScoreCardProps {
  variant: 'original' | 'revised';
  label: string;
  plan?: readonly SlotLabel[];
  score: ScheduleScore;
  testId?: string;
  weekInfos: readonly WeekDateInfo[];
  weekOffset: number;
  reducedMotion: boolean;
  isLeader: boolean;
  onInspect: (selected: SelectedMiss) => void;
}

function ScoreCard({
  variant,
  label,
  plan,
  score,
  testId,
  weekInfos,
  weekOffset,
  reducedMotion,
  isLeader,
  onInspect,
}: ScoreCardProps) {
  const summary = deriveScoreSummary(score);
  const fitShown = useCountUp(summary.sessionsThatFit, reducedMotion);
  const segments = Array.from({ length: summary.sessionsPlanned }, (_, index) => index);

  return (
    <article className={`scoreCard scoreCard--${variant}`}>
      <header className="scoreCard__head">
        <div>
          <span className="scoreCard__kicker">
            {variant === 'original' ? 'Keep your first idea' : 'Try the better timing'}
          </span>
          <h3>{label}</h3>
        </div>
        {isLeader && (
          <span className="scoreCard__badge">
            <Check size={13} aria-hidden="true" /> More sessions fit
          </span>
        )}
      </header>

      {plan && plan.length > 0 && (
        <p className="scoreCard__plan">{plan.join(' · ')}</p>
      )}

      <div
        className="scoreCard__big"
        data-testid={testId}
        aria-label={`${label}: ${summary.sessionsThatFit} of ${summary.sessionsPlanned} sessions fit`}
      >
        <span className="scoreCard__fit">{fitShown}</span>
        <span className="scoreCard__slash">/</span>
        <span className="scoreCard__planned">{summary.sessionsPlanned}</span>
        <span className="scoreCard__unit">sessions fit</span>
      </div>

      <div className="segBar" aria-hidden="true">
        {segments.map((index) => (
          <span
            key={index}
            className={`segBar__seg${index < summary.sessionsThatFit ? ' is-fit' : ' is-missed'}`}
            style={{ animationDelay: `${index * 45}ms` }}
          />
        ))}
      </div>

      <p className="scoreCard__meta">
        {summary.minutesPlannedPerWeek} min / week planned ·{' '}
        {summary.sessionsMissed === 0
          ? 'Every session fits.'
          : `${summary.sessionsMissed} missed · ${summary.minutesMissedTotal} minutes short across these weeks`}
      </p>

      <div className="scoreCard__weeks">
        {summary.sessionsByWeek.map((fit, weekIdx) => {
          const info = weekInfos[weekOffset + weekIdx];
          const weekNumber = info ? info.weekNumber : weekOffset + weekIdx + 1;
          const weekConflicts = summary.conflictsByWeek[weekIdx] ?? [];
          const missingMin = summary.missingMinutesByWeek[weekIdx] ?? 0;
          return (
            <div className="scoreWeek" key={weekIdx}>
              <div className="scoreWeek__head">
                <span>
                  Week {weekNumber}
                  {info ? ` · ${info.shortLabel}` : ''}
                </span>
                <span className="tabular">
                  {fit} of 5 fit{missingMin > 0 ? ` · ${missingMin} min short` : ''}
                </span>
              </div>
              {weekConflicts.length > 0 && (
                <div className="scoreWeek__chips">
                  {weekConflicts.map((slot) => (
                    <button
                      key={slot}
                      type="button"
                      className="conflictChip"
                      aria-label={`Inspect missed session: Week ${weekNumber} ${slot}`}
                      onClick={() => onInspect({ plan: variant, weekIdx, slot })}
                    >
                      {slot}
                    </button>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </article>
  );
}

export function ScoreComparison({
  original,
  revised,
  originalPlan,
  revisedPlan,
  weekInfos,
  weekOffset,
  reducedMotion,
  originalLabel = 'Original plan',
  revisedLabel = 'Revised plan',
  originalTestId,
  revisedTestId,
}: ScoreComparisonProps) {
  const [selected, setSelected] = useState<SelectedMiss | null>(null);
  const origSummary = deriveScoreSummary(original);
  const revSummary = deriveScoreSummary(revised);
  const leader =
    origSummary.sessionsThatFit > revSummary.sessionsThatFit
      ? 'original'
      : revSummary.sessionsThatFit > origSummary.sessionsThatFit
        ? 'revised'
        : null;

  let inspector = null;
  if (selected) {
    const planLabel = selected.plan === 'original' ? originalLabel : revisedLabel;
    const info = weekInfos[weekOffset + selected.weekIdx];
    const weekNumber = info ? info.weekNumber : weekOffset + selected.weekIdx + 1;
    const day = getSlotDay(selected.slot);
    const dateISO = info?.datesByDay[day];
    inspector = (
      <div className="missedInspector" data-testid="missed-session-inspector" role="status">
        <div>
          <strong>
            Missed session in the {planLabel.toLowerCase()}
          </strong>
          <p>
            Week {weekNumber}
            {info ? ` (${info.label})` : ''}: <strong>{selected.slot}</strong>
            {dateISO ? ` on ${formatFullDate(dateISO)}` : ''} did not fit because that time was
            already busy in the calendar data.
          </p>
        </div>
        <button
          type="button"
          className="iconBtn"
          aria-label="Close missed session details"
          onClick={() => setSelected(null)}
        >
          <X size={16} aria-hidden="true" />
        </button>
      </div>
    );
  }

  return (
    <div className="scoreBlock">
      <div className="scoreGrid">
        <ScoreCard
          variant="original"
          label={originalLabel}
          plan={originalPlan}
          score={original}
          testId={originalTestId}
          weekInfos={weekInfos}
          weekOffset={weekOffset}
          reducedMotion={reducedMotion}
          isLeader={leader === 'original'}
          onInspect={setSelected}
        />
        <ScoreCard
          variant="revised"
          label={revisedLabel}
          plan={revisedPlan}
          score={revised}
          testId={revisedTestId}
          weekInfos={weekInfos}
          weekOffset={weekOffset}
          reducedMotion={reducedMotion}
          isLeader={leader === 'revised'}
          onInspect={setSelected}
        />
      </div>
      {inspector}
    </div>
  );
}
