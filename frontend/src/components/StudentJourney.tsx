import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  CalendarDays,
  Clock,
  MoveRight,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
} from 'lucide-react';
import { STUDENT_DEMO_WEEKS } from '../data/fixtures';
import type { EvidenceEntry } from '../hooks/useExperiment';
import { useExperiment } from '../hooks/useExperiment';
import {
  conflictSentence,
  deltaHeadline,
  joinWords,
  listMissedSessions,
} from '../lib/insights';
import {
  DAY_FULL_NAMES,
  deriveScoreSummary,
  diffPlans,
  getSlotDay,
  getSlotStartTime,
  sortSlotsCanonically,
} from '../lib/slots';
import {
  DEFAULT_START_MONDAY,
  buildSixWeekDates,
  getBrowserTimeZone,
} from '../lib/timezone';
import type { ApiConnectionState, SlotLabel } from '../types/contract';
import { ErrorNotice } from './ErrorNotice';
import { FourWeekPreview } from './FourWeekPreview';
import { ScheduleExport } from './ScheduleExport';
import { ScoreComparison } from './ScoreComparison';
import { WeekendWhatIf } from './WeekendWhatIf';
import { PlanStrip, WeekGrid, WeekLegend } from './WeekGrid';

interface StudentJourneyProps {
  apiState: ApiConnectionState;
  fixtureMode: boolean;
  reducedMotion: boolean;
  onEvidence?: (entry: EvidenceEntry) => void;
  onExit: () => void;
  onTryPersonal: () => void;
}

type StudentStep = 'goal' | 'reality' | 'solution' | 'reveal';

const STEP_LABELS = ['Your goal', 'The reality', 'The better time', 'The big reveal'] as const;
const STEP_INDEX: Record<StudentStep, number> = {
  goal: 0,
  reality: 1,
  solution: 2,
  reveal: 3,
};

function timePeriodWord(slots: readonly SlotLabel[]): string {
  if (slots.length === 0) return '';
  const starts = slots.map((slot) => getSlotStartTime(slot));
  if (starts.every((t) => t === '10:00')) return 'mornings';
  if (starts.every((t) => t === '16:00')) return 'afternoons';
  if (starts.every((t) => t === '19:00' || t === '20:00')) return 'evenings';
  return 'time slots';
}

function scrollTop(reducedMotion: boolean) {
  if (typeof window === 'undefined' || typeof window.scrollTo !== 'function') return;
  try {
    window.scrollTo({ top: 0, behavior: reducedMotion ? 'auto' : 'smooth' });
  } catch {
    try {
      window.scrollTo(0, 0);
    } catch {
      // Ignore environments without scrolling.
    }
  }
}

export function StudentJourney({
  apiState,
  fixtureMode,
  reducedMotion,
  onEvidence,
  onExit,
  onTryPersonal,
}: StudentJourneyProps) {
  const [step, setStep] = useState<StudentStep>('goal');
  const timeZone = useMemo(() => getBrowserTimeZone(), []);
  const weekInfos = useMemo(
    () => buildSixWeekDates(DEFAULT_START_MONDAY, timeZone),
    [timeZone]
  );
  const rootRef = useRef<HTMLDivElement | null>(null);

  const {
    frozenPlan,
    holdoutEvaluation,
    weekendEvaluation,
    planLoading,
    planError,
    holdoutLoading,
    holdoutError,
    weekendLoading,
    weekendError,
    runPlan,
    runHoldout,
    runWeekend,
    resetPlan,
    clearWeekend,
  } = useExperiment({ apiState, fixtureMode, onEvidence });

  useEffect(() => {
    scrollTop(reducedMotion);
  }, [step, reducedMotion]);

  const goTo = useCallback((next: StudentStep) => setStep(next), []);

  const handleTestWeek = useCallback(async () => {
    const snapshot = await runPlan(STUDENT_DEMO_WEEKS.slice(0, 4));
    if (snapshot) goTo('reality');
  }, [runPlan, goTo]);

  const handleReveal = useCallback(async () => {
    const evaluation = await runHoldout(STUDENT_DEMO_WEEKS.slice(4, 6));
    if (evaluation) goTo('reveal');
  }, [runHoldout, goTo]);

  const handleReplay = useCallback(() => {
    resetPlan();
    goTo('goal');
  }, [resetPlan, goTo]);

  const planningWeeks = STUDENT_DEMO_WEEKS.slice(0, 4);
  const originalPlan = frozenPlan?.response.original ?? ['Mon 19:00', 'Tue 19:00', 'Wed 19:00', 'Thu 19:00', 'Fri 19:00'];
  const revisedPlan = frozenPlan?.response.revised ?? [];
  const week1Dates = weekInfos[0].datesByDay;

  const renderGoal = () => (
    <div className="storyPanel" data-testid="student-goal">
      <span className="storyKicker">Example · Fictional student</span>
      <h2 className="storyTitle">
        Meet one student and one very <em>reasonable plan.</em>
      </h2>
      <blockquote className="goalQuote">
        “I want to study cybersecurity for one hour every weekday.”
      </blockquote>
      <div className="goalMetaRow">
        <span className="commitPill">
          <Clock size={15} aria-hidden="true" /> 5 hours per week
        </span>
        <span className="commitPill">
          <CalendarDays size={15} aria-hidden="true" /> Monday to Friday · 7:00 PM
        </span>
      </div>
      <div className="goalCalendar">
        <PlanStrip slots={['Mon 19:00', 'Tue 19:00', 'Wed 19:00', 'Thu 19:00', 'Fri 19:00']} />
      </div>
      <p className="storyText">
        It looks tidy on paper: one hour of study each weekday evening. That is five one-hour
        sessions, or 300 minutes a week. Now let&apos;s see how this plan meets a real week.
      </p>
      {planError && (
        <ErrorNotice
          title="We could not check your week yet."
          error={planError}
          onRetry={() => void handleTestWeek()}
          testId="student-plan-error"
        />
      )}
      <div className="storyActions">
        <button
          type="button"
          className="btn btn--primary btn--lg"
          onClick={() => void handleTestWeek()}
          disabled={planLoading}
          data-testid="test-week-btn"
        >
          {planLoading ? (
            <>
              <RefreshCw size={17} className="spin" aria-hidden="true" /> Checking your week…
            </>
          ) : (
            <>
              Test my week <ArrowRight size={17} aria-hidden="true" />
            </>
          )}
        </button>
        <button type="button" className="btn btn--quiet" onClick={onExit}>
          Back to start
        </button>
      </div>
    </div>
  );

  const renderReality = () => {
    if (!frozenPlan) {
      return (
        <div className="storyPanel">
          <ErrorNotice
            title="There is no frozen plan to show yet."
            error="Go back and test the week again."
            onRetry={handleReplay}
            retryLabel="Back to the goal"
          />
        </div>
      );
    }
    const originalScore = frozenPlan.response.planning_weeks_1_to_4.original;
    const allConflicts = sortSlotsCanonically(originalScore.conflicts_by_week.flat());
    const summary = deriveScoreSummary(originalScore);

    return (
      <div className="storyPanel" data-testid="student-reality">
        <span className="storyKicker">Week-by-week check · Weeks 1–4</span>
        <h2 className="storyTitle">
          Life already has other <em>plans.</em>
        </h2>
        <p className="storyText">
          Your study sessions repeat at 7:00 PM, Monday to Friday. Watch the first four weeks
          reveal where busy time gets in the way.
        </p>

        <FourWeekPreview
          originalPlan={frozenPlan.response.original}
          planningWeeks={planningWeeks}
          originalScore={originalScore}
          weekInfos={weekInfos}
          reducedMotion={reducedMotion}
        />

        <div className="callout callout--coral">
          <strong>{conflictSentence(allConflicts)}</strong>
          <p>
            {summary.sessionsMissed > 0
              ? `College labs and travel take up ${summary.sessionsMissed} of the ${summary.sessionsPlanned} planned sessions. The other ${summary.sessionsThatFit} still fit.`
              : `All ${summary.sessionsPlanned} planned sessions fit in these four weeks.`}
          </p>
        </div>

        <div className="storyActions">
          <button
            type="button"
            className="btn btn--primary btn--lg"
            onClick={() => goTo('solution')}
            data-testid="find-better-time-btn"
          >
            Find a better time <ArrowRight size={17} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="btn btn--quiet"
            onClick={() => {
              resetPlan();
              goTo('goal');
            }}
          >
            <ArrowLeft size={16} aria-hidden="true" /> Back to the goal
          </button>
        </div>
      </div>
    );
  };

  const renderSolution = () => {
    if (!frozenPlan) {
      return (
        <div className="storyPanel">
          <ErrorNotice
            title="There is no frozen plan to show yet."
            error="Go back and test the week again."
            onRetry={handleReplay}
            retryLabel="Back to the goal"
          />
        </div>
      );
    }
    const planning = frozenPlan.response.planning_weeks_1_to_4;
    const originalScore = planning.original;
    const revisedScore = planning.revised;
    const diff = diffPlans(frozenPlan.response.original, frozenPlan.response.revised);
    const revisedSummary = deriveScoreSummary(revisedScore);
    const originalSummary = deriveScoreSummary(originalScore);
    const movedInDays = joinWords(
      Array.from(new Set(diff.movedIn.map((slot) => DAY_FULL_NAMES[getSlotDay(slot)])))
    );
    const movedPeriod = timePeriodWord(diff.movedIn);
    const weeklyMinutes = frozenPlan.response.weekly_minutes_each_plan;
    const weeklyHours = Math.round((weeklyMinutes / 60) * 10) / 10;
    const week1Busy = planningWeeks[0];

    const movePairs = diff.movedOut.map((from, index) => ({
      from,
      to: diff.movedIn[index] ?? null,
    }));
    const extraMovedIn = diff.movedIn.slice(diff.movedOut.length);

    return (
      <div className="storyPanel" data-testid="student-solution">
        <span className="storyKicker">The planner checked {frozenPlan.response.schedules_checked} weekly schedules</span>
        <h2 className="storyTitle">
          Same goal. <em>Better timing.</em>
        </h2>
        <p className="storyText">
          You still keep {weeklyHours} hours every week. The planner only moved the sessions that
          kept colliding, then left the rest alone.
        </p>

        {!diff.isIdentical ? (
          <div className="moveList" aria-label="Moved sessions">
            {movePairs.map(({ from, to }) =>
              to ? (
                <div className="moveChip" key={from}>
                  <span className="moveChip__from">{from}</span>
                  <MoveRight size={15} aria-hidden="true" />
                  <span className="moveChip__to">{to}</span>
                </div>
              ) : null
            )}
            {extraMovedIn.map((slot) => (
              <div className="moveChip" key={slot}>
                <span className="moveChip__to">+ {slot}</span>
              </div>
            ))}
          </div>
        ) : (
          <p className="callout callout--aqua">
            No sessions needed to move. Your original days already fit the first four weeks.
          </p>
        )}

        <div className="solutionGrid">
          <div className="planCard">
            <div className="planCard__head">
              <div>
                <span className="planCard__tag">Before · Original plan · {weeklyMinutes} min/week</span>
                <h3>Mon–Fri at 7:00 PM</h3>
              </div>
              <span className="planCard__score" data-testid="plan-original-stat">
                {originalSummary.sessionsThatFit} / {originalSummary.sessionsPlanned} fit
              </span>
            </div>
            <WeekGrid
              contextLabel="Original plan, Week 1"
              datesByDay={week1Dates}
              busy={week1Busy}
              study={originalPlan}
              conflicts={originalScore.conflicts_by_week[0] ?? []}
              compactTimes
            />
          </div>

          <div className="planCard planCard--revised">
            <div className="planCard__head">
              <div>
                <span className="planCard__tag">After · Revised plan · {weeklyMinutes} min/week</span>
                <h3>{frozenPlan.response.revised.join(' · ')}</h3>
              </div>
              <span className="planCard__score planCard__score--good" data-testid="plan-revised-stat">
                {revisedSummary.sessionsThatFit} / {revisedSummary.sessionsPlanned} fit
              </span>
            </div>
            <WeekGrid
              contextLabel="Revised plan, Week 1"
              datesByDay={week1Dates}
              busy={week1Busy}
              study={revisedPlan}
              moved={diff.movedIn}
              compactTimes
            />
          </div>
        </div>

        <WeekLegend />

        <div className="callout callout--aqua">
          <strong>The weekend trade-off</strong>
          <p>
            {diff.isIdentical
              ? 'Nothing moved, so your week looks the same as before.'
              : `${diff.movedOut.length} evening ${diff.movedOut.length === 1 ? 'session' : 'sessions'} moved. The same ${weeklyMinutes} minutes a week stay in your routine, but ${movedInDays}${movedPeriod ? ` ${movedPeriod}` : ''} now hold your study time. That is the trade-off to decide for yourself.`}
          </p>
        </div>

        {holdoutError && (
          <ErrorNotice
            title="We could not open the last two weeks."
            error={holdoutError}
            onRetry={() => void handleReveal()}
            testId="student-score-error"
          />
        )}

        <div className="storyActions">
          <button
            type="button"
            className="btn btn--primary btn--lg"
            onClick={() => void handleReveal()}
            disabled={holdoutLoading}
            data-testid="reveal-holdout-btn"
          >
            {holdoutLoading ? (
              <>
                <RefreshCw size={17} className="spin" aria-hidden="true" /> Opening the last two weeks…
              </>
            ) : (
              <>
                Test the next two weeks <ArrowRight size={17} aria-hidden="true" />
              </>
            )}
          </button>
          <button type="button" className="btn btn--quiet" onClick={() => goTo('reality')}>
            <ArrowLeft size={16} aria-hidden="true" /> Back to the conflicts
          </button>
        </div>
        <p className="finePrint">
          <ShieldCheck size={14} aria-hidden="true" /> Both plans are frozen now. The last two
          weeks were never sent to the planner.
        </p>
      </div>
    );
  };

  const renderReveal = () => {
    if (!frozenPlan || !holdoutEvaluation) {
      return (
        <div className="storyPanel">
          <ErrorNotice
            title="The two-week result is not here yet."
            error={holdoutError ?? 'Go back and test the next two weeks.'}
            onRetry={() => void handleReveal()}
            testId="student-reveal-error"
          />
          <div className="storyActions">
            <button type="button" className="btn btn--quiet" onClick={() => goTo('solution')}>
              <ArrowLeft size={16} aria-hidden="true" /> Back
            </button>
          </div>
        </div>
      );
    }

    const result = holdoutEvaluation.response;
    const origSummary = deriveScoreSummary(result.original);
    const revSummary = deriveScoreSummary(result.revised);
    const headline = deltaHeadline(origSummary.sessionsThatFit, revSummary.sessionsThatFit);
    const missed = listMissedSessions(result.revised, weekInfos, 4);
    const missedPhrase = missed
      .map((m) => `${m.slot} in Week ${m.weekNumber}`)
      .join(', ');

    return (
      <div className="storyPanel" data-testid="student-reveal">
        <span className="storyKicker">The big reveal · Two unseen weeks</span>
        <h2 className="storyTitle revealHeadline" data-testid="reveal-headline">
          {headline}
        </h2>
        <p className="storyText">
          The original plan fits {origSummary.sessionsThatFit} of {origSummary.sessionsPlanned}{' '}
          sessions in the last two weeks. The revised plan fits {revSummary.sessionsThatFit} of{' '}
          {revSummary.sessionsPlanned}. Both plans still ask for the same five hours each week.
        </p>

        <ScoreComparison
          original={result.original}
          revised={result.revised}
          originalPlan={frozenPlan.response.original}
          revisedPlan={frozenPlan.response.revised}
          weekInfos={weekInfos}
          weekOffset={4}
          reducedMotion={reducedMotion}
          originalTestId="holdout-score-original"
          revisedTestId="holdout-score-revised"
        />

        <div className={`callout ${missed.length > 0 ? 'callout--coral' : 'callout--aqua'}`}>
          <strong>{missed.length > 0 ? 'Not everything fits yet.' : 'Every session fits in these two weeks.'}</strong>
          <p>
            {missed.length > 0
              ? `The revised plan still misses ${missed.length} ${missed.length === 1 ? 'session' : 'sessions'}: ${missedPhrase}. A busy slot is not a failure — it is useful information before January 1.`
              : 'The revised plan fits every session in these two weeks. A free slot still does not guarantee motivation or a finished habit.'}
          </p>
        </div>

        <WeekendWhatIf
          originalPlan={frozenPlan.response.original}
          revisedPlan={frozenPlan.response.revised}
          weekendEvaluation={weekendEvaluation}
          weekendLoading={weekendLoading}
          weekendError={weekendError}
          weekInfos={weekInfos}
          reducedMotion={reducedMotion}
          onRun={() => void runWeekend()}
          onHide={clearWeekend}
        />

        <ScheduleExport
          originalPlan={frozenPlan.response.original}
          revisedPlan={frozenPlan.response.revised}
          startMondayISO={DEFAULT_START_MONDAY}
          timeZone={timeZone}
          weekInfos={weekInfos}
        />

        <div className="storyActions storyActions--final">
          <button type="button" className="btn btn--primary btn--lg" onClick={onTryPersonal}>
            Try my own schedule <ArrowRight size={17} aria-hidden="true" />
          </button>
          <button type="button" className="btn btn--ghost btn--lg" onClick={handleReplay}>
            <RotateCcw size={16} aria-hidden="true" /> Replay demo
          </button>
        </div>
      </div>
    );
  };

  const currentIndex = STEP_INDEX[step];

  return (
    <main className="journey" id="main-content" ref={rootRef}>
      <div className="journey__shell">
        <div className="journey__top">
          <button type="button" className="backLink" onClick={onExit}>
            <ArrowLeft size={16} aria-hidden="true" /> Back to start
          </button>
          <nav className="stepper" aria-label="Demo progress">
            <span className="stepper__summary">
              Step {currentIndex + 1} of {STEP_LABELS.length} · {STEP_LABELS[currentIndex]}
            </span>
            <ol className="stepper__list">
              {STEP_LABELS.map((label, index) => (
                <li
                  key={label}
                  className={`stepper__item${index === currentIndex ? ' is-current' : ''}${
                    index < currentIndex ? ' is-done' : ''
                  }`}
                  aria-current={index === currentIndex ? 'step' : undefined}
                >
                  <span className="stepper__dot">{index + 1}</span>
                  <span className="stepper__label">{label}</span>
                </li>
              ))}
            </ol>
          </nav>
        </div>

        <div className="journeyCard">
          {step === 'goal' && renderGoal()}
          {step === 'reality' && renderReality()}
          {step === 'solution' && renderSolution()}
          {step === 'reveal' && renderReveal()}
        </div>
      </div>
    </main>
  );
}
