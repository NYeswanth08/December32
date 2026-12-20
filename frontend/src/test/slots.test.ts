import { describe, expect, it } from 'vitest';
import planReqJson from '../../../contract/plan-request.json';
import planResJson from '../../../contract/plan-response.json';
import scoreReqJson from '../../../contract/score-request.json';
import scoreResJson from '../../../contract/score-response.json';
import weekendReqJson from '../../../contract/weekend-request.json';
import weekendResJson from '../../../contract/weekend-response.json';
import {
  CONTRACT_PLAN_REQUEST,
  CONTRACT_PLAN_RESPONSE,
  CONTRACT_SCORE_REQUEST,
  CONTRACT_SCORE_RESPONSE,
  CONTRACT_WEEKEND_REQUEST,
  CONTRACT_WEEKEND_RESPONSE,
  STUDENT_DEMO_WEEKS,
} from '../data/fixtures';
import {
  ALL_SLOTS,
  buildMoveReason,
  buildReplaySteps,
  deriveScoreSummary,
  diffPlans,
  findFirstConflict,
  validatePlanResponse,
  validateScoreResponse,
} from '../lib/slots';
import { buildSixWeekDates, DEFAULT_START_MONDAY, getSupportedTimeZones } from '../lib/timezone';

describe('contract baseline & slot helpers', () => {
  it('keeps bundled fixture copies identical to contract/*.json', () => {
    expect(CONTRACT_PLAN_REQUEST).toEqual(planReqJson);
    expect(CONTRACT_PLAN_RESPONSE).toEqual(planResJson);
    expect(CONTRACT_SCORE_REQUEST).toEqual(scoreReqJson);
    expect(CONTRACT_SCORE_RESPONSE).toEqual(scoreResJson);
    expect(CONTRACT_WEEKEND_REQUEST).toEqual(weekendReqJson);
    expect(CONTRACT_WEEKEND_RESPONSE).toEqual(weekendResJson);
  });

  it('defines exactly 14 allowed slots per week', () => {
    expect(ALL_SLOTS).toHaveLength(14);
    expect(new Set(ALL_SLOTS).size).toBe(14);
  });

  it('validates contract plan and score responses and rejects inconsistent totals', () => {
    expect(validatePlanResponse(CONTRACT_PLAN_RESPONSE)).toBe(true);
    expect(validateScoreResponse(CONTRACT_SCORE_RESPONSE)).toBe(true);
    expect(validateScoreResponse(CONTRACT_WEEKEND_RESPONSE)).toBe(true);

    const tampered = {
      ...CONTRACT_SCORE_RESPONSE,
      revised: { ...CONTRACT_SCORE_RESPONSE.revised, sessions_that_fit: 10 },
    };
    expect(validateScoreResponse(tampered)).toBe(false);
  });

  it('recalculates fits, misses, and missing minutes from conflicts_by_week', () => {
    const orig = deriveScoreSummary(CONTRACT_SCORE_RESPONSE.original);
    expect(orig.sessionsThatFit).toBe(5);
    expect(orig.sessionsPlanned).toBe(10);
    expect(orig.sessionsMissed).toBe(5);
    expect(orig.missingMinutesByWeek).toEqual([120, 180]);
    expect(orig.minutesMissedTotal).toBe(300);

    const rev = deriveScoreSummary(CONTRACT_SCORE_RESPONSE.revised);
    expect(rev.sessionsThatFit).toBe(9);
    expect(rev.missingMinutesByWeek).toEqual([0, 60]);
  });

  it('identifies first conflict date and moved days for the demo replay', () => {
    const weekInfos = buildSixWeekDates(DEFAULT_START_MONDAY, 'UTC');
    const steps = buildReplaySteps(
      CONTRACT_PLAN_RESPONSE.original,
      STUDENT_DEMO_WEEKS.slice(0, 4),
      weekInfos
    );
    expect(steps).toHaveLength(20);
    const first = findFirstConflict(steps);
    expect(first).not.toBeNull();
    expect(first?.slot).toBe('Tue 19:00');
    expect(first?.dateISO).toBe('2027-01-05');
    expect(first?.weekNumber).toBe(1);

    const diff = diffPlans(CONTRACT_PLAN_RESPONSE.original, CONTRACT_PLAN_RESPONSE.revised);
    expect(diff.kept).toEqual(['Mon 19:00', 'Wed 19:00', 'Fri 19:00']);
    expect(diff.movedOut).toEqual(['Tue 19:00', 'Thu 19:00']);
    expect(diff.movedIn).toEqual(['Sat 10:00', 'Sun 10:00']);
    expect(diff.weekdayToWeekendCount).toBe(2);

    const reason = buildMoveReason(
      diff,
      CONTRACT_PLAN_REQUEST.weeks,
      deriveScoreSummary(CONTRACT_PLAN_RESPONSE.planning_weeks_1_to_4.original),
      deriveScoreSummary(CONTRACT_PLAN_RESPONSE.planning_weeks_1_to_4.revised)
    );
    expect(reason).toContain('Tue 19:00');
    expect(reason).toContain('Sat 10:00');
    expect(reason).toContain('300 minutes/week');
  });

  it('reports zero-fit honesty when every slot is blocked', () => {
    const allBlocked = [
      [...ALL_SLOTS],
      [...ALL_SLOTS],
      [...ALL_SLOTS],
      [...ALL_SLOTS],
    ];
    const diff = diffPlans(CONTRACT_PLAN_RESPONSE.original, CONTRACT_PLAN_RESPONSE.original);
    const zeroScore = deriveScoreSummary({
      sessions_that_fit: 0,
      sessions_planned: 20,
      sessions_by_week: [0, 0, 0, 0],
      conflicts_by_week: [
        [...CONTRACT_PLAN_RESPONSE.original],
        [...CONTRACT_PLAN_RESPONSE.original],
        [...CONTRACT_PLAN_RESPONSE.original],
        [...CONTRACT_PLAN_RESPONSE.original],
      ],
    });
    expect(buildMoveReason(diff, allBlocked, zeroScore, zeroScore)).toContain('Every allowed slot');
  });

  it('always exposes UTC in the supported timezone list', () => {
    expect(getSupportedTimeZones()).toContain('UTC');
  });
});
