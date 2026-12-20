import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  CONTRACT_PLAN_REQUEST,
  CONTRACT_PLAN_RESPONSE,
  CONTRACT_SCORE_REQUEST,
  CONTRACT_SCORE_RESPONSE,
} from '../data/fixtures';
import {
  ApiError,
  buildPlanRequestPayload,
  buildScoreRequestPayload,
  checkHealth,
  requestPlan,
  requestScore,
} from '../lib/api';

describe('API client & payload isolation', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('builds strict v1 payloads with no extra fields', () => {
    const planPayload = buildPlanRequestPayload(CONTRACT_PLAN_REQUEST.weeks);
    expect(Object.keys(planPayload)).toEqual(['weeks']);
    expect(planPayload.weeks).toHaveLength(4);

    const scorePayload = buildScoreRequestPayload(
      CONTRACT_SCORE_REQUEST.weeks,
      CONTRACT_SCORE_REQUEST.original,
      CONTRACT_SCORE_REQUEST.revised
    );
    expect(Object.keys(scorePayload).sort()).toEqual(['original', 'revised', 'weeks']);
    expect(scorePayload.weeks).toHaveLength(2);
  });

  it('rejects wrong week counts and duplicate slots before network calls', () => {
    expect(() => buildPlanRequestPayload([[], [], [], [], [], []])).toThrow(ApiError);
    expect(() =>
      buildPlanRequestPayload([['Tue 19:00', 'Tue 19:00'], [], [], []] as never)
    ).toThrow(ApiError);
    expect(() =>
      buildScoreRequestPayload(
        [[], []],
        ['Mon 19:00', 'Mon 20:00', 'Wed 19:00', 'Thu 19:00', 'Fri 19:00'],
        CONTRACT_SCORE_REQUEST.revised
      )
    ).toThrow(ApiError);
  });

  it('calls relative /api endpoints and never fabricates data on server errors', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ ok: true, mode: 'local' }), { status: 200 })
    );
    const health = await checkHealth();
    expect(health).toEqual({ ok: true, mode: 'local' });
    expect(fetchMock).toHaveBeenCalledWith('/api/health', expect.any(Object));

    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ error: 'Use exactly four weeks.' }), { status: 400 })
    );
    await expect(requestPlan(CONTRACT_PLAN_REQUEST)).rejects.toMatchObject({
      kind: 'validation',
      status: 400,
      message: 'Use exactly four weeks.',
    });

    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    await expect(requestScore(CONTRACT_SCORE_REQUEST)).rejects.toMatchObject({
      kind: 'network',
    });
  });

  it('accepts valid responses and rejects malformed payloads', async () => {
    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response(JSON.stringify(CONTRACT_PLAN_RESPONSE), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify(CONTRACT_SCORE_RESPONSE), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ schedules_checked: 672 }), { status: 200 }));

    const plan = await requestPlan(CONTRACT_PLAN_REQUEST);
    expect(plan.schedules_checked).toBe(672);

    const score = await requestScore(CONTRACT_SCORE_REQUEST);
    expect(score.revised.sessions_that_fit).toBe(9);

    await expect(requestPlan(CONTRACT_PLAN_REQUEST)).rejects.toMatchObject({
      kind: 'invalid_response',
    });
  });
});
