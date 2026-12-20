import { describe, expect, it } from 'vitest';
import {
  CONTRACT_PLAN_RESPONSE,
  CONTRACT_SCORE_RESPONSE,
  CONTRACT_WEEKEND_RESPONSE,
  STUDENT_DEMO_WEEKS,
} from '../data/fixtures';
import {
  buildAvailabilityReview,
  conflictSentence,
  deltaHeadline,
  describeBusyDays,
  explainWeekendChange,
  goalSummaryLine,
  listMissedSessions,
} from '../lib/insights';
import { deriveScoreSummary } from '../lib/slots';
import { DEFAULT_START_MONDAY, buildSixWeekDates } from '../lib/timezone';

const WEEK_INFOS = buildSixWeekDates(DEFAULT_START_MONDAY, 'UTC');

describe('plain-language insight helpers', () => {
  it('describes busy days and conflicts in human words', () => {
    expect(describeBusyDays(['Tue 19:00', 'Thu 19:00'])).toBe('Tuesday and Thursday evenings');
    expect(conflictSentence(['Tue 19:00', 'Thu 19:00'])).toBe(
      'Tuesday and Thursday evenings are already busy.'
    );
    expect(conflictSentence([])).toMatch(/No sessions collided/);
  });

  it('builds the availability review from real planning weeks', () => {
    const review = buildAvailabilityReview(STUDENT_DEMO_WEEKS, 'Studying', true);
    expect(review.goalLine).toBe('Five hours of studying each week.');
    expect(review.busyLine).toContain('Tuesday and Thursday evenings are busy');
    expect(review.weekendLine).toMatch(/Weekend mornings.*available/i);
    expect(review.validationLine).toContain('300 minutes');

    const blocked = buildAvailabilityReview(STUDENT_DEMO_WEEKS, 'Studying', false);
    expect(blocked.weekendLine).toMatch(/not allowed/i);

    const custom = buildAvailabilityReview(STUDENT_DEMO_WEEKS, 'Something else', true, 'Learn guitar');
    expect(custom.goalLine).toBe('Five hours for “Learn guitar” each week.');
  });

  it('formats goal summary lines for presets and custom goals', () => {
    expect(goalSummaryLine('Fitness')).toBe('Five hours of fitness each week.');
    expect(goalSummaryLine('Something else', 'Paint')).toBe('Five hours for “Paint” each week.');
  });

  it('computes the reveal headline from the real scores', () => {
    const orig = deriveScoreSummary(CONTRACT_SCORE_RESPONSE.original).sessionsThatFit;
    const rev = deriveScoreSummary(CONTRACT_SCORE_RESPONSE.revised).sessionsThatFit;
    expect(deltaHeadline(orig, rev)).toBe('4 more sessions fit.');
    expect(deltaHeadline(5, 5)).toBe('Both plans fit the same number of sessions.');
    expect(deltaHeadline(10, 6)).toBe('4 fewer sessions fit with the revised plan.');
  });

  it('lists missed sessions with real weekday dates', () => {
    const missed = listMissedSessions(CONTRACT_SCORE_RESPONSE.revised, WEEK_INFOS, 4);
    expect(missed).toHaveLength(1);
    expect(missed[0].slot).toBe('Mon 19:00');
    expect(missed[0].weekNumber).toBe(6);
    expect(missed[0].dateISO).toBe('2027-02-08');
  });

  it('explains the weekend reversal honestly from the weekend response', () => {
    const orig = deriveScoreSummary(CONTRACT_WEEKEND_RESPONSE.original);
    const rev = deriveScoreSummary(CONTRACT_WEEKEND_RESPONSE.revised);
    const text = explainWeekendChange(orig.sessionsThatFit, rev.sessionsThatFit, rev.sessionsMissed);
    expect(text).toContain('Saturday and Sunday mornings');
    expect(text).toContain('4 sessions');
  });

  it('keeps the planning fixture baseline consistent', () => {
    const planning = CONTRACT_PLAN_RESPONSE.planning_weeks_1_to_4;
    expect(planning.original.sessions_that_fit).toBe(12);
    expect(planning.revised.sessions_that_fit).toBe(20);
  });
});
