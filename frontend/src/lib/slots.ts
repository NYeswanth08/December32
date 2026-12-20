import type {
  BlockCategory,
  DayCode,
  DerivedScoreSummary,
  PlanResponsePayload,
  ScheduleScore,
  ScoreResponsePayload,
  SlotLabel,
  WeekDateInfo,
} from '../types/contract';

export const DAYS: readonly DayCode[] = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export const WEEKDAY_TIMES: readonly ['19:00', '20:00'] = ['19:00', '20:00'];
export const WEEKEND_TIMES: readonly ['10:00', '16:00'] = ['10:00', '16:00'];

export const SLOTS_BY_DAY: Readonly<Record<DayCode, readonly [SlotLabel, SlotLabel]>> = {
  Mon: ['Mon 19:00', 'Mon 20:00'],
  Tue: ['Tue 19:00', 'Tue 20:00'],
  Wed: ['Wed 19:00', 'Wed 20:00'],
  Thu: ['Thu 19:00', 'Thu 20:00'],
  Fri: ['Fri 19:00', 'Fri 20:00'],
  Sat: ['Sat 10:00', 'Sat 16:00'],
  Sun: ['Sun 10:00', 'Sun 16:00'],
};

export const ALL_SLOTS: readonly SlotLabel[] = DAYS.flatMap((day) => [...SLOTS_BY_DAY[day]]);

export const ALL_SLOTS_SET: ReadonlySet<string> = new Set(ALL_SLOTS);

export const DEFAULT_ORIGINAL_PLAN: readonly SlotLabel[] = [
  'Mon 19:00',
  'Tue 19:00',
  'Wed 19:00',
  'Thu 19:00',
  'Fri 19:00',
];

export const SESSION_DURATION_MINUTES = 60;
export const V1_SESSIONS_PER_WEEK = 5;
export const V1_WEEKLY_MINUTES = SESSION_DURATION_MINUTES * V1_SESSIONS_PER_WEEK; // 300
export const EXPECTED_CANDIDATE_COUNT = 672; // C(7,5) * 2^5 = 21 * 32 = 672

export const DAY_FULL_NAMES: Readonly<Record<DayCode, string>> = {
  Mon: 'Monday',
  Tue: 'Tuesday',
  Wed: 'Wednesday',
  Thu: 'Thursday',
  Fri: 'Friday',
  Sat: 'Saturday',
  Sun: 'Sunday',
};

export const CATEGORY_LABELS: Readonly<Record<BlockCategory, string>> = {
  classes: 'Classes',
  work: 'Work',
  travel: 'Travel',
  rest: 'Sleep / Rest',
  caregiving: 'Caregiving / Meals',
  other: 'Other',
};

export function isValidSlotLabel(value: unknown): value is SlotLabel {
  return typeof value === 'string' && ALL_SLOTS_SET.has(value);
}

export function getSlotDay(slot: SlotLabel): DayCode {
  return slot.slice(0, 3) as DayCode;
}

export function getSlotStartTime(slot: SlotLabel): string {
  return slot.slice(4);
}

export function isWeekendSlot(slot: SlotLabel): boolean {
  const day = getSlotDay(slot);
  return day === 'Sat' || day === 'Sun';
}

export function getSlotEndTime(slot: SlotLabel): string {
  const [hourStr, minStr] = getSlotStartTime(slot).split(':');
  const endHour = Number(hourStr) + 1;
  return `${String(endHour).padStart(2, '0')}:${minStr}`;
}

export function formatSlotRange(slot: SlotLabel): string {
  return `${getSlotStartTime(slot)}–${getSlotEndTime(slot)}`;
}

export function sortSlotsCanonically(slots: readonly SlotLabel[]): SlotLabel[] {
  const order = new Map<SlotLabel, number>(ALL_SLOTS.map((s, i) => [s, i]));
  return [...new Set(slots)].sort((a, b) => (order.get(a) ?? 99) - (order.get(b) ?? 99));
}

export function validateUniqueSlotList(list: unknown, maxLength = 14): list is SlotLabel[] {
  if (!Array.isArray(list) || list.length > maxLength) return false;
  const seen = new Set<string>();
  for (const item of list) {
    if (!isValidSlotLabel(item) || seen.has(item)) return false;
    seen.add(item);
  }
  return true;
}

export function validateFiveDayPlan(list: unknown): list is SlotLabel[] {
  if (!Array.isArray(list) || list.length !== 5) return false;
  const days = new Set<string>();
  for (const item of list) {
    if (!isValidSlotLabel(item)) return false;
    const day = getSlotDay(item);
    if (days.has(day)) return false;
    days.add(day);
  }
  return true;
}

function validateScheduleScore(value: unknown, expectedWeeks: number): value is ScheduleScore {
  if (!value || typeof value !== 'object') return false;
  const obj = value as Record<string, unknown>;
  if (
    typeof obj.sessions_that_fit !== 'number' ||
    !Number.isInteger(obj.sessions_that_fit) ||
    obj.sessions_that_fit < 0
  ) {
    return false;
  }
  if (
    typeof obj.sessions_planned !== 'number' ||
    !Number.isInteger(obj.sessions_planned) ||
    obj.sessions_planned !== expectedWeeks * V1_SESSIONS_PER_WEEK
  ) {
    return false;
  }
  if (
    !Array.isArray(obj.sessions_by_week) ||
    obj.sessions_by_week.length !== expectedWeeks ||
    !obj.sessions_by_week.every(
      (n) => typeof n === 'number' && Number.isInteger(n) && n >= 0 && n <= V1_SESSIONS_PER_WEEK
    )
  ) {
    return false;
  }
  if (
    !Array.isArray(obj.conflicts_by_week) ||
    obj.conflicts_by_week.length !== expectedWeeks ||
    !obj.conflicts_by_week.every((week) => validateUniqueSlotList(week, V1_SESSIONS_PER_WEEK))
  ) {
    return false;
  }
  // Verify internal arithmetic consistency so corrupted payloads are flagged cleanly.
  const summed = (obj.sessions_by_week as number[]).reduce((acc, n) => acc + n, 0);
  if (summed !== obj.sessions_that_fit) return false;
  for (let i = 0; i < expectedWeeks; i++) {
    const conflicts = (obj.conflicts_by_week as SlotLabel[][])[i];
    const fits = (obj.sessions_by_week as number[])[i];
    if (fits + conflicts.length !== V1_SESSIONS_PER_WEEK) return false;
  }
  return true;
}

export function validatePlanResponse(value: unknown): value is PlanResponsePayload {
  if (!value || typeof value !== 'object') return false;
  const obj = value as Record<string, unknown>;
  if (
    typeof obj.schedules_checked !== 'number' ||
    !Number.isInteger(obj.schedules_checked) ||
    obj.schedules_checked <= 0
  ) {
    return false;
  }
  if (
    typeof obj.weekly_minutes_each_plan !== 'number' ||
    !Number.isInteger(obj.weekly_minutes_each_plan) ||
    obj.weekly_minutes_each_plan !== V1_WEEKLY_MINUTES
  ) {
    return false;
  }
  if (!validateFiveDayPlan(obj.original) || !validateFiveDayPlan(obj.revised)) return false;
  if (!obj.planning_weeks_1_to_4 || typeof obj.planning_weeks_1_to_4 !== 'object') return false;
  const planning = obj.planning_weeks_1_to_4 as Record<string, unknown>;
  return (
    validateScheduleScore(planning.original, 4) && validateScheduleScore(planning.revised, 4)
  );
}

export function validateScoreResponse(value: unknown): value is ScoreResponsePayload {
  if (!value || typeof value !== 'object') return false;
  const obj = value as Record<string, unknown>;
  return validateScheduleScore(obj.original, 2) && validateScheduleScore(obj.revised, 2);
}

/**
 * Recalculate every displayed total from per-week counts and conflicts
 * rather than blindly trusting a cached display summary.
 */
export function deriveScoreSummary(score: ScheduleScore): DerivedScoreSummary {
  const weekCount = score.conflicts_by_week.length;
  const sessionsByWeek = score.conflicts_by_week.map(
    (conflicts) => V1_SESSIONS_PER_WEEK - conflicts.length
  );
  const sessionsThatFit = sessionsByWeek.reduce((acc, n) => acc + n, 0);
  const sessionsPlanned = weekCount * V1_SESSIONS_PER_WEEK;
  const sessionsMissed = sessionsPlanned - sessionsThatFit;
  const missingMinutesByWeek = score.conflicts_by_week.map(
    (conflicts) => conflicts.length * SESSION_DURATION_MINUTES
  );

  return {
    sessionsThatFit,
    sessionsPlanned,
    sessionsMissed,
    minutesPlannedPerWeek: V1_WEEKLY_MINUTES,
    minutesPlannedTotal: sessionsPlanned * SESSION_DURATION_MINUTES,
    minutesFitTotal: sessionsThatFit * SESSION_DURATION_MINUTES,
    minutesMissedTotal: sessionsMissed * SESSION_DURATION_MINUTES,
    missingMinutesByWeek,
    sessionsByWeek,
    conflictsByWeek: score.conflicts_by_week.map((w) => sortSlotsCanonically(w)),
  };
}

export interface PlanDiff {
  kept: SlotLabel[];
  movedOut: SlotLabel[];
  movedIn: SlotLabel[];
  isIdentical: boolean;
  weekdayToWeekendCount: number;
}

export function diffPlans(
  original: readonly SlotLabel[],
  revised: readonly SlotLabel[]
): PlanDiff {
  const origSet = new Set(original);
  const revSet = new Set(revised);
  const kept = sortSlotsCanonically(original.filter((s) => revSet.has(s)));
  const movedOut = sortSlotsCanonically(original.filter((s) => !revSet.has(s)));
  const movedIn = sortSlotsCanonically(revised.filter((s) => !origSet.has(s)));
  const weekdayToWeekendCount = movedIn.filter((s) => isWeekendSlot(s)).length;

  return {
    kept,
    movedOut,
    movedIn,
    isIdentical: movedOut.length === 0 && movedIn.length === 0,
    weekdayToWeekendCount,
  };
}

export interface ReplayStep {
  stepIndex: number;
  weekIndex: number; // 0..3
  weekNumber: number; // 1..4
  day: DayCode;
  dateISO: string;
  slot: SlotLabel;
  isConflict: boolean;
}

export function buildReplaySteps(
  originalPlan: readonly SlotLabel[],
  planningWeeks: readonly (readonly SlotLabel[])[],
  weekInfos: readonly WeekDateInfo[]
): ReplayStep[] {
  const planSet = new Set(originalPlan);
  const steps: ReplayStep[] = [];
  for (let w = 0; w < 4; w++) {
    const busySet = new Set(planningWeeks[w] ?? []);
    const info = weekInfos[w];
    for (const day of DAYS) {
      for (const slot of SLOTS_BY_DAY[day]) {
        if (planSet.has(slot)) {
          steps.push({
            stepIndex: steps.length,
            weekIndex: w,
            weekNumber: w + 1,
            day,
            dateISO: info ? info.datesByDay[day] : '',
            slot,
            isConflict: busySet.has(slot),
          });
        }
      }
    }
  }
  return steps;
}

export function findFirstConflict(steps: readonly ReplayStep[]): ReplayStep | null {
  return steps.find((step) => step.isConflict) ?? null;
}

export function buildMoveReason(
  diff: PlanDiff,
  planningWeeks: readonly (readonly SlotLabel[])[],
  originalScore: DerivedScoreSummary,
  revisedScore: DerivedScoreSummary
): string {
  if (originalScore.sessionsMissed === 0 && diff.isIdentical) {
    return 'No conflicts appeared across weeks 1–4, so the original plan stayed unchanged at 300 minutes per week.';
  }
  if (diff.isIdentical) {
    if (revisedScore.sessionsThatFit === 0) {
      return 'Every allowed slot in weeks 1–4 was blocked. Keeping the original order avoids pretending a zero-fit week is solved.';
    }
    return `No alternative beat the original plan's ${originalScore.sessionsThatFit}/${originalScore.sessionsPlanned} fit using the deterministic ranking rule, so the baseline was retained.`;
  }

  const conflictCounts = diff.movedOut.map((slot) => {
    const count = planningWeeks.slice(0, 4).filter((w) => w.includes(slot)).length;
    return `${slot} (${count}/4 weeks blocked)`;
  });
  const gained = revisedScore.sessionsThatFit - originalScore.sessionsThatFit;
  const gainText =
    gained > 0
      ? `gaining ${gained} fitting session${gained === 1 ? '' : 's'} (${gained * 60} min) across weeks 1–4`
      : 'matching the conflict total with a better worst-week or tie-break score';

  return `Moved off ${conflictCounts.join(' and ')} to ${diff.movedIn.join(' and ')}, ${gainText} while keeping all 300 minutes/week.`;
}

export function plansEqual(a: readonly SlotLabel[], b: readonly SlotLabel[]): boolean {
  if (a.length !== b.length) return false;
  const sa = sortSlotsCanonically(a);
  const sb = sortSlotsCanonically(b);
  return sa.every((v, i) => v === sb[i]);
}
