import type { DayCode, ScheduleScore, SlotLabel, WeekDateInfo } from '../types/contract';
import {
  DAY_FULL_NAMES,
  DAYS,
  deriveScoreSummary,
  getSlotDay,
  getSlotStartTime,
  sortSlotsCanonically,
} from './slots';

export function joinWords(items: readonly string[]): string {
  if (items.length === 0) return '';
  if (items.length === 1) return items[0];
  if (items.length === 2) return `${items[0]} and ${items[1]}`;
  return `${items.slice(0, -1).join(', ')}, and ${items[items.length - 1]}`;
}

function timeWord(slot: SlotLabel): 'evening' | 'morning' | 'afternoon' {
  const start = getSlotStartTime(slot);
  if (start === '10:00') return 'morning';
  if (start === '16:00') return 'afternoon';
  return 'evening';
}

/** Human sentence about which days/times are busy, from a list of busy slots. */
export function describeBusyDays(slots: readonly SlotLabel[]): string {
  if (slots.length === 0) return '';
  const uniqueDays = DAYS.filter((day) => slots.some((s) => getSlotDay(s) === day));
  const periods = Array.from(new Set(slots.map(timeWord)));
  const dayNames = joinWords(uniqueDays.map((day) => DAY_FULL_NAMES[day]));

  if (periods.length === 1) {
    const period = periods[0] === 'morning' ? 'mornings' : periods[0] === 'afternoon' ? 'afternoons' : 'evenings';
    return `${dayNames} ${period}`;
  }
  return dayNames;
}

/** e.g. "Tuesday and Thursday evenings are already busy." */
export function conflictSentence(conflicts: readonly SlotLabel[]): string {
  const days = describeBusyDays(conflicts);
  if (!days) return 'No sessions collided with busy time.';
  return `${days} are already busy.`;
}

export interface MissedSession {
  weekIndex: number;
  weekNumber: number;
  slot: SlotLabel;
  day: DayCode;
  dateISO: string;
}

/** Expand missing sessions for a scored plan with real dates. */
export function listMissedSessions(
  score: ScheduleScore,
  weekInfos: readonly WeekDateInfo[],
  weekOffset: number
): MissedSession[] {
  const summary = deriveScoreSummary(score);
  const missed: MissedSession[] = [];
  summary.conflictsByWeek.forEach((weekConflicts, weekIdx) => {
    const info = weekInfos[weekOffset + weekIdx];
    for (const slot of weekConflicts) {
      const day = getSlotDay(slot);
      missed.push({
        weekIndex: weekIdx,
        weekNumber: info ? info.weekNumber : weekOffset + weekIdx + 1,
        slot,
        day,
        dateISO: info ? info.datesByDay[day] : '',
      });
    }
  });
  return missed;
}

/** Headline describing the difference between two scores. */
export function deltaHeadline(originalFit: number, revisedFit: number, unit = 'sessions'): string {
  const diff = revisedFit - originalFit;
  if (diff > 0) {
    const noun = diff === 1 ? 'session' : unit;
    return `${diff} more ${noun} fit.`;
  }
  if (diff < 0) {
    const noun = Math.abs(diff) === 1 ? 'session' : unit;
    return `${Math.abs(diff)} fewer ${noun} fit with the revised plan.`;
  }
  return 'Both plans fit the same number of sessions.';
}

export interface AvailabilityReview {
  goalLine: string;
  busyLine: string;
  weekendLine: string;
  validationLine: string;
}

export function goalSummaryLine(goalLabel: string, customText = ''): string {
  const custom = customText.trim();
  if (goalLabel === 'Something else' && custom) {
    return `Five hours for “${custom}” each week.`;
  }
  return `Five hours of ${goalLabel.toLowerCase()} each week.`;
}

/**
 * Builds the plain-language review summary for the personal journey.
 * Only calendar availability is described; never motivation or success.
 */
export function buildAvailabilityReview(
  weeks: readonly (readonly SlotLabel[])[],
  goalLabel: string,
  allowWeekend: boolean,
  customText = ''
): AvailabilityReview {
  const planningWeeks = weeks.slice(0, 4);
  const slotCounts = new Map<SlotLabel, number>();
  for (let w = 0; w < 4; w++) {
    for (const slot of planningWeeks[w] ?? []) {
      slotCounts.set(slot, (slotCounts.get(slot) ?? 0) + 1);
    }
  }

  const maxCount = Math.max(0, ...Array.from(slotCounts.values()));
  const recurring = sortSlotsCanonically(
    Array.from(slotCounts.entries())
      .filter(([, count]) => maxCount >= 2 && count === maxCount)
      .map(([slot]) => slot)
  );
  const anyBusy = sortSlotsCanonically(
    Array.from(slotCounts.entries())
      .filter(([, count]) => count >= 1)
      .map(([slot]) => slot)
  );

  const busySource = recurring.length > 0 ? recurring : anyBusy;
  const busyPattern = describeBusyDays(busySource);
  const busyLine = busyPattern
    ? `${busyPattern} ${recurring.length > 0 ? 'are busy' : 'have some busy time'} in your planning weeks.`
    : 'No recurring busy time is marked in your planning weeks.';

  const weekendMorningsFree = planningWeeks.every(
    (week) => !week.includes('Sat 10:00') && !week.includes('Sun 10:00')
  );
  const weekendAfternoonsFree = planningWeeks.every(
    (week) => !week.includes('Sat 16:00') && !week.includes('Sun 16:00')
  );

  let weekendLine: string;
  if (!allowWeekend) {
    weekendLine = weekendMorningsFree && weekendAfternoonsFree
      ? 'Weekends are free, but you chose not to use them.'
      : 'Weekend sessions are not allowed in your review.';
  } else if (weekendMorningsFree && weekendAfternoonsFree) {
    weekendLine = 'Weekend mornings and afternoons are available.';
  } else if (weekendMorningsFree) {
    weekendLine = 'Weekend mornings are available.';
  } else if (weekendAfternoonsFree) {
    weekendLine = 'Weekend afternoons are available.';
  } else {
    weekendLine = 'Weekends have limited free time.';
  }

  const validationLine = '5 sessions × 60 minutes = 300 minutes each week.';
  const goalLine = goalSummaryLine(goalLabel, customText);

  return { goalLine, busyLine, weekendLine, validationLine };
}

/** Plain-English explanation for the weekend reversal panel. */
export function explainWeekendChange(
  weekendOriginalFit: number,
  weekendRevisedFit: number,
  weekendRevisedMissed: number
): string {
  const diff = weekendOriginalFit - weekendRevisedFit;
  if (diff > 0) {
    return `Only Saturday and Sunday mornings were marked busy in these two weeks. The revised plan put sessions there, so it lost ${weekendRevisedMissed} ${weekendRevisedMissed === 1 ? 'session' : 'sessions'} and the original plan now fits more.`;
  }
  if (diff === 0) {
    return 'Only Saturday and Sunday mornings were marked busy in these two weeks. Both plans fit the same number of sessions.';
  }
  return 'Only Saturday and Sunday mornings were marked busy in these two weeks. The revised plan still fits more sessions.';
}
