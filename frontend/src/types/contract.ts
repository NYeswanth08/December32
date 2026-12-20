export type DayCode = 'Mon' | 'Tue' | 'Wed' | 'Thu' | 'Fri' | 'Sat' | 'Sun';

export type SlotLabel =
  | 'Mon 19:00'
  | 'Mon 20:00'
  | 'Tue 19:00'
  | 'Tue 20:00'
  | 'Wed 19:00'
  | 'Wed 20:00'
  | 'Thu 19:00'
  | 'Thu 20:00'
  | 'Fri 19:00'
  | 'Fri 20:00'
  | 'Sat 10:00'
  | 'Sat 16:00'
  | 'Sun 10:00'
  | 'Sun 16:00';

export type BlockCategory =
  | 'classes'
  | 'work'
  | 'travel'
  | 'rest'
  | 'caregiving'
  | 'other';

export type ServerMode = 'local' | 'sam' | 'lambda';

export type ApiConnectionState =
  | { status: 'checking' }
  | { status: 'live'; mode: ServerMode; checkedAt: string }
  | { status: 'offline'; error: string; checkedAt: string };

export interface HealthResponse {
  ok: true;
  mode: ServerMode;
}

export interface PlanRequestPayload {
  weeks: [SlotLabel[], SlotLabel[], SlotLabel[], SlotLabel[]];
}

export interface ScoreRequestPayload {
  weeks: [SlotLabel[], SlotLabel[]];
  original: SlotLabel[];
  revised: SlotLabel[];
}

export interface ScheduleScore {
  sessions_that_fit: number;
  sessions_planned: number;
  sessions_by_week: number[];
  conflicts_by_week: SlotLabel[][];
}

export interface PlanResponsePayload {
  schedules_checked: number;
  weekly_minutes_each_plan: number;
  original: SlotLabel[];
  revised: SlotLabel[];
  planning_weeks_1_to_4: {
    original: ScheduleScore;
    revised: ScheduleScore;
  };
}

export interface ScoreResponsePayload {
  original: ScheduleScore;
  revised: ScheduleScore;
}

export interface FrozenPlanSnapshot {
  id: number;
  frozenAt: string;
  source: 'live' | 'fixture';
  serverMode: ServerMode | 'fixture';
  request: PlanRequestPayload;
  response: PlanResponsePayload;
}

export interface ScoreEvaluationSnapshot {
  id: number;
  evaluatedAt: string;
  source: 'live' | 'fixture';
  serverMode: ServerMode | 'fixture';
  request: ScoreRequestPayload;
  response: ScoreResponsePayload;
}

export interface LocalBlockMeta {
  category: BlockCategory;
  origin: 'manual' | 'ics' | 'sample';
  /** Synthetic non-sensitive hint for the built-in fictional demo only. */
  syntheticHint?: string;
}

export type WeekBlockMetaMap = Partial<Record<SlotLabel, LocalBlockMeta>>;

export interface InMemoryEventSpan {
  /** Anonymized numeric index; no title, description, location, or UID stored. */
  index: number;
  /** UTC epoch ms when floatingLocal is undefined. */
  startUtcMs?: number;
  endUtcMs?: number;
  /** Local wall-clock parts for floating events so TZ switches re-project accurately. */
  floating?: {
    startDate: string;
    startHour: number;
    startMinute: number;
    endDate: string;
    endHour: number;
    endMinute: number;
  };
  /** All-day local calendar dates [startDate, endDateExclusive). */
  allDay?: {
    startDate: string;
    endDateExclusive: string;
  };
}

export interface IcsParseWarning {
  code:
    | 'UNKNOWN_TZID'
    | 'MISSING_DURATION'
    | 'UNSUPPORTED_RRULE'
    | 'MALFORMED_EVENT'
    | 'CANCELLED_IGNORED'
    | 'TRANSPARENT_IGNORED'
    | 'TRUNCATED_RECURRENCE'
    | 'OUT_OF_WINDOW';
  count: number;
  message: string;
}

export interface IcsImportReport {
  fileName: string;
  importedAt: string;
  totalEventsRead: number;
  activeSpansInWindow: number;
  blockedSlotOccurrences: number;
  cancelledIgnored: number;
  transparentIgnored: number;
  outOfWindowIgnored: number;
  warnings: IcsParseWarning[];
  requiresAcknowledgment: boolean;
  spans: InMemoryEventSpan[];
}

export interface GoalSettings {
  rawText: string;
  sessionsPerWeek: number;
  minutesPerSession: number;
  originalPlan: SlotLabel[];
  allowMoveToWeekend: boolean;
  startMondayISO: string;
  timeZone: string;
  dailyAmbiguityResolved: boolean;
  dailyAmbiguityDetected: boolean;
  fixedDaysNote: string;
  confirmed: boolean;
  privacyConsent: boolean;
}

export interface WeekDateInfo {
  weekNumber: number; // 1..6
  weekIndex: number; // 0..5
  mondayISO: string;
  sundayISO: string;
  datesByDay: Record<DayCode, string>;
  label: string; // e.g., "Jan 4 – Jan 10, 2027"
  shortLabel: string; // e.g., "Jan 4–10"
  hasDstShift: boolean;
  boundarySummary: string;
}

export interface DerivedScoreSummary {
  sessionsThatFit: number;
  sessionsPlanned: number;
  sessionsMissed: number;
  minutesPlannedPerWeek: number;
  minutesPlannedTotal: number;
  minutesFitTotal: number;
  minutesMissedTotal: number;
  missingMinutesByWeek: number[];
  sessionsByWeek: number[];
  conflictsByWeek: SlotLabel[][];
}

export interface UndoSnapshot {
  weeks: SlotLabel[][];
  meta: WeekBlockMetaMap[];
  confirmedFreeWeeks: boolean[];
  label: string;
}
