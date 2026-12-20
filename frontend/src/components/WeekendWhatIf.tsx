import { CalendarClock, RefreshCw } from 'lucide-react';
import { useMemo } from 'react';
import type { ScoreEvaluationSnapshot, SlotLabel, WeekDateInfo } from '../types/contract';
import { deriveScoreSummary } from '../lib/slots';
import { explainWeekendChange } from '../lib/insights';
import { ErrorNotice } from './ErrorNotice';
import { ScoreComparison } from './ScoreComparison';

interface WeekendWhatIfProps {
  originalPlan: readonly SlotLabel[];
  revisedPlan: readonly SlotLabel[];
  weekendEvaluation: ScoreEvaluationSnapshot | null;
  weekendLoading: boolean;
  weekendError: unknown;
  weekInfos: readonly WeekDateInfo[];
  reducedMotion: boolean;
  onRun: () => void;
  onHide: () => void;
}

export function WeekendWhatIf({
  originalPlan,
  revisedPlan,
  weekendEvaluation,
  weekendLoading,
  weekendError,
  weekInfos,
  reducedMotion,
  onRun,
  onHide,
}: WeekendWhatIfProps) {
  const result = weekendEvaluation?.response ?? null;

  const headline = useMemo(() => {
    if (!result) return '';
    const origFit = deriveScoreSummary(result.original).sessionsThatFit;
    const revFit = deriveScoreSummary(result.revised).sessionsThatFit;
    if (origFit > revFit) {
      return `${origFit - revFit} more ${origFit - revFit === 1 ? 'session fits' : 'sessions fit'} with the original plan.`;
    }
    if (revFit > origFit) {
      return `${revFit - origFit} more ${revFit - origFit === 1 ? 'session fits' : 'sessions fit'} with the revised plan.`;
    }
    return 'Both plans fit the same number of sessions.';
  }, [result]);

  return (
    <section className="whatIf" aria-labelledby="whatif-title">
      {!result && (
        <div className="whatIf__prompt">
          <div className="whatIf__icon" aria-hidden="true">
            <CalendarClock size={22} />
          </div>
          <div className="whatIf__copy">
            <h3 id="whatif-title">What if weekends become busy?</h3>
            <p>
              Try a different guess about the last two weeks: only Saturday and Sunday mornings
              are busy. Your frozen plans stay exactly the same.
            </p>
            {weekendError ? (
              <ErrorNotice
                title="The weekend scenario could not be checked."
                error={weekendError}
                onRetry={onRun}
                retryLabel="Try again"
              />
            ) : (
              <button
                type="button"
                className="btn btn--ghost btn--small"
                data-testid="weekend-counterexample-btn"
                onClick={onRun}
                disabled={weekendLoading}
              >
                {weekendLoading ? (
                  <>
                    <RefreshCw size={14} className="spin" aria-hidden="true" /> Checking the weekend
                    pattern…
                  </>
                ) : (
                  <>
                    <CalendarClock size={15} aria-hidden="true" /> What if weekends become busy?
                  </>
                )}
              </button>
            )}
          </div>
        </div>
      )}

      {result && weekendEvaluation && (
        <div className="whatIf__result" data-testid="weekend-result">
          <div className="whatIf__resultHead">
            <div>
              <span className="whatIf__flag">Separate what-if scenario</span>
              <h3 id="whatif-title">What if weekends become busy?</h3>
              <p>
                These two weeks now block only <strong>Saturday and Sunday at 10:00</strong>. The
                frozen plans did not change. Your first test result above is still the same.
              </p>
            </div>
            <button type="button" className="btn btn--quiet btn--small" onClick={onHide}>
              Hide scenario
            </button>
          </div>

          <p className="whatIf__headline">{headline}</p>

          <ScoreComparison
            original={result.original}
            revised={result.revised}
            originalPlan={originalPlan}
            revisedPlan={revisedPlan}
            weekInfos={weekInfos}
            weekOffset={4}
            reducedMotion={reducedMotion}
            originalTestId="weekend-score-original"
            revisedTestId="weekend-score-revised"
          />

          <p className="whatIf__explain">
            {explainWeekendChange(
              deriveScoreSummary(result.original).sessionsThatFit,
              deriveScoreSummary(result.revised).sessionsThatFit,
              deriveScoreSummary(result.revised).sessionsMissed
            )}
          </p>
        </div>
      )}
    </section>
  );
}
