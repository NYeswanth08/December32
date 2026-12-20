import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Bookmark,
  Check,
  Clock,
  Copy,
  Folder,
  Lightbulb,
  Lock,
  PenLine,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Trash2,
  Upload,
} from 'lucide-react';
import { buildEmptyWeeks } from '../data/fixtures';
import type { EvidenceEntry } from '../hooks/useExperiment';
import { useExperiment } from '../hooks/useExperiment';
import { buildPlanRequestPayload } from '../lib/api';
import { extractLocalGoalDraft } from '../lib/goalParser';
import { IcsImportError, parseIcsToReport, projectSpansToWeeks } from '../lib/ics';
import {
  buildAvailabilityReview,
  deltaHeadline,
  listMissedSessions,
  joinWords,
} from '../lib/insights';
import {
  DAY_FULL_NAMES,
  deriveScoreSummary,
  diffPlans,
  getSlotDay,
  isWeekendSlot,
  sortSlotsCanonically,
} from '../lib/slots';
import {
  DEFAULT_START_MONDAY,
  buildSixWeekDates,
  formatFullDate,
  getBrowserTimeZone,
  getSupportedTimeZones,
  normalizeToMonday,
} from '../lib/timezone';
import type {
  ApiConnectionState,
  IcsImportReport,
  SlotLabel,
} from '../types/contract';
import { ErrorNotice } from './ErrorNotice';
import { ScheduleExport } from './ScheduleExport';
import { ScoreComparison } from './ScoreComparison';
import { WeekendWhatIf } from './WeekendWhatIf';
import { WeekGrid, WeekLegend } from './WeekGrid';

interface PersonalJourneyProps {
  apiState: ApiConnectionState;
  fixtureMode: boolean;
  reducedMotion: boolean;
  onEvidence?: (entry: EvidenceEntry) => void;
  onExit: () => void;
  onTryStudent: () => void;
}

type Stage = 1 | 2 | 3 | 4;

const STAGE_LABELS = ['Your goal', 'Your availability', 'Review', 'Results'] as const;

const GOAL_OPTIONS = [
  { label: 'Studying', Icon: BookOpen },
  { label: 'Fitness', Icon: Activity },
  { label: 'Learning a skill', Icon: Lightbulb },
  { label: 'Reading', Icon: Bookmark },
  { label: 'Personal projects', Icon: Folder },
  { label: 'Something else', Icon: PenLine },
] as const;

interface UndoState {
  weeks: SlotLabel[][];
  confirmed: boolean[];
  label: string;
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

function buildEmptyConfirmed(): boolean[] {
  return [false, false, false, false, false, false];
}

export function PersonalJourney({
  apiState,
  fixtureMode,
  reducedMotion,
  onEvidence,
  onExit,
  onTryStudent,
}: PersonalJourneyProps) {
  const [stage, setStage] = useState<Stage>(1);
  const [stageDirection, setStageDirection] = useState<'forward' | 'back'>('forward');
  const prevStageRef = useRef<Stage>(1);
  const [goalLabel, setGoalLabel] = useState('Studying');
  const [customGoal, setCustomGoal] = useState('');
  const [goalError, setGoalError] = useState<string | null>(null);

  const [weeks, setWeeks] = useState<SlotLabel[][]>(() => buildEmptyWeeks());
  const [confirmed, setConfirmed] = useState<boolean[]>(buildEmptyConfirmed);
  const [activeWeek, setActiveWeek] = useState(0);
  const [undoStack, setUndoStack] = useState<UndoState[]>([]);
  const [allowWeekend, setAllowWeekend] = useState(false);
  const [timeZone, setTimeZone] = useState<string>(() => getBrowserTimeZone());
  const [startMonday, setStartMonday] = useState(DEFAULT_START_MONDAY);
  const [icsReport, setIcsReport] = useState<IcsImportReport | null>(null);
  const [icsError, setIcsError] = useState<string | null>(null);
  const [icsAck, setIcsAck] = useState(false);
  const [consent, setConsent] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const weekInfos = useMemo(
    () => buildSixWeekDates(startMonday, timeZone),
    [startMonday, timeZone]
  );
  const timeZones = useMemo(() => getSupportedTimeZones(), []);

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
  }, [stage, reducedMotion]);

  const goalDraft = useMemo(
    () => (customGoal.trim() ? extractLocalGoalDraft(customGoal) : null),
    [customGoal]
  );

  let goalNotice: string | null = null;
  if (goalDraft) {
    if (goalDraft.dailyAmbiguityDetected) {
      goalNotice =
        'You wrote about a daily goal. The current planner supports five sessions per week (5 hours). It will not silently turn a daily goal into a weekly one.';
    } else if (goalDraft.unsupportedConstraints.length > 0) {
      goalNotice =
        'The current planner supports five one-hour sessions per week (300 minutes). Your note mentions a different amount, duration or time, so the calculation will still use the supported 5 × 60-minute plan.';
    }
  }

  const invalidateForInputChange = useCallback(() => {
    resetPlan();
    setConsent(false);
  }, [resetPlan]);

  const pushUndo = useCallback(
    (label: string) => {
      setUndoStack((prev) => {
        const next: UndoState[] = [
          ...prev,
          {
            weeks: weeks.map((week) => [...week]),
            confirmed: [...confirmed],
            label,
          },
        ];
        return next.length > 30 ? next.slice(next.length - 30) : next;
      });
    },
    [weeks, confirmed]
  );

  const handleUndo = useCallback(() => {
    if (undoStack.length === 0) return;
    const last = undoStack[undoStack.length - 1];
    setUndoStack((prev) => prev.slice(0, -1));
    setWeeks(last.weeks.map((week) => [...week]));
    setConfirmed([...last.confirmed]);
    invalidateForInputChange();
  }, [undoStack, invalidateForInputChange]);

  const handleToggleSlot = useCallback(
    (slot: SlotLabel) => {
      pushUndo(`Toggle ${slot}`);
      setWeeks((prev) => {
        const next = prev.map((week) => [...week]);
        const current = next[activeWeek] ?? [];
        if (current.includes(slot)) {
          next[activeWeek] = current.filter((value) => value !== slot);
        } else {
          next[activeWeek] = sortSlotsCanonically([...current, slot]);
        }
        return next;
      });
      setConfirmed((prev) => prev.map((value, index) => (index === activeWeek ? false : value)));
      invalidateForInputChange();
    },
    [activeWeek, pushUndo, invalidateForInputChange]
  );

  const handleClearWeek = useCallback(() => {
    pushUndo(`Clear Week ${activeWeek + 1}`);
    setWeeks((prev) => prev.map((week, index) => (index === activeWeek ? [] : week)));
    setConfirmed((prev) => prev.map((value, index) => (index === activeWeek ? false : value)));
    invalidateForInputChange();
  }, [activeWeek, pushUndo, invalidateForInputChange]);

  const handleCopyToAll = useCallback(() => {
    pushUndo(`Copy Week ${activeWeek + 1} to all weeks`);
    setWeeks((prev) => prev.map(() => sortSlotsCanonically(prev[activeWeek] ?? [])));
    setConfirmed(buildEmptyConfirmed());
    invalidateForInputChange();
  }, [activeWeek, pushUndo, invalidateForInputChange]);

  const handleConfirmWeek = useCallback(
    (value: boolean) => {
      setConfirmed((prev) => prev.map((flag, index) => (index === activeWeek ? value : flag)));
    },
    [activeWeek]
  );

  const handleConfirmAll = useCallback(() => {
    setConfirmed([true, true, true, true, true, true]);
  }, []);

  const reprojectIcs = useCallback(
    (newMonday: string, newTz: string) => {
      if (!icsReport || icsReport.spans.length === 0) return;
      const reprojected = projectSpansToWeeks(icsReport.spans, newMonday, newTz);
      setWeeks(reprojected);
      setIcsReport({
        ...icsReport,
        blockedSlotOccurrences: reprojected.reduce((sum, week) => sum + week.length, 0),
      });
    },
    [icsReport]
  );

  const handleChangeTimeZone = useCallback(
    (newTz: string) => {
      if (!newTz || newTz === timeZone) return;
      pushUndo(`Change time zone to ${newTz}`);
      setTimeZone(newTz);
      reprojectIcs(startMonday, newTz);
      setConfirmed(buildEmptyConfirmed());
      invalidateForInputChange();
    },
    [timeZone, startMonday, reprojectIcs, pushUndo, invalidateForInputChange]
  );

  const handleChangeStartDate = useCallback(
    (rawDate: string) => {
      if (!rawDate) return;
      const monday = normalizeToMonday(rawDate);
      if (monday === startMonday) return;
      pushUndo(`Change start week to ${monday}`);
      setStartMonday(monday);
      reprojectIcs(monday, timeZone);
      setConfirmed(buildEmptyConfirmed());
      invalidateForInputChange();
    },
    [startMonday, timeZone, reprojectIcs, pushUndo, invalidateForInputChange]
  );

  const handleAllowWeekend = useCallback(
    (value: boolean) => {
      setAllowWeekend(value);
      invalidateForInputChange();
    },
    [invalidateForInputChange]
  );

  const handleImportIcs = useCallback(
    async (file: File) => {
      setIcsError(null);
      if (file.size > 5 * 1024 * 1024) {
        setIcsError('That file is larger than 5 MB. Export a shorter date range and try again.');
        return;
      }
      let text: string;
      try {
        text = await file.text();
      } catch {
        setIcsError('We could not read that file on this device. Please choose it again.');
        return;
      }
      try {
        const { report, weeks: parsedWeeks } = parseIcsToReport(
          text,
          file.name,
          startMonday,
          timeZone
        );
        pushUndo('Import calendar file');
        setWeeks(parsedWeeks);
        setConfirmed(buildEmptyConfirmed());
        setActiveWeek(0);
        setIcsReport(report);
        setIcsAck(!report.requiresAcknowledgment);
        invalidateForInputChange();
      } catch (err) {
        setIcsReport(null);
        setIcsAck(false);
        setIcsError(
          err instanceof IcsImportError
            ? err.message
            : 'We could not read that calendar file. Check that it is a valid .ics export.'
        );
      }
    },
    [startMonday, timeZone, pushUndo, invalidateForInputChange]
  );

  const icsNeedsAck = Boolean(icsReport?.requiresAcknowledgment && !icsAck);
  const confirmedCount = confirmed.filter(Boolean).length;
  const allConfirmed = confirmedCount === 6;
  const activeBusy = weeks[activeWeek] ?? [];

  const handlePlan = useCallback(async () => {
    setFormError(null);
    if (!consent) {
      setFormError('Please tick the consent box before sending your anonymous time slots.');
      return;
    }
    if (!confirmed.every(Boolean)) {
      setFormError('Confirm that the rest of every week is free before planning.');
      return;
    }
    const snapshot = await runPlan(weeks.slice(0, 4));
    if (snapshot) setStage(4);
  }, [consent, confirmed, weeks, runPlan]);

  const handleHoldout = useCallback(async () => {
    await runHoldout(weeks.slice(4, 6));
  }, [weeks, runHoldout]);

  const handleStartOver = useCallback(() => {
    resetPlan();
    setStage(1);
    setGoalLabel('Studying');
    setCustomGoal('');
    setGoalError(null);
    setWeeks(buildEmptyWeeks());
    setConfirmed(buildEmptyConfirmed());
    setActiveWeek(0);
    setUndoStack([]);
    setAllowWeekend(false);
    setTimeZone(getBrowserTimeZone());
    setStartMonday(DEFAULT_START_MONDAY);
    setIcsReport(null);
    setIcsError(null);
    setIcsAck(false);
    setConsent(false);
    setFormError(null);
  }, [resetPlan]);

  useEffect(() => {
    const previous = prevStageRef.current;
    if (previous === stage) return;
    setStageDirection(stage > previous ? 'forward' : 'back');
    prevStageRef.current = stage;
  }, [stage]);

  const goToStage = useCallback(
    (next: Stage) => {
      setFormError(null);
      setStage(next);
    },
    []
  );

  const renderGoal = () => (
    <div className="storyPanel" data-testid="personal-goal">
      <span className="storyKicker">Step 1 · Your goal</span>
      <h2 className="storyTitle">
        What do you want to make time for?
      </h2>
      <p className="storyText">
        Pick the goal you want to rehearse. One simple rule for now: the planner works with{' '}
        <strong>five one-hour sessions each week</strong> — that is 5 hours, or 300 minutes.
      </p>

      <fieldset className="choiceFieldset">
        <legend className="srOnly">Choose a goal</legend>
        <div className="choiceGrid">
          {GOAL_OPTIONS.map(({ label, Icon }) => {
            const selected = goalLabel === label;
            return (
              <label key={label} className={`choiceCard${selected ? ' is-selected' : ''}`}>
                <input
                  type="radio"
                  name="goal-choice"
                  value={label}
                  checked={selected}
                  onChange={() => {
                    setGoalLabel(label);
                    setGoalError(null);
                  }}
                  className="choiceCard__input"
                />
                <span className="choiceCard__icon">
                  <Icon size={20} aria-hidden="true" />
                </span>
                <span className="choiceCard__label">{label}</span>
                {selected && <Check size={16} className="choiceCard__check" aria-hidden="true" />}
              </label>
            );
          })}
        </div>
      </fieldset>

      <div className="field">
        <label htmlFor="goal-custom-input" className="field__label">
          Describe it in your own words <span className="field__optional">(optional)</span>
        </label>
        <input
          id="goal-custom-input"
          type="text"
          className="textInput"
          maxLength={120}
          placeholder="For example: practise guitar chords"
          value={customGoal}
          onChange={(event) => {
            setCustomGoal(event.target.value);
            setGoalError(null);
          }}
        />
      </div>

      {goalNotice && (
        <div className="callout callout--warn" role="status">
          <strong>One thing to know</strong>
          <p>{goalNotice}</p>
        </div>
      )}

      {goalError && (
        <p className="fieldError" role="alert">
          {goalError}
        </p>
      )}

      <div className="commitBox">
        <Clock size={18} aria-hidden="true" />
        <div>
          <strong>Your weekly commitment</strong>
          <p>5 sessions × 60 minutes = 5 hours per week.</p>
        </div>
      </div>

      <div className="storyActions">
        <button
          type="button"
          className="btn btn--primary btn--lg"
          onClick={() => {
            if (goalLabel === 'Something else' && !customGoal.trim()) {
              setGoalError('Add a short description for your goal, or choose one of the examples.');
              return;
            }
            goToStage(2);
          }}
        >
          Set my availability <ArrowRight size={17} aria-hidden="true" />
        </button>
        <button type="button" className="btn btn--quiet" onClick={onExit}>
          Back to start
        </button>
      </div>
    </div>
  );

  const renderAvailability = () => {
    const info = weekInfos[activeWeek];
    const busyCount = activeBusy.length;
    return (
      <div className="storyPanel" data-testid="personal-availability">
        <span className="storyKicker">Step 2 · Your availability</span>
        <h2 className="storyTitle">
          When are you usually <em>busy?</em>
        </h2>
        <p className="storyText">
          Tap a time slot to mark it busy. Tap it again to make it free. You only see one week at a
          time, so nothing feels overwhelming.
        </p>

        <div className="weekTabs" role="tablist" aria-label="Choose a week to edit">
          {weekInfos.map((week, index) => {
            const isActive = index === activeWeek;
            return (
              <button
                key={week.mondayISO}
                type="button"
                role="tab"
                id={`week-tab-${index}`}
                aria-selected={isActive}
                aria-controls="week-panel"
                className={`weekTab${isActive ? ' is-active' : ''}${
                  confirmed[index] ? ' is-confirmed' : ''
                }`}
                onClick={() => setActiveWeek(index)}
              >
                <span className="weekTab__main">Week {index + 1}</span>
                <span className="weekTab__dates">{week.shortLabel}</span>
                <span className="weekTab__status">
                  {confirmed[index] ? 'Confirmed' : index < 4 ? 'Plan' : 'Test'}
                </span>
              </button>
            );
          })}
        </div>

        <div
          className="editorBox"
          id="week-panel"
          role="tabpanel"
          aria-labelledby={`week-tab-${activeWeek}`}
        >
          <div className="editorBox__head">
            <div>
              <h3>
                Week {activeWeek + 1} · {info.label}
              </h3>
              <p>
                {activeWeek < 4
                  ? 'Planning week — the planner sees weeks 1–4.'
                  : 'Test week — kept unseen while your plan is chosen.'}
              </p>
            </div>
            <div className="editorBox__stats">
              <span>{busyCount} busy</span>
              <span>{14 - busyCount} free</span>
            </div>
          </div>

          <WeekGrid
            contextLabel={`Week ${activeWeek + 1}`}
            datesByDay={info.datesByDay}
            busy={activeBusy}
            editable
            onToggle={handleToggleSlot}
          />
          <WeekLegend editable />

          <div className="editorTools">
            <button
              type="button"
              className="btn btn--quiet btn--small"
              onClick={handleUndo}
              disabled={undoStack.length === 0}
            >
              <RotateCcw size={15} aria-hidden="true" /> Undo
            </button>
            <button
              type="button"
              className="btn btn--quiet btn--small"
              onClick={handleClearWeek}
              disabled={busyCount === 0}
            >
              <Trash2 size={15} aria-hidden="true" /> Clear week
            </button>
            <button
              type="button"
              className="btn btn--quiet btn--small"
              onClick={handleCopyToAll}
            >
              <Copy size={15} aria-hidden="true" /> Copy to all weeks
            </button>
          </div>

          <div className="confirmRow">
            <label className="checkLine" htmlFor="confirm-week">
              <input
                id="confirm-week"
                type="checkbox"
                checked={confirmed[activeWeek] ?? false}
                onChange={(event) => handleConfirmWeek(event.target.checked)}
              />
              <span>
                I confirm the rest of Week {activeWeek + 1} is free
              </span>
            </label>
            <button type="button" className="btn btn--quiet btn--small" onClick={handleConfirmAll}>
              <Check size={15} aria-hidden="true" /> Confirm remaining free time for all 6 weeks
            </button>
          </div>
        </div>

        <details className="disclosure">
          <summary>
            <Upload size={16} aria-hidden="true" /> Import a calendar file (.ics)
          </summary>
          <div className="disclosure__body">
            <p>
              The file is read on this device. Event names, locations and notes are thrown away
              immediately — only busy time slots are kept in this tab.
            </p>
            <label htmlFor="ics-file-input" className="fileLabel">
              Choose a .ics calendar file
            </label>
            <input
              id="ics-file-input"
              type="file"
              accept=".ics,text/calendar"
              className="fileInput"
              onChange={(event) => {
                const file = event.currentTarget.files?.[0];
                if (file) void handleImportIcs(file);
                event.currentTarget.value = '';
              }}
            />
            {icsError && (
              <div className="callout callout--coral" role="alert">
                <strong>That calendar file could not be used.</strong>
                <p>{icsError} You can try another file or keep marking slots by hand.</p>
              </div>
            )}
            {icsReport && (
              <div className="importSummary" data-testid="import-summary">
                <strong>Local import summary</strong>
                <p>
                  Imported <span className="fileName">{icsReport.fileName}</span>. It blocks{' '}
                  {icsReport.blockedSlotOccurrences} time slots across the six weeks. Event names
                  stayed on your device.
                </p>
                {icsReport.warnings.length > 0 && (
                  <div className="importWarnings">
                    <strong>Things to check</strong>
                    <ul>
                      {icsReport.warnings.map((warning) => (
                        <li key={warning.code}>
                          {warning.message} ({warning.count})
                        </li>
                      ))}
                    </ul>
                    {icsReport.requiresAcknowledgment && (
                      <label className="checkLine" htmlFor="ics-ack">
                        <input
                          id="ics-ack"
                          type="checkbox"
                          checked={icsAck}
                          onChange={(event) => setIcsAck(event.target.checked)}
                        />
                        <span>I understand these warnings and want to use these slots.</span>
                      </label>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        </details>

        <details className="disclosure">
          <summary>
            <Clock size={16} aria-hidden="true" /> Dates, time zone &amp; weekend sessions
          </summary>
          <div className="disclosure__body">
            <div className="settingsGrid">
              <div className="field">
                <label htmlFor="timezone-select" className="field__label">
                  Time zone
                </label>
                <select
                  id="timezone-select"
                  className="textInput"
                  value={timeZone}
                  onChange={(event) => handleChangeTimeZone(event.target.value)}
                >
                  {timeZones.map((zone) => (
                    <option key={zone} value={zone}>
                      {zone}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label htmlFor="start-week-input" className="field__label">
                  Starting week
                </label>
                <input
                  id="start-week-input"
                  type="date"
                  className="textInput"
                  value={startMonday}
                  onChange={(event) => handleChangeStartDate(event.target.value)}
                />
                <p className="field__hint">
                  Starts {formatFullDate(startMonday)}. Any date snaps to that week&apos;s Monday.
                </p>
              </div>
            </div>
            <label className="checkLine" htmlFor="allow-weekend">
              <input
                id="allow-weekend"
                type="checkbox"
                checked={allowWeekend}
                onChange={(event) => handleAllowWeekend(event.target.checked)}
              />
              <span>Allow Saturday and Sunday sessions</span>
            </label>
            <p className="field__hint">
              Dates and time zone update the week labels and any imported calendar. Manual busy
              slots keep their day and time.
            </p>
          </div>
        </details>

        {icsNeedsAck && (
          <p className="fieldError" role="status">
            Please acknowledge the calendar warnings under “Import a calendar file” before
            continuing.
          </p>
        )}

        <div className="confirmStatus" aria-live="polite">
          <span className={allConfirmed ? 'is-done' : ''}>
            {confirmedCount} of 6 weeks confirmed
          </span>
          {!allConfirmed && (
            <span className="confirmStatus__hint">
              Confirm the remaining free time for every week to continue.
            </span>
          )}
        </div>

        <div className="storyActions">
          <button
            type="button"
            className="btn btn--primary btn--lg"
            onClick={() => goToStage(3)}
            disabled={!allConfirmed || icsNeedsAck}
            data-testid="to-review-btn"
          >
            Review my week <ArrowRight size={17} aria-hidden="true" />
          </button>
          <button type="button" className="btn btn--quiet" onClick={() => goToStage(1)}>
            <ArrowLeft size={16} aria-hidden="true" /> Back to goal
          </button>
        </div>
      </div>
    );
  };

  const renderReview = () => {
    const review = buildAvailabilityReview(
      weeks,
      goalLabel,
      allowWeekend,
      goalLabel === 'Something else' ? customGoal : ''
    );
    let payloadPreview = '';
    try {
      payloadPreview = JSON.stringify(buildPlanRequestPayload(weeks.slice(0, 4)), null, 2);
    } catch {
      payloadPreview = '';
    }

    return (
      <div className="storyPanel" data-testid="personal-review">
        <span className="storyKicker">Step 3 · Review</span>
        <h2 className="storyTitle">
          A quick look before we <em>plan.</em>
        </h2>
        <div className="reviewGrid">
          <div className="reviewCard">
            <h3>Your week in plain words</h3>
            <dl className="reviewList">
              <div>
                <dt>Goal</dt>
                <dd>{review.goalLine}</dd>
              </div>
              <div>
                <dt>Weekly commitment</dt>
                <dd>{review.validationLine}</dd>
              </div>
              <div>
                <dt>Planning weeks</dt>
                <dd>
                  Weeks 1–4: {weekInfos[0].shortLabel} to {weekInfos[3].shortLabel}
                </dd>
              </div>
              <div>
                <dt>Unseen test weeks</dt>
                <dd>Weeks 5–6 stay sealed until your plan is frozen.</dd>
              </div>
              <div>
                <dt>Busy time</dt>
                <dd>
                  {review.busyLine} {review.weekendLine}
                </dd>
              </div>
              <div>
                <dt>Dates</dt>
                <dd>
                  {timeZone} · starts {formatFullDate(startMonday)}
                </dd>
              </div>
            </dl>
            {!allowWeekend && (
              <p className="field__hint">
                You did not allow weekend sessions. The current planner still checks all seven
                days; if it suggests a weekend day, the result will flag it honestly.
              </p>
            )}
            <div className="reviewEditRow">
              <button type="button" className="btn btn--quiet btn--small" onClick={() => goToStage(1)}>
                Edit goal
              </button>
              <button type="button" className="btn btn--quiet btn--small" onClick={() => goToStage(2)}>
                Edit availability
              </button>
            </div>
          </div>

          <div className="privacyCard">
            <div className="privacyCard__head">
              <Lock size={18} aria-hidden="true" />
              <h3>Your privacy, in plain English</h3>
            </div>
            <p>
              Your goal words, calendar file and event names stay in this browser tab. We only
              send which time slots are busy. An open slot is never treated as proof you will
              finish your goal.
            </p>
            <details className="techDetails">
              <summary>See exactly what we send (technical details)</summary>
              <pre className="icsPreview" data-testid="plan-payload-preview">
                {payloadPreview}
              </pre>
            </details>
            <label className="checkLine consentLine" htmlFor="privacy-consent">
              <input
                id="privacy-consent"
                type="checkbox"
                checked={consent}
                onChange={(event) => setConsent(event.target.checked)}
              />
              <span>
                I agree to send my anonymous busy-time slots to the planner. This box starts
                empty.
              </span>
            </label>
            {formError && (
              <p className="fieldError" role="alert">
                {formError}
              </p>
            )}
          </div>
        </div>

        {planError && (
          <ErrorNotice
            title="We could not plan your week."
            error={planError}
            onRetry={() => void handlePlan()}
            testId="personal-plan-error"
          />
        )}

        <div className="storyActions">
          <button
            type="button"
            className="btn btn--primary btn--lg"
            onClick={() => void handlePlan()}
            disabled={!consent || planLoading}
            data-testid="plan-my-week-btn"
          >
            {planLoading ? (
              <>
                <RefreshCw size={17} className="spin" aria-hidden="true" /> Planning your week…
              </>
            ) : (
              <>
                <ShieldCheck size={17} aria-hidden="true" /> Plan my week
              </>
            )}
          </button>
          <button type="button" className="btn btn--quiet" onClick={() => goToStage(2)}>
            <ArrowLeft size={16} aria-hidden="true" /> Edit availability
          </button>
        </div>
        <p className="finePrint">
          <ShieldCheck size={14} aria-hidden="true" /> Only the first four weeks are sent to the
          planner.
        </p>
      </div>
    );
  };

  const renderResults = () => {
    if (!frozenPlan) {
      return (
        <div className="storyPanel">
          <ErrorNotice
            title="Your plan is not available."
            error={planError ?? 'Go back to the review step and try again.'}
            onRetry={() => goToStage(3)}
            retryLabel="Back to review"
          />
        </div>
      );
    }

    const planning = frozenPlan.response.planning_weeks_1_to_4;
    const origPlan = frozenPlan.response.original;
    const revPlan = frozenPlan.response.revised;
    const diff = diffPlans(origPlan, revPlan);
    const origSummary = deriveScoreSummary(planning.original);
    const revSummary = deriveScoreSummary(planning.revised);
    const week1Busy = weeks[0] ?? [];
    const week1Dates = weekInfos[0].datesByDay;
    const weekendInRevised = revPlan.some((slot) => isWeekendSlot(slot));
    const zeroFit = revSummary.sessionsThatFit === 0;
    const noMoves = diff.isIdentical;
    const weeklyMinutes = frozenPlan.response.weekly_minutes_each_plan;
    const movedInDays = joinWords(
      Array.from(new Set(diff.movedIn.map((slot) => DAY_FULL_NAMES[getSlotDay(slot)])))
    );

    const holdoutResult = holdoutEvaluation?.response ?? null;
    const holdoutOrigSummary = holdoutResult ? deriveScoreSummary(holdoutResult.original) : null;
    const holdoutRevSummary = holdoutResult ? deriveScoreSummary(holdoutResult.revised) : null;
    const holdoutHeadline =
      holdoutOrigSummary && holdoutRevSummary
        ? deltaHeadline(holdoutOrigSummary.sessionsThatFit, holdoutRevSummary.sessionsThatFit)
        : '';
    const missed =
      holdoutResult && holdoutRevSummary
        ? listMissedSessions(holdoutResult.revised, weekInfos, 4)
        : [];

    return (
      <div className="storyPanel" data-testid="personal-results">
        <span className="storyKicker">Step 4 · Results</span>
        <h2 className="storyTitle">
          Your week, <em>rehearsed.</em>
        </h2>
        <p className="storyText">
          The planner checked {frozenPlan.response.schedules_checked} weekly arrangements on your
          first four weeks. Your revised plan keeps {weeklyMinutes} minutes each week.
        </p>

        {zeroFit ? (
          <div className="callout callout--coral" data-testid="no-fit-callout">
            <strong>No session fits in your first four weeks.</strong>
            <p>
              Every allowed time slot was marked busy. That is an honest zero, not a solved week.
              Try freeing a slot or changing your availability, then plan again.
            </p>
          </div>
        ) : noMoves && origSummary.sessionsMissed === 0 ? (
          <div className="callout callout--aqua">
            <strong>Your original schedule already fits all {origSummary.sessionsPlanned} sessions.</strong>
            <p>No changes were needed in weeks 1–4. You can still test how it holds up in the last two weeks.</p>
          </div>
        ) : noMoves ? (
          <div className="callout callout--warn">
            <strong>The planner kept your original plan.</strong>
            <p>
              No alternative fit better in the first four weeks. It still misses{' '}
              {origSummary.sessionsMissed} {origSummary.sessionsMissed === 1 ? 'session' : 'sessions'}.
            </p>
          </div>
        ) : null}

        {!allowWeekend && weekendInRevised && (
          <div className="callout callout--warn" data-testid="weekend-warning">
            <strong>This suggestion uses a weekend day.</strong>
            <p>
              Your review did not allow weekend sessions, but the current planner checks all seven
              days. Treat this revised plan as outside your rule, or edit your availability to
              allow weekends.
            </p>
          </div>
        )}

        <div className="solutionGrid">
          <div className="planCard">
            <div className="planCard__head">
              <div>
                <span className="planCard__tag">Original plan · {weeklyMinutes} min/week</span>
                <h3>{origPlan.join(' · ')}</h3>
              </div>
              <span className="planCard__score" data-testid="personal-plan-original-stat">
                {origSummary.sessionsThatFit} / {origSummary.sessionsPlanned} fit
              </span>
            </div>
            <WeekGrid
              contextLabel="Original plan, Week 1"
              datesByDay={week1Dates}
              busy={week1Busy}
              study={origPlan}
              conflicts={planning.original.conflicts_by_week[0] ?? []}
              compactTimes
            />
          </div>
          <div className="planCard planCard--revised">
            <div className="planCard__head">
              <div>
                <span className="planCard__tag">Revised plan · {weeklyMinutes} min/week</span>
                <h3>{revPlan.join(' · ')}</h3>
              </div>
              <span className="planCard__score planCard__score--good" data-testid="personal-plan-revised-stat">
                {revSummary.sessionsThatFit} / {revSummary.sessionsPlanned} fit
              </span>
            </div>
            <WeekGrid
              contextLabel="Revised plan, Week 1"
              datesByDay={week1Dates}
              busy={week1Busy}
              study={revPlan}
              moved={diff.movedIn}
              compactTimes
            />
          </div>
        </div>
        <WeekLegend />

        {!noMoves && (
          <div className="callout callout--aqua">
            <strong>What changed</strong>
            <p>
              {diff.movedOut.join(', ')} moved to {diff.movedIn.join(', ')}.{' '}
              {movedInDays ? `${movedInDays} now hold a session. ` : ''}
              The weekly total stays the same: {weeklyMinutes} minutes.
            </p>
          </div>
        )}

        <section className="holdoutBlock" aria-labelledby="personal-holdout-title">
          <h3 id="personal-holdout-title" className="subTitle">
            The two unseen weeks
          </h3>
          <p className="storyText">
            Both plans are frozen. The next two weeks were never sent to the planner. Open them
            now to test both plans on the same weeks.
          </p>
          {holdoutError && (
            <ErrorNotice
              title="We could not score the last two weeks."
              error={holdoutError}
              onRetry={() => void handleHoldout()}
              testId="personal-score-error"
            />
          )}
          {!holdoutResult && (
            <div className="storyActions">
              <button
                type="button"
                className="btn btn--primary btn--lg"
                onClick={() => void handleHoldout()}
                disabled={holdoutLoading}
                data-testid="personal-reveal-holdout-btn"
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
            </div>
          )}

          {holdoutResult && holdoutOrigSummary && holdoutRevSummary && (
            <div className="holdoutResult" data-testid="personal-holdout-result">
              <h4 className="revealHeadlineSmall" data-testid="personal-holdout-headline">
                {holdoutHeadline}
              </h4>
              <p className="storyText">
                Original: {holdoutOrigSummary.sessionsThatFit} of {holdoutOrigSummary.sessionsPlanned}{' '}
                sessions fit. Revised: {holdoutRevSummary.sessionsThatFit} of{' '}
                {holdoutRevSummary.sessionsPlanned} sessions fit.
              </p>
              <ScoreComparison
                original={holdoutResult.original}
                revised={holdoutResult.revised}
                originalPlan={origPlan}
                revisedPlan={revPlan}
                weekInfos={weekInfos}
                weekOffset={4}
                reducedMotion={reducedMotion}
                originalTestId="personal-holdout-original"
                revisedTestId="personal-holdout-revised"
              />
              <div className={`callout ${missed.length > 0 ? 'callout--coral' : 'callout--aqua'}`}>
                <strong>
                  {missed.length > 0
                    ? 'Not everything fits in these two weeks.'
                    : 'Every session fits in these two weeks.'}
                </strong>
                <p>
                  {missed.length > 0
                    ? `The revised plan misses ${missed.length} ${missed.length === 1 ? 'session' : 'sessions'}: ${missed
                        .map((item) => `${item.slot} in Week ${item.weekNumber}`)
                        .join(', ')}. A busier week is useful to see before January 1.`
                    : 'An open slot is not a promise of motivation or a finished habit.'}
                </p>
              </div>

              <WeekendWhatIf
                originalPlan={origPlan}
                revisedPlan={revPlan}
                weekendEvaluation={weekendEvaluation}
                weekendLoading={weekendLoading}
                weekendError={weekendError}
                weekInfos={weekInfos}
                reducedMotion={reducedMotion}
                onRun={() => void runWeekend()}
                onHide={clearWeekend}
              />
            </div>
          )}
        </section>

        <ScheduleExport
          originalPlan={origPlan}
          revisedPlan={revPlan}
          startMondayISO={startMonday}
          timeZone={timeZone}
          weekInfos={weekInfos}
        />

        <div className="storyActions storyActions--final">
          <button
            type="button"
            className="btn btn--primary btn--lg"
            onClick={() => {
              resetPlan();
              goToStage(2);
            }}
          >
            Edit my availability
          </button>
          <button
            type="button"
            className="btn btn--ghost btn--lg"
            onClick={handleStartOver}
            data-testid="personal-start-over"
          >
            <RotateCcw size={16} aria-hidden="true" /> Start over
          </button>
          <button type="button" className="btn btn--quiet" onClick={onTryStudent}>
            Try the student demo instead
          </button>
        </div>
      </div>
    );
  };

  const stageIndex = stage - 1;

  return (
    <main className="journey" id="main-content">
      <div className="journey__shell">
        <div className="journey__top">
          <button type="button" className="backLink" onClick={onExit}>
            <ArrowLeft size={16} aria-hidden="true" /> Back to start
          </button>
          <nav className="stepper" aria-label="Progress">
            <span className="stepper__summary">
              Step {stage} of {STAGE_LABELS.length} · {STAGE_LABELS[stageIndex]}
            </span>
            <ol className="stepper__list">
              {STAGE_LABELS.map((label, index) => (
                <li
                  key={label}
                  className={`stepper__item${index === stageIndex ? ' is-current' : ''}${
                    index < stageIndex ? ' is-done' : ''
                  }`}
                  aria-current={index === stageIndex ? 'step' : undefined}
                >
                  <span className="stepper__dot">{index + 1}</span>
                  <span className="stepper__label">{label}</span>
                </li>
              ))}
            </ol>
          </nav>
        </div>

        <div className="journeyCard">
          <div className="stepStage" key={stage} data-direction={stageDirection}>
            {stage === 1 && renderGoal()}
            {stage === 2 && renderAvailability()}
            {stage === 3 && renderReview()}
            {stage === 4 && renderResults()}
          </div>
        </div>
      </div>
    </main>
  );
}
