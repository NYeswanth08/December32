import ICAL from 'ical.js';
import type {
  IcsImportReport,
  IcsParseWarning,
  InMemoryEventSpan,
  SlotLabel,
  WeekDateInfo,
} from '../types/contract';
import { ALL_SLOTS, sortSlotsCanonically } from './slots';
import {
  addDaysToISO,
  formatISODate,
  getDayUtcRange,
  getSlotUtcInterval,
  isValidTimeZone,
  zonedWallTimeToUtcMs,
} from './timezone';

const MAX_ICS_BYTES = 5 * 1024 * 1024; // 5 MB safety guard
const MAX_VEVENTS = 5000;
const MAX_RECURRENCE_ITERATIONS = 5000;

export class IcsImportError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'IcsImportError';
  }
}

interface ParsedOccurrenceBounds {
  startUtcMs?: number;
  endUtcMs?: number;
  floating?: InMemoryEventSpan['floating'];
  allDay?: InMemoryEventSpan['allDay'];
  usedUnknownTzid: boolean;
  missingDuration: boolean;
}

function getParamTzid(prop: ICAL.Property | null): string | null {
  if (!prop) return null;
  const raw = prop.getParameter('tzid');
  return typeof raw === 'string' && raw.trim() ? raw.trim() : null;
}

function isFloatingProp(prop: ICAL.Property | null, time: ICAL.Time): boolean {
  if (!prop || time.isDate) return false;
  const rawVal = prop.getFirstValue();
  const str = typeof rawVal === 'string' ? rawVal : '';
  if (str.endsWith('Z') || time.zone?.tzid === 'UTC') return false;
  if (getParamTzid(prop)) return false;
  if (time.zone && time.zone.tzid && time.zone.tzid !== 'floating') return false;
  return true;
}

function timeToIsoDate(t: ICAL.Time): string {
  return formatISODate(t.year, t.month, t.day);
}

function resolveTimeToUtcMs(
  time: ICAL.Time,
  propTzid: string | null,
  vtimezoneMap: Map<string, ICAL.Timezone>,
  fallbackTimeZone: string
): { utcMs: number; usedUnknownTzid: boolean } {
  // Explicit UTC time
  if (time.zone?.tzid === 'UTC' || propTzid === 'UTC' || propTzid === 'Etc/UTC') {
    return {
      utcMs: Date.UTC(time.year, time.month - 1, time.day, time.hour, time.minute, time.second, 0),
      usedUnknownTzid: false,
    };
  }

  // Embedded VTIMEZONE definition takes precedence over host tables
  const tzKey = propTzid ?? time.zone?.tzid ?? null;
  if (tzKey && vtimezoneMap.has(tzKey)) {
    const tzObj = vtimezoneMap.get(tzKey)!;
    const offsetSeconds = tzObj.utcOffset(time);
    const localAsUtc = Date.UTC(
      time.year,
      time.month - 1,
      time.day,
      time.hour,
      time.minute,
      time.second,
      0
    );
    return { utcMs: localAsUtc - offsetSeconds * 1000, usedUnknownTzid: false };
  }

  // IANA TZID without embedded VTIMEZONE (common in Google/Apple exports)
  if (tzKey && tzKey !== 'floating' && isValidTimeZone(tzKey)) {
    return {
      utcMs: zonedWallTimeToUtcMs(
        time.year,
        time.month,
        time.day,
        time.hour,
        time.minute,
        tzKey,
        time.second
      ),
      usedUnknownTzid: false,
    };
  }

  // Unknown TZID (e.g., Windows display name lacking VTIMEZONE) -> flag warning & use user TZ
  return {
    utcMs: zonedWallTimeToUtcMs(
      time.year,
      time.month,
      time.day,
      time.hour,
      time.minute,
      fallbackTimeZone,
      time.second
    ),
    usedUnknownTzid: Boolean(tzKey && tzKey !== 'floating'),
  };
}

function getDurationFromComponent(vevent: ICAL.Component): ICAL.Duration | null {
  const durProp = vevent.getFirstProperty('duration');
  if (!durProp) return null;
  const val = durProp.getFirstValue();
  if (val instanceof ICAL.Duration) return val;
  if (typeof val === 'string') {
    try {
      return ICAL.Duration.fromString(val);
    } catch {
      return null;
    }
  }
  return null;
}

function buildOccurrenceBounds(
  vevent: ICAL.Component,
  startTime: ICAL.Time,
  explicitEndTime: ICAL.Time | null,
  duration: ICAL.Duration | null,
  vtimezoneMap: Map<string, ICAL.Timezone>,
  fallbackTimeZone: string
): ParsedOccurrenceBounds {
  const dtstartProp = vevent.getFirstProperty('dtstart');
  const dtendProp = vevent.getFirstProperty('dtend');
  const startTzid = getParamTzid(dtstartProp);
  const endTzid = getParamTzid(dtendProp) ?? startTzid;

  // All-day event (VALUE=DATE)
  if (startTime.isDate) {
    const startDate = timeToIsoDate(startTime);
    let endDateExclusive: string;
    if (explicitEndTime) {
      endDateExclusive = timeToIsoDate(explicitEndTime);
      if (endDateExclusive <= startDate) {
        endDateExclusive = addDaysToISO(startDate, 1);
      }
    } else if (duration) {
      const endCopy = startTime.clone();
      endCopy.addDuration(duration);
      endDateExclusive = timeToIsoDate(endCopy);
      if (endDateExclusive <= startDate) {
        endDateExclusive = addDaysToISO(startDate, 1);
      }
    } else {
      endDateExclusive = addDaysToISO(startDate, 1);
    }
    return {
      allDay: { startDate, endDateExclusive },
      usedUnknownTzid: false,
      missingDuration: false,
    };
  }

  let endTime = explicitEndTime;
  let missingDuration = false;
  if (!endTime) {
    if (duration) {
      endTime = startTime.clone();
      endTime.addDuration(duration);
    } else {
      // RFC 5545 defaults a timed VEVENT without DTEND/DURATION to zero length.
      // Surface a warning so the user knows this entry cannot block slots reliably.
      endTime = startTime.clone();
      missingDuration = true;
    }
  }

  // Floating wall-clock event (no Z and no TZID)
  if (isFloatingProp(dtstartProp, startTime)) {
    return {
      floating: {
        startDate: timeToIsoDate(startTime),
        startHour: startTime.hour,
        startMinute: startTime.minute,
        endDate: timeToIsoDate(endTime),
        endHour: endTime.hour,
        endMinute: endTime.minute,
      },
      usedUnknownTzid: false,
      missingDuration,
    };
  }

  const startRes = resolveTimeToUtcMs(startTime, startTzid, vtimezoneMap, fallbackTimeZone);
  const endRes = resolveTimeToUtcMs(endTime, endTzid, vtimezoneMap, fallbackTimeZone);

  return {
    startUtcMs: startRes.utcMs,
    endUtcMs: endRes.utcMs,
    usedUnknownTzid: startRes.usedUnknownTzid || endRes.usedUnknownTzid,
    missingDuration,
  };
}

function spanOverlapsUtcWindow(
  span: InMemoryEventSpan,
  windowStartMs: number,
  windowEndMs: number,
  timeZone: string
): boolean {
  const { startMs, endMs } = resolveSpanToUtcInterval(span, timeZone);
  if (endMs <= startMs) return false;
  return Math.max(startMs, windowStartMs) < Math.min(endMs, windowEndMs);
}

export function resolveSpanToUtcInterval(
  span: InMemoryEventSpan,
  timeZone: string
): { startMs: number; endMs: number } {
  if (span.allDay) {
    const startMs = getDayUtcRange(span.allDay.startDate, timeZone).startMs;
    const endMs = getDayUtcRange(span.allDay.endDateExclusive, timeZone).startMs;
    return { startMs, endMs };
  }
  if (span.floating) {
    const [sy, sm, sd] = span.floating.startDate.split('-').map(Number);
    const [ey, em, ed] = span.floating.endDate.split('-').map(Number);
    return {
      startMs: zonedWallTimeToUtcMs(
        sy,
        sm,
        sd,
        span.floating.startHour,
        span.floating.startMinute,
        timeZone
      ),
      endMs: zonedWallTimeToUtcMs(
        ey,
        em,
        ed,
        span.floating.endHour,
        span.floating.endMinute,
        timeZone
      ),
    };
  }
  return { startMs: span.startUtcMs ?? 0, endMs: span.endUtcMs ?? 0 };
}

/**
 * Pure projection from anonymized in-memory event spans onto 6 weeks × 14 slots.
 * Strict overlap check: touching endpoints (eventEnd === slotStart) DO NOT collide.
 */
export function projectSpansToWeeks(
  spans: readonly InMemoryEventSpan[],
  startMondayISO: string,
  timeZone: string
): SlotLabel[][] {
  const resolved = spans
    .map((span) => resolveSpanToUtcInterval(span, timeZone))
    .filter((iv) => iv.endMs > iv.startMs);

  const weeks: SlotLabel[][] = [];
  for (let w = 0; w < 6; w++) {
    const blocked: SlotLabel[] = [];
    for (const slot of ALL_SLOTS) {
      const slotIv = getSlotUtcInterval(startMondayISO, w, slot, timeZone);
      const collides = resolved.some(
        (ev) => Math.max(ev.startMs, slotIv.startMs) < Math.min(ev.endMs, slotIv.endMs)
      );
      if (collides) blocked.push(slot);
    }
    weeks.push(sortSlotsCanonically(blocked));
  }
  return weeks;
}

function getRecurrenceIdKey(
  prop: ICAL.Property | null,
  vtimezoneMap: Map<string, ICAL.Timezone>,
  fallbackTimeZone: string
): string | null {
  if (!prop) return null;
  const val = prop.getFirstValue();
  if (!(val instanceof ICAL.Time)) return null;
  if (val.isDate) {
    return `DATE:${timeToIsoDate(val)}`;
  }
  const tzid = getParamTzid(prop);
  if (isFloatingProp(prop, val)) {
    return `FLOAT:${timeToIsoDate(val)}T${String(val.hour).padStart(2, '0')}${String(val.minute).padStart(2, '0')}${String(val.second).padStart(2, '0')}`;
  }
  const res = resolveTimeToUtcMs(val, tzid, vtimezoneMap, fallbackTimeZone);
  return `UTC:${res.utcMs}`;
}

function getExdateKeys(
  vevent: ICAL.Component,
  vtimezoneMap: Map<string, ICAL.Timezone>,
  fallbackTimeZone: string
): Set<string> {
  const keys = new Set<string>();
  const exProps = vevent.getAllProperties('exdate');
  for (const prop of exProps) {
    const tzid = getParamTzid(prop);
    const values = prop.getValues();
    for (const v of values) {
      if (!(v instanceof ICAL.Time)) continue;
      if (v.isDate) {
        keys.add(`DATE:${timeToIsoDate(v)}`);
      } else if (isFloatingProp(prop, v)) {
        keys.add(
          `FLOAT:${timeToIsoDate(v)}T${String(v.hour).padStart(2, '0')}${String(v.minute).padStart(2, '0')}${String(v.second).padStart(2, '0')}`
        );
      } else {
        const res = resolveTimeToUtcMs(v, tzid, vtimezoneMap, fallbackTimeZone);
        keys.add(`UTC:${res.utcMs}`);
      }
    }
  }
  return keys;
}

function getOccurrenceKey(
  occTime: ICAL.Time,
  dtstartProp: ICAL.Property | null,
  vtimezoneMap: Map<string, ICAL.Timezone>,
  fallbackTimeZone: string
): string {
  if (occTime.isDate) {
    return `DATE:${timeToIsoDate(occTime)}`;
  }
  const tzid = getParamTzid(dtstartProp);
  if (isFloatingProp(dtstartProp, occTime)) {
    return `FLOAT:${timeToIsoDate(occTime)}T${String(occTime.hour).padStart(2, '0')}${String(occTime.minute).padStart(2, '0')}${String(occTime.second).padStart(2, '0')}`;
  }
  const res = resolveTimeToUtcMs(occTime, tzid, vtimezoneMap, fallbackTimeZone);
  return `UTC:${res.utcMs}`;
}

function parseWarningCollector() {
  const counts = new Map<IcsParseWarning['code'], number>();
  const messages: Record<IcsParseWarning['code'], string> = {
    UNKNOWN_TZID:
      'Unknown TZID without an embedded VTIMEZONE definition; interpreted using your selected local time zone.',
    MISSING_DURATION:
      'Event had no DTEND or DURATION; treated as zero-length and cannot reliably block a slot.',
    UNSUPPORTED_RRULE:
      'An event contained an unreadable or unsupported RRULE and could not be expanded.',
    MALFORMED_EVENT:
      'One or more VEVENT entries had unreadable timestamps and were skipped.',
    CANCELLED_IGNORED: 'Cancelled events or overridden cancelled instances were excluded.',
    TRANSPARENT_IGNORED: 'Events marked free/transparent (TRANSP:TRANSPARENT) were excluded.',
    TRUNCATED_RECURRENCE:
      'A recurring series exceeded the safety expansion cap; verify late weeks manually.',
    OUT_OF_WINDOW: 'Events outside the selected 6-week rehearsal window were ignored.',
  };

  return {
    add(code: IcsParseWarning['code'], amount = 1) {
      counts.set(code, (counts.get(code) ?? 0) + amount);
    },
    build(): { warnings: IcsParseWarning[]; requiresAcknowledgment: boolean } {
      const blockingCodes = new Set<IcsParseWarning['code']>([
        'UNKNOWN_TZID',
        'MISSING_DURATION',
        'UNSUPPORTED_RRULE',
        'MALFORMED_EVENT',
        'TRUNCATED_RECURRENCE',
      ]);
      const warnings: IcsParseWarning[] = [];
      let requiresAcknowledgment = false;
      for (const [code, count] of counts.entries()) {
        if (count > 0) {
          warnings.push({ code, count, message: messages[code] });
          if (blockingCodes.has(code)) requiresAcknowledgment = true;
        }
      }
      return { warnings, requiresAcknowledgment };
    },
  };
}

/**
 * Parse a local .ics string strictly in memory using ical.js.
 * Zero event titles, descriptions, attendees, or raw text are stored or returned.
 */
export function parseIcsToReport(
  icsText: string,
  fileName: string,
  startMondayISO: string,
  timeZone: string
): { report: IcsImportReport; weeks: SlotLabel[][] } {
  const byteSize = new TextEncoder().encode(icsText).byteLength;
  if (byteSize > MAX_ICS_BYTES) {
    throw new IcsImportError('File exceeds the 5 MB safety limit for local browser parsing.');
  }
  if (!icsText.trim() || !icsText.includes('BEGIN:VCALENDAR')) {
    throw new IcsImportError('File is not a valid iCalendar (.ics) document (missing BEGIN:VCALENDAR).');
  }

  let jcalData: unknown;
  try {
    jcalData = ICAL.parse(icsText);
  } catch {
    throw new IcsImportError('Could not parse iCalendar syntax. Ensure the file is a valid RFC 5545 .ics export.');
  }

  let root: ICAL.Component;
  try {
    root = new ICAL.Component(jcalData as never);
  } catch {
    throw new IcsImportError('Calendar structure was unreadable after parsing.');
  }

  if (root.name !== 'vcalendar') {
    throw new IcsImportError('Expected a top-level VCALENDAR component.');
  }

  // Build per-file VTIMEZONE lookup map (no global pollution across imports)
  const vtimezoneMap = new Map<string, ICAL.Timezone>();
  for (const tzComp of root.getAllSubcomponents('vtimezone')) {
    const tzid = tzComp.getFirstPropertyValue('tzid');
    if (typeof tzid === 'string' && tzid.trim()) {
      try {
        vtimezoneMap.set(tzid.trim(), new ICAL.Timezone({ component: tzComp, tzid: tzid.trim() }));
      } catch {
        // Invalid VTIMEZONE falls through to IANA / warning check.
      }
    }
  }

  const vevents = root.getAllSubcomponents('vevent');
  if (vevents.length === 0) {
    throw new IcsImportError('Calendar file contained zero VEVENT entries.');
  }
  if (vevents.length > MAX_VEVENTS) {
    throw new IcsImportError(`Calendar has ${vevents.length} events (limit ${MAX_VEVENTS}). Export a shorter date range.`);
  }

  const windowStartMs = getDayUtcRange(startMondayISO, timeZone).startMs;
  const windowEndMs = getDayUtcRange(addDaysToISO(startMondayISO, 42), timeZone).startMs;
  const padMs = 2 * 24 * 60 * 60 * 1000;

  const warningBag = parseWarningCollector();
  let cancelledIgnored = 0;
  let transparentIgnored = 0;
  let outOfWindowIgnored = 0;

  // Separate RECURRENCE-ID overrides from base VEVENTs keyed by UID.
  const overrideKeysByUid = new Map<string, Set<string>>();
  const overrideVevents: ICAL.Component[] = [];
  const baseVevents: ICAL.Component[] = [];

  for (const ve of vevents) {
    const recProp = ve.getFirstProperty('recurrence-id');
    if (recProp) {
      const uid = String(ve.getFirstPropertyValue('uid') ?? '');
      const key = getRecurrenceIdKey(recProp, vtimezoneMap, timeZone);
      if (uid && key) {
        if (!overrideKeysByUid.has(uid)) overrideKeysByUid.set(uid, new Set());
        overrideKeysByUid.get(uid)!.add(key);
      }
      overrideVevents.push(ve);
    } else {
      baseVevents.push(ve);
    }
  }

  const spans: InMemoryEventSpan[] = [];
  let nextSpanIndex = 0;

  const pushSpan = (bounds: ParsedOccurrenceBounds) => {
    if (bounds.usedUnknownTzid) warningBag.add('UNKNOWN_TZID');
    if (bounds.missingDuration) warningBag.add('MISSING_DURATION');

    const candidate: InMemoryEventSpan = {
      index: nextSpanIndex++,
      startUtcMs: bounds.startUtcMs,
      endUtcMs: bounds.endUtcMs,
      floating: bounds.floating,
      allDay: bounds.allDay,
    };
    if (spanOverlapsUtcWindow(candidate, windowStartMs, windowEndMs, timeZone)) {
      spans.push(candidate);
    } else {
      outOfWindowIgnored += 1;
    }
  };

  // Process explicit RECURRENCE-ID overrides (moved or cancelled single occurrences).
  for (const ve of overrideVevents) {
    const status = String(ve.getFirstPropertyValue('status') ?? '').toUpperCase();
    if (status === 'CANCELLED') {
      cancelledIgnored += 1;
      continue;
    }
    const transp = String(ve.getFirstPropertyValue('transp') ?? '').toUpperCase();
    if (transp === 'TRANSPARENT') {
      transparentIgnored += 1;
      continue;
    }
    const dtstartProp = ve.getFirstProperty('dtstart');
    const dtstartVal = dtstartProp?.getFirstValue();
    if (!(dtstartVal instanceof ICAL.Time)) {
      warningBag.add('MALFORMED_EVENT');
      continue;
    }
    const dtendVal = ve.getFirstProperty('dtend')?.getFirstValue();
    const explicitEnd = dtendVal instanceof ICAL.Time ? dtendVal : null;
    const duration = getDurationFromComponent(ve);
    pushSpan(buildOccurrenceBounds(ve, dtstartVal, explicitEnd, duration, vtimezoneMap, timeZone));
  }

  // Process base events (single and recurring).
  for (const ve of baseVevents) {
    const status = String(ve.getFirstPropertyValue('status') ?? '').toUpperCase();
    if (status === 'CANCELLED') {
      cancelledIgnored += 1;
      continue;
    }
    const transp = String(ve.getFirstPropertyValue('transp') ?? '').toUpperCase();
    if (transp === 'TRANSPARENT') {
      transparentIgnored += 1;
      continue;
    }

    const dtstartProp = ve.getFirstProperty('dtstart');
    const dtstartVal = dtstartProp?.getFirstValue();
    if (!(dtstartVal instanceof ICAL.Time)) {
      warningBag.add('MALFORMED_EVENT');
      continue;
    }
    const dtendVal = ve.getFirstProperty('dtend')?.getFirstValue();
    const baseEnd = dtendVal instanceof ICAL.Time ? dtendVal : null;
    const duration =
      getDurationFromComponent(ve) ??
      (baseEnd ? baseEnd.subtractDateTz(dtstartVal) : null);

    const hasRrule = ve.hasProperty('rrule') || ve.hasProperty('rdate');
    if (!hasRrule) {
      pushSpan(buildOccurrenceBounds(ve, dtstartVal, baseEnd, duration, vtimezoneMap, timeZone));
      continue;
    }

    // Recurring event expansion
    const uid = String(ve.getFirstPropertyValue('uid') ?? '');
    const overrideKeys = uid ? overrideKeysByUid.get(uid) : undefined;
    const exdateKeys = getExdateKeys(ve, vtimezoneMap, timeZone);

    let iter: ICAL.RecurExpansion;
    try {
      // Expand using base DTSTART; we compare EXDATE & RECURRENCE-ID explicitly for timezone accuracy.
      const rruleProp = ve.getFirstProperty('rrule');
      if (rruleProp) {
        const rruleVal = rruleProp.getFirstValue();
        if (!(rruleVal instanceof ICAL.Recur)) {
          warningBag.add('UNSUPPORTED_RRULE');
          continue;
        }
      }
      iter = new ICAL.RecurExpansion({
        component: ve,
        dtstart: dtstartVal,
      });
    } catch {
      warningBag.add('UNSUPPORTED_RRULE');
      continue;
    }

    let iterations = 0;
    let next: ICAL.Time | null | undefined;
    try {
      while ((next = iter.next()) != null) {
        iterations += 1;
        if (iterations > MAX_RECURRENCE_ITERATIONS) {
          warningBag.add('TRUNCATED_RECURRENCE');
          break;
        }

        // Approximate stop check against padded end of 6-week window.
        const approxUtc = Date.UTC(
          next.year,
          next.month - 1,
          next.day,
          next.isDate ? 0 : next.hour,
          next.isDate ? 0 : next.minute,
          0
        );
        if (approxUtc > windowEndMs + padMs) {
          break;
        }

        const occKey = getOccurrenceKey(next, dtstartProp, vtimezoneMap, timeZone);
        if (exdateKeys.has(occKey)) {
          continue;
        }
        if (overrideKeys && overrideKeys.has(occKey)) {
          continue;
        }

        // Skip clearly ancient occurrences before doing full timezone math
        if (approxUtc + 7 * 24 * 60 * 60 * 1000 < windowStartMs - padMs) {
          continue;
        }

        const bounds = buildOccurrenceBounds(
          ve,
          next,
          null,
          duration,
          vtimezoneMap,
          timeZone
        );
        pushSpan(bounds);
      }
    } catch {
      warningBag.add('UNSUPPORTED_RRULE');
    }
  }

  const weeks = projectSpansToWeeks(spans, startMondayISO, timeZone);
  const blockedSlotOccurrences = weeks.reduce((acc, w) => acc + w.length, 0);
  const { warnings, requiresAcknowledgment } = warningBag.build();

  const report: IcsImportReport = {
    fileName,
    importedAt: new Date().toISOString(),
    totalEventsRead: vevents.length,
    activeSpansInWindow: spans.length,
    blockedSlotOccurrences,
    cancelledIgnored,
    transparentIgnored,
    outOfWindowIgnored,
    warnings,
    requiresAcknowledgment,
    spans,
  };

  return { report, weeks };
}

export interface GeneratePlanIcsOptions {
  planName: 'Original' | 'Revised';
  slots: readonly SlotLabel[];
  startMondayISO: string;
  timeZone: string;
  weekInfos: readonly WeekDateInfo[];
}

/**
 * Generate a valid RFC 5545 .ics export for the selected plan across Weeks 1–6
 * using ical.js serialization. Outputs UTC timestamps converted from the chosen
 * local time zone so DST shifts never distort session hours.
 */
export function generatePlanIcs(options: GeneratePlanIcsOptions): string {
  const { planName, slots, startMondayISO, timeZone } = options;
  const vcal = new ICAL.Component(['vcalendar', [], []]);
  vcal.updatePropertyWithValue('prodid', '-//December 32//Schedule Rehearsal//EN');
  vcal.updatePropertyWithValue('version', '2.0');
  vcal.updatePropertyWithValue('calscale', 'GREGORIAN');
  vcal.updatePropertyWithValue('method', 'PUBLISH');
  vcal.updatePropertyWithValue('x-wr-calname', `December 32 — ${planName} Plan (300 min/week)`);
  vcal.updatePropertyWithValue('x-wr-timezone', timeZone);

  const stamp = ICAL.Time.now();
  stamp.zone = ICAL.Timezone.utcTimezone;

  const sortedSlots = sortSlotsCanonically(slots);

  for (let w = 0; w < 6; w++) {
    for (const slot of sortedSlots) {
      const iv = getSlotUtcInterval(startMondayISO, w, slot, timeZone);
      const startDt = ICAL.Time.fromJSDate(new Date(iv.startMs), true);
      const endDt = ICAL.Time.fromJSDate(new Date(iv.endMs), true);

      const vevent = new ICAL.Component('vevent');
      const safeSlotId = slot.replace(/[^A-Za-z0-9]/g, '');
      vevent.updatePropertyWithValue(
        'uid',
        `dec32-${planName.toLowerCase()}-${startMondayISO}-w${w + 1}-${safeSlotId}@december32.local`
      );
      vevent.updatePropertyWithValue('dtstamp', stamp);
      vevent.updatePropertyWithValue('dtstart', startDt);
      vevent.updatePropertyWithValue('dtend', endDt);
      vevent.updatePropertyWithValue(
        'summary',
        `December 32 Study Session (${planName} Plan · Week ${w + 1})`
      );
      vevent.updatePropertyWithValue(
        'description',
        `Rehearsal slot ${slot} (${timeZone}). Five 60-minute sessions per week = 300 minutes/week. Measures scheduled availability only.`
      );
      vevent.updatePropertyWithValue('status', 'CONFIRMED');
      vevent.updatePropertyWithValue('transp', 'OPAQUE');

      vcal.addSubcomponent(vevent);
    }
  }

  return vcal.toString();
}
