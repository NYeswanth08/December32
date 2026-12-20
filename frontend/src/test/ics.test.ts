import ICAL from 'ical.js';
import { describe, expect, it } from 'vitest';
import { IcsImportError, generatePlanIcs, parseIcsToReport, projectSpansToWeeks } from '../lib/ics';
import { buildSixWeekDates, DEFAULT_START_MONDAY } from '../lib/timezone';

const START = DEFAULT_START_MONDAY; // Mon 2027-01-04

function wrapCal(events: string, extraTop = ''): string {
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Synthetic Test//EN',
    extraTop,
    events,
    'END:VCALENDAR',
  ]
    .filter(Boolean)
    .join('\r\n');
}

describe('local .ics import & export', () => {
  it('handles UTC, adjacent endpoints (no collision), and partial overlaps', () => {
    const ics = wrapCal(
      [
        // Adjacent before Mon 19:00 (ends exactly at 19:00) -> MUST NOT collide
        'BEGIN:VEVENT',
        'UID:adj-before',
        'DTSTAMP:20261220T000000Z',
        'DTSTART:20270104T180000Z',
        'DTEND:20270104T190000Z',
        'SUMMARY:PRIVATE_ADJ_BEFORE',
        'END:VEVENT',
        // Adjacent after Mon 19:00 (starts at 20:00) -> collides ONLY with Mon 20:00
        'BEGIN:VEVENT',
        'UID:adj-after',
        'DTSTAMP:20261220T000000Z',
        'DTSTART:20270104T200000Z',
        'DTEND:20270104T210000Z',
        'SUMMARY:PRIVATE_AFTER',
        'END:VEVENT',
        // Partial overlap: Tue 19:45–20:15 -> collides with BOTH Tue 19:00 and Tue 20:00
        'BEGIN:VEVENT',
        'UID:partial',
        'DTSTAMP:20261220T000000Z',
        'DTSTART:20270105T194500Z',
        'DTEND:20270105T201500Z',
        'SUMMARY:PRIVATE_PARTIAL_SECRET',
        'END:VEVENT',
      ].join('\r\n')
    );

    const { report, weeks } = parseIcsToReport(ics, 'test.ics', START, 'UTC');
    expect(weeks[0]).toEqual(['Mon 20:00', 'Tue 19:00', 'Tue 20:00']);
    // Ensure zero sensitive titles leak into the report object.
    const serialized = JSON.stringify(report);
    expect(serialized).not.toContain('PRIVATE_');
  });

  it('handles floating wall time and re-projects across time zones', () => {
    const ics = wrapCal(
      [
        'BEGIN:VEVENT',
        'UID:float-1',
        'DTSTAMP:20261220T000000Z',
        'DTSTART:20270106T190000',
        'DTEND:20270106T200000',
        'SUMMARY:Floating dinner',
        'END:VEVENT',
      ].join('\r\n')
    );

    const ny = parseIcsToReport(ics, 'float.ics', START, 'America/New_York');
    expect(ny.weeks[0]).toEqual(['Wed 19:00']);
    const kolkata = projectSpansToWeeks(ny.report.spans, START, 'Asia/Kolkata');
    expect(kolkata[0]).toEqual(['Wed 19:00']);
  });

  it('handles IANA TZID without embedded VTIMEZONE and embedded VTIMEZONE', () => {
    const vtz = [
      'BEGIN:VTIMEZONE',
      'TZID:Custom/PlusTwo',
      'BEGIN:STANDARD',
      'DTSTART:19700101T000000',
      'TZOFFSETFROM:+0200',
      'TZOFFSETTO:+0200',
      'END:STANDARD',
      'END:VTIMEZONE',
    ].join('\r\n');

    const ics = wrapCal(
      [
        // 19:00 America/New_York (EST, UTC-5) on Mon Jan 4 = 00:00Z Tue Jan 5 -> Mon 19:00 in NY
        'BEGIN:VEVENT',
        'UID:iana-1',
        'DTSTAMP:20261220T000000Z',
        'DTSTART;TZID=America/New_York:20270104T190000',
        'DTEND;TZID=America/New_York:20270104T200000',
        'END:VEVENT',
        // 21:00 Custom/PlusTwo = 19:00Z = 14:00 NY (no collision in NY, collides with Thu 19:00 in UTC)
        'BEGIN:VEVENT',
        'UID:custom-vtz',
        'DTSTAMP:20261220T000000Z',
        'DTSTART;TZID=Custom/PlusTwo:20270107T210000',
        'DTEND;TZID=Custom/PlusTwo:20270107T220000',
        'END:VEVENT',
      ].join('\r\n'),
      vtz
    );

    const utcRes = parseIcsToReport(ics, 'tz.ics', START, 'UTC');
    expect(utcRes.weeks[0]).toEqual(['Thu 19:00']);
    expect(utcRes.report.requiresAcknowledgment).toBe(false);

    const nyRes = parseIcsToReport(ics, 'tz.ics', START, 'America/New_York');
    expect(nyRes.weeks[0]).toEqual(['Mon 19:00']);
  });

  it('handles RRULE, EXDATE, RECURRENCE-ID moved/cancelled, STATUS:CANCELLED, and TRANSP:TRANSPARENT', () => {
    const ics = wrapCal(
      [
        // Recurring every Tue 19:00 starting before window (2026-12-22)
        'BEGIN:VEVENT',
        'UID:lab-series',
        'DTSTAMP:20261220T000000Z',
        'DTSTART:20261222T190000Z',
        'DTEND:20261222T200000Z',
        'RRULE:FREQ=WEEKLY;BYDAY=TU',
        'EXDATE:20270112T190000Z', // Week 2 Tue excluded
        'END:VEVENT',
        // Week 3 Tue moved to Wed 19:00
        'BEGIN:VEVENT',
        'UID:lab-series',
        'RECURRENCE-ID:20270119T190000Z',
        'DTSTAMP:20261220T000000Z',
        'DTSTART:20270120T190000Z',
        'DTEND:20270120T200000Z',
        'END:VEVENT',
        // Week 4 Tue cancelled override
        'BEGIN:VEVENT',
        'UID:lab-series',
        'RECURRENCE-ID:20270126T190000Z',
        'STATUS:CANCELLED',
        'DTSTAMP:20261220T000000Z',
        'DTSTART:20270126T190000Z',
        'DTEND:20270126T200000Z',
        'END:VEVENT',
        // Whole cancelled event
        'BEGIN:VEVENT',
        'UID:cancelled-whole',
        'STATUS:CANCELLED',
        'DTSTAMP:20261220T000000Z',
        'DTSTART:20270104T190000Z',
        'DTEND:20270104T200000Z',
        'END:VEVENT',
        // Transparent (free) event
        'BEGIN:VEVENT',
        'UID:free-note',
        'TRANSP:TRANSPARENT',
        'DTSTAMP:20261220T000000Z',
        'DTSTART:20270108T190000Z',
        'DTEND:20270108T200000Z',
        'END:VEVENT',
      ].join('\r\n')
    );

    const { report, weeks } = parseIcsToReport(ics, 'recur.ics', START, 'UTC');
    expect(weeks[0]).toEqual(['Tue 19:00']); // W1: active
    expect(weeks[1]).toEqual([]); // W2: EXDATE
    expect(weeks[2]).toEqual(['Wed 19:00']); // W3: moved override
    expect(weeks[3]).toEqual([]); // W4: cancelled override
    expect(weeks[4]).toEqual(['Tue 19:00']); // W5: active
    expect(weeks[5]).toEqual(['Tue 19:00']); // W6: active
    expect(report.cancelledIgnored).toBe(2);
    expect(report.transparentIgnored).toBe(1);
  });

  it('handles all-day VALUE=DATE events and multi-day exclusive DTEND', () => {
    const ics = wrapCal(
      [
        'BEGIN:VEVENT',
        'UID:allday-1',
        'DTSTAMP:20261220T000000Z',
        'DTSTART;VALUE=DATE:20270109', // Sat Jan 9 all day (exclusive Sun Jan 10)
        'DTEND;VALUE=DATE:20270110',
        'END:VEVENT',
      ].join('\r\n')
    );

    const { weeks } = parseIcsToReport(ics, 'allday.ics', START, 'UTC');
    expect(weeks[0]).toEqual(['Sat 10:00', 'Sat 16:00']);
  });

  it('flags unknown TZID and missing duration for user acknowledgment', () => {
    const ics = wrapCal(
      [
        'BEGIN:VEVENT',
        'UID:bad-tz',
        'DTSTAMP:20261220T000000Z',
        'DTSTART;TZID=Not/A_Real_Zone:20270104T190000',
        'DTEND;TZID=Not/A_Real_Zone:20270104T200000',
        'END:VEVENT',
        'BEGIN:VEVENT',
        'UID:no-end',
        'DTSTAMP:20261220T000000Z',
        'DTSTART:20270105T190000Z',
        'END:VEVENT',
      ].join('\r\n')
    );

    const { report } = parseIcsToReport(ics, 'warn.ics', START, 'UTC');
    expect(report.requiresAcknowledgment).toBe(true);
    const codes = report.warnings.map((w) => w.code);
    expect(codes).toContain('UNKNOWN_TZID');
    expect(codes).toContain('MISSING_DURATION');
  });

  it('rejects unreadable or empty calendar files cleanly', () => {
    expect(() => parseIcsToReport('not a calendar', 'bad.ics', START, 'UTC')).toThrow(
      IcsImportError
    );
    expect(() =>
      parseIcsToReport('BEGIN:VCALENDAR\r\nVERSION:2.0\r\nEND:VCALENDAR', 'empty.ics', START, 'UTC')
    ).toThrow(IcsImportError);
  });

  it('expands finite COUNT-bounded RRULEs cleanly with zero false warnings', () => {
    const ics = wrapCal(
      [
        'BEGIN:VEVENT',
        'UID:finite-tue',
        'DTSTAMP:20261220T000000Z',
        'DTSTART:20270105T190000Z',
        'DTEND:20270105T210000Z',
        'RRULE:FREQ=WEEKLY;COUNT=6;BYDAY=TU',
        'END:VEVENT',
      ].join('\r\n')
    );

    const { report, weeks } = parseIcsToReport(ics, 'finite.ics', START, 'UTC');
    expect(report.requiresAcknowledgment).toBe(false);
    expect(report.warnings).toEqual([]);
    for (let w = 0; w < 6; w++) {
      expect(weeks[w]).toEqual(['Tue 19:00', 'Tue 20:00']);
    }
  });

  it('exports a valid RFC 5545 .ics with 30 one-hour sessions matching the chosen time zone', () => {
    const weekInfos = buildSixWeekDates(START, 'America/New_York');
    const output = generatePlanIcs({
      planName: 'Revised',
      slots: ['Mon 19:00', 'Wed 19:00', 'Fri 19:00', 'Sat 10:00', 'Sun 10:00'],
      startMondayISO: START,
      timeZone: 'America/New_York',
      weekInfos,
    });

    const parsed = new ICAL.Component(ICAL.parse(output));
    const events = parsed.getAllSubcomponents('vevent');
    expect(events).toHaveLength(30);

    // First session: Mon Jan 4, 2027 19:00 EST (UTC-5) = 2027-01-05T00:00:00Z
    const first = new ICAL.Event(events[0]);
    expect(first.startDate.toJSDate().toISOString()).toBe('2027-01-05T00:00:00.000Z');
    expect(first.endDate.toJSDate().toISOString()).toBe('2027-01-05T01:00:00.000Z');
    expect(output).toContain('PRODID:-//December 32//Schedule Rehearsal//EN');
  });
});
