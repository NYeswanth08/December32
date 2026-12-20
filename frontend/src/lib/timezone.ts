import type { DayCode, SlotLabel, WeekDateInfo } from '../types/contract';
import { DAYS, getSlotDay, getSlotStartTime } from './slots';

export const DEFAULT_START_MONDAY = '2027-01-04'; // Monday immediately after New Year 2027

const FALLBACK_TIME_ZONES = [
  'UTC',
  'America/New_York',
  'America/Chicago',
  'America/Denver',
  'America/Los_Angeles',
  'America/Toronto',
  'America/Sao_Paulo',
  'Europe/London',
  'Europe/Dublin',
  'Europe/Berlin',
  'Europe/Paris',
  'Asia/Kolkata',
  'Asia/Singapore',
  'Asia/Tokyo',
  'Australia/Sydney',
  'Pacific/Auckland',
];

export interface ZonedDateParts {
  year: number;
  month: number; // 1..12
  day: number; // 1..31
  hour: number; // 0..23
  minute: number; // 0..59
  second: number; // 0..59
}

export function isValidTimeZone(tz: string): boolean {
  if (!tz || typeof tz !== 'string') return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

export function getBrowserTimeZone(): string {
  try {
    const resolved = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (resolved && isValidTimeZone(resolved)) return resolved;
  } catch {
    // Fallback below.
  }
  return 'UTC';
}

export function getSupportedTimeZones(): string[] {
  const local = getBrowserTimeZone();
  try {
    const intl = Intl as typeof Intl & { supportedValuesOf?: (key: string) => string[] };
    if (typeof intl.supportedValuesOf === 'function') {
      const list = intl.supportedValuesOf('timeZone');
      if (Array.isArray(list) && list.length > 0) {
        const result = [...list];
        if (!result.includes('UTC')) result.unshift('UTC');
        if (!result.includes(local)) result.unshift(local);
        return result;
      }
    }
  } catch {
    // Use curated fallback.
  }
  const result = [...FALLBACK_TIME_ZONES];
  if (!result.includes('UTC')) result.unshift('UTC');
  if (!result.includes(local)) result.unshift(local);
  return result;
}

export function parseISODate(dateStr: string): { year: number; month: number; day: number } {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr);
  if (!match) {
    throw new Error(`Invalid ISO date: ${dateStr}`);
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const check = new Date(Date.UTC(year, month - 1, day));
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    throw new Error(`Out-of-range ISO date: ${dateStr}`);
  }
  return { year, month, day };
}

export function formatISODate(year: number, month: number, day: number): string {
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export function addDaysToISO(dateStr: string, days: number): string {
  const { year, month, day } = parseISODate(dateStr);
  const dt = new Date(Date.UTC(year, month - 1, day + days));
  return formatISODate(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
}

/** 0 = Monday, 6 = Sunday */
export function isoWeekdayIndex(dateStr: string): number {
  const { year, month, day } = parseISODate(dateStr);
  const jsDay = new Date(Date.UTC(year, month - 1, day)).getUTCDay(); // 0=Sun..6=Sat
  return (jsDay + 6) % 7;
}

/** Snap any chosen date back to the Monday of that local calendar week. */
export function normalizeToMonday(dateStr: string): string {
  try {
    const idx = isoWeekdayIndex(dateStr);
    return addDaysToISO(dateStr, -idx);
  } catch {
    return DEFAULT_START_MONDAY;
  }
}

export function compareISODates(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

const formatterCache = new Map<string, Intl.DateTimeFormat>();

function getPartsFormatter(timeZone: string): Intl.DateTimeFormat {
  let fmt = formatterCache.get(timeZone);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    formatterCache.set(timeZone, fmt);
  }
  return fmt;
}

export function utcMsToZonedParts(utcMs: number, timeZone: string): ZonedDateParts {
  const parts = getPartsFormatter(timeZone).formatToParts(new Date(utcMs));
  const map: Record<string, number> = {};
  for (const part of parts) {
    if (part.type !== 'literal') {
      map[part.type] = Number(part.value);
    }
  }
  const hour = map.hour === 24 ? 0 : map.hour;
  return {
    year: map.year,
    month: map.month,
    day: map.day,
    hour,
    minute: map.minute,
    second: map.second,
  };
}

/** Returns (local wall clock interpreted as UTC) - actual UTC epoch ms. */
export function getTimeZoneOffsetMs(utcMs: number, timeZone: string): number {
  const p = utcMsToZonedParts(utcMs, timeZone);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second, 0);
  const roundedUtc = Math.floor(utcMs / 1000) * 1000;
  return asUtc - roundedUtc;
}

/**
 * Convert a local wall-clock date/time in an IANA timezone to UTC epoch ms.
 * Uses a two-pass iterative offset solver so DST transitions are handled reliably.
 * For nonexistent spring-forward wall times, advances consistently to the post-gap instant.
 */
export function zonedWallTimeToUtcMs(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  timeZone: string,
  second = 0
): number {
  if (timeZone === 'UTC' || timeZone === 'Etc/UTC') {
    return Date.UTC(year, month - 1, day, hour, minute, second, 0);
  }
  const wallAsUtc = Date.UTC(year, month - 1, day, hour, minute, second, 0);
  const offset1 = getTimeZoneOffsetMs(wallAsUtc, timeZone);
  const cand1 = wallAsUtc - offset1;
  const offset2 = getTimeZoneOffsetMs(cand1, timeZone);
  const cand2 = wallAsUtc - offset2;
  if (cand1 === cand2) return cand1;
  // Check whether cand2 matches the requested wall clock (handles fall-back & boundary crossings).
  const check2 = utcMsToZonedParts(cand2, timeZone);
  const wall2AsUtc = Date.UTC(
    check2.year,
    check2.month - 1,
    check2.day,
    check2.hour,
    check2.minute,
    check2.second,
    0
  );
  if (wall2AsUtc === wallAsUtc) return cand2;
  return cand1;
}

export function formatOffsetLabel(offsetMs: number): string {
  const sign = offsetMs >= 0 ? '+' : '-';
  const absMin = Math.round(Math.abs(offsetMs) / 60000);
  const hrs = Math.floor(absMin / 60);
  const mins = absMin % 60;
  return `UTC${sign}${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}`;
}

export function getDayUtcRange(dateISO: string, timeZone: string): { startMs: number; endMs: number } {
  const { year, month, day } = parseISODate(dateISO);
  const nextISO = addDaysToISO(dateISO, 1);
  const next = parseISODate(nextISO);
  const startMs = zonedWallTimeToUtcMs(year, month, day, 0, 0, timeZone);
  const endMs = zonedWallTimeToUtcMs(next.year, next.month, next.day, 0, 0, timeZone);
  return { startMs, endMs };
}

export function getSlotUtcInterval(
  startMondayISO: string,
  weekIndex: number,
  slot: SlotLabel,
  timeZone: string
): { startMs: number; endMs: number; dateISO: string } {
  const day = getSlotDay(slot);
  const dayOffset = DAYS.indexOf(day);
  const dateISO = addDaysToISO(startMondayISO, weekIndex * 7 + dayOffset);
  const { year, month, day: dNum } = parseISODate(dateISO);
  const [hourStr, minStr] = getSlotStartTime(slot).split(':');
  const startHour = Number(hourStr);
  const startMinute = Number(minStr);
  const startMs = zonedWallTimeToUtcMs(year, month, dNum, startHour, startMinute, timeZone);
  const endMs = zonedWallTimeToUtcMs(year, month, dNum, startHour + 1, startMinute, timeZone);
  return { startMs, endMs, dateISO };
}

export function formatShortDate(dateISO: string): string {
  const { year, month, day } = parseISODate(dateISO);
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(Date.UTC(year, month - 1, day)));
}

export function formatFullDate(dateISO: string): string {
  const { year, month, day } = parseISODate(dateISO);
  return new Intl.DateTimeFormat('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(Date.UTC(year, month - 1, day)));
}

export function buildSixWeekDates(startMondayISO: string, timeZone: string): WeekDateInfo[] {
  const normalizedMonday = normalizeToMonday(startMondayISO);
  const weeks: WeekDateInfo[] = [];

  for (let w = 0; w < 6; w++) {
    const mondayISO = addDaysToISO(normalizedMonday, w * 7);
    const sundayISO = addDaysToISO(mondayISO, 6);
    const datesByDay = {} as Record<DayCode, string>;
    for (let d = 0; d < 7; d++) {
      datesByDay[DAYS[d]] = addDaysToISO(mondayISO, d);
    }

    const startRange = getDayUtcRange(mondayISO, timeZone);
    const endRange = getDayUtcRange(sundayISO, timeZone);
    const startOffset = getTimeZoneOffsetMs(startRange.startMs, timeZone);
    const endOffset = getTimeZoneOffsetMs(endRange.endMs - 1000, timeZone);
    const hasDstShift = startOffset !== endOffset;

    const monParts = parseISODate(mondayISO);
    const sunParts = parseISODate(sundayISO);
    const monShort = formatShortDate(mondayISO);
    const sunShort = formatShortDate(sundayISO);
    const shortLabel =
      monParts.month === sunParts.month
        ? `${monShort}–${sunParts.day}`
        : `${monShort} – ${sunShort}`;
    const label = `${monShort} – ${sunShort}, ${sunParts.year}`;
    const startOffLabel = formatOffsetLabel(startOffset);
    const endOffLabel = formatOffsetLabel(endOffset);
    const boundarySummary = hasDstShift
      ? `Mon 00:00 (${startOffLabel}) → Sun 23:59 (${endOffLabel}) · DST clock change`
      : `Mon 00:00 → Sun 23:59 (${startOffLabel})`;

    weeks.push({
      weekNumber: w + 1,
      weekIndex: w,
      mondayISO,
      sundayISO,
      datesByDay,
      label,
      shortLabel,
      hasDstShift,
      boundarySummary,
    });
  }

  return weeks;
}

export function formatUtcTimestampForIcs(utcMs: number): string {
  const dt = new Date(utcMs);
  const yyyy = String(dt.getUTCFullYear()).padStart(4, '0');
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  const hh = String(dt.getUTCHours()).padStart(2, '0');
  const min = String(dt.getUTCMinutes()).padStart(2, '0');
  const ss = String(dt.getUTCSeconds()).padStart(2, '0');
  return `${yyyy}${mm}${dd}T${hh}${min}${ss}Z`;
}
