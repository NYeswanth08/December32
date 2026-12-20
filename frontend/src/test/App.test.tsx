import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import App from '../App';
import {
  CONTRACT_PLAN_RESPONSE,
  CONTRACT_SCORE_RESPONSE,
  CONTRACT_WEEKEND_RESPONSE,
} from '../data/fixtures';

vi.setConfig({ testTimeout: 20000 });

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function mockLiveApi(options: { failPlanOnce?: boolean } = {}) {
  const calls: Array<{ url: string; body?: unknown }> = [];
  let planFailuresLeft = options.failPlanOnce ? 1 : 0;
  const spy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = typeof input === 'string' ? input : input.toString();
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ url, body });

    if (url === '/api/health') {
      return jsonResponse({ ok: true, mode: 'local' });
    }
    if (url === '/api/plan') {
      if (planFailuresLeft > 0) {
        planFailuresLeft -= 1;
        return jsonResponse({ error: 'Planner test failure.' }, 500);
      }
      return jsonResponse(CONTRACT_PLAN_RESPONSE);
    }
    if (url === '/api/score') {
      const payload = body as { weeks: string[][] };
      const isWeekend =
        payload.weeks.length === 2 &&
        payload.weeks[0].length === 2 &&
        payload.weeks[0].includes('Sat 10:00') &&
        payload.weeks[0].includes('Sun 10:00');
      return jsonResponse(isWeekend ? CONTRACT_WEEKEND_RESPONSE : CONTRACT_SCORE_RESPONSE);
    }
    return jsonResponse({ error: 'Not found' }, 404);
  });
  return { calls, spy };
}

describe('December 32 redesigned experience', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('shows the landing story, December 32 calendar, and both journeys', async () => {
    mockLiveApi();
    render(<App />);

    expect(
      screen.getByRole('heading', { name: /Will your goal fit your week\?/i })
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Try your New Year's resolution against your real schedule/i)
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Try the student demo/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Use my schedule/i })).toBeInTheDocument();
    expect(screen.getByLabelText('Day 32')).toHaveTextContent('32');

    await waitFor(() => {
      expect(screen.getByTestId('runtime-status')).toHaveTextContent(/Live local API connected/i);
    });
    expect(screen.getByRole('region', { name: /Architecture/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Pause decorative motion/i })).toBeInTheDocument();
  });

  it('runs the student demo from goal through weekend reversal using live API responses', async () => {
    const user = userEvent.setup();
    const { calls } = mockLiveApi();
    render(<App />);

    await user.click(screen.getByRole('button', { name: /Try the student demo/i }));

    // Screen 1 — goal
    expect(screen.getByTestId('student-goal')).toBeInTheDocument();
    expect(
      screen.getByText(/I want to study cybersecurity for one hour every weekday/i)
    ).toBeInTheDocument();
    expect(screen.getByText(/5 hours per week/i)).toBeInTheDocument();

    // Screen 2 — reality (calls /api/plan with only 4 weeks)
    await user.click(screen.getByTestId('test-week-btn'));
    await waitFor(() => {
      expect(screen.getByTestId('student-reality')).toBeInTheDocument();
    });

    const planCall = calls.find((c) => c.url === '/api/plan');
    expect(planCall).toBeDefined();
    expect(Object.keys(planCall!.body as Record<string, unknown>)).toEqual(['weeks']);
    expect((planCall!.body as { weeks: unknown[] }).weeks).toHaveLength(4);
    expect(JSON.stringify(planCall!.body)).not.toContain('cybersecurity');
    expect(JSON.stringify(planCall!.body)).not.toContain('Evening lab');

    await waitFor(
      () => {
        expect(screen.getByTestId('reality-count')).toHaveTextContent(/12\s*of 20/);
      },
      { timeout: 3000 }
    );
    expect(
      screen.getByText(/Tuesday and Thursday evenings are already busy/i)
    ).toBeInTheDocument();

    // Screen 3 — solution
    await user.click(screen.getByTestId('find-better-time-btn'));
    expect(screen.getByRole('heading', { name: /Same goal\. Better timing\./i })).toBeInTheDocument();
    expect(screen.getByTestId('plan-original-stat')).toHaveTextContent('12 / 20 fit');
    expect(screen.getByTestId('plan-revised-stat')).toHaveTextContent('20 / 20 fit');
    expect(screen.getAllByText(/Sat 10:00/).length).toBeGreaterThan(0);

    // Screen 4 — reveal (calls /api/score with exactly 2 weeks and frozen plans)
    await user.click(screen.getByTestId('reveal-holdout-btn'));
    await waitFor(() => {
      expect(screen.getByTestId('student-reveal')).toBeInTheDocument();
    });
    const scoreCall = calls.find((c) => c.url === '/api/score');
    expect(scoreCall).toBeDefined();
    expect(Object.keys(scoreCall!.body as Record<string, unknown>).sort()).toEqual([
      'original',
      'revised',
      'weeks',
    ]);
    expect((scoreCall!.body as { weeks: unknown[] }).weeks).toHaveLength(2);
    expect((scoreCall!.body as { original: unknown }).original).toEqual(
      CONTRACT_PLAN_RESPONSE.original
    );
    expect((scoreCall!.body as { revised: unknown }).revised).toEqual(
      CONTRACT_PLAN_RESPONSE.revised
    );

    await waitFor(
      () => {
        expect(screen.getByTestId('holdout-score-original')).toHaveTextContent(/5\s*\/\s*10/);
        expect(screen.getByTestId('holdout-score-revised')).toHaveTextContent(/9\s*\/\s*10/);
      },
      { timeout: 3000 }
    );
    expect(screen.getByTestId('reveal-headline')).toHaveTextContent('4 more sessions fit.');
    expect(screen.getByText(/Not everything fits yet/i)).toBeInTheDocument();

    // Inspect a missed session.
    await user.click(screen.getAllByRole('button', { name: /Inspect missed session: Week 6 Mon 19:00/i })[0]);
    expect(screen.getByTestId('missed-session-inspector')).toHaveTextContent(/Mon 19:00/);

    // Weekend what-if keeps the initial result on screen.
    await user.click(screen.getByTestId('weekend-counterexample-btn'));
    await waitFor(() => {
      expect(screen.getByTestId('weekend-score-original')).toHaveTextContent(/10\s*\/\s*10/);
      expect(screen.getByTestId('weekend-score-revised')).toHaveTextContent(/6\s*\/\s*10/);
    });
    expect(screen.getByTestId('holdout-score-revised')).toHaveTextContent(/9\s*\/\s*10/);

    // Replay demo resets to the goal screen.
    await user.click(screen.getByRole('button', { name: /Replay demo/i }));
    expect(screen.getByTestId('student-goal')).toBeInTheDocument();
  });

  it('recovers after a planning failure and shows a retry without fake results', async () => {
    const user = userEvent.setup();
    mockLiveApi({ failPlanOnce: true });
    render(<App />);

    await user.click(screen.getByRole('button', { name: /Try the student demo/i }));
    await user.click(screen.getByTestId('test-week-btn'));

    await waitFor(() => {
      expect(screen.getByTestId('student-plan-error')).toHaveTextContent(
        /We could not check your week yet/i
      );
    });
    expect(screen.queryByTestId('student-reality')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Try again/i }));
    await waitFor(() => {
      expect(screen.getByTestId('student-reality')).toBeInTheDocument();
    });
  });

  it('runs the personal journey with one week at a time, consent, frozen plans, and a weekend warning', async () => {
    const user = userEvent.setup();
    const { calls } = mockLiveApi();
    render(<App />);

    await user.click(screen.getByRole('button', { name: /Use my schedule/i }));

    // Stage 1 — goal
    expect(screen.getByTestId('personal-goal')).toBeInTheDocument();
    await user.click(screen.getByRole('radio', { name: 'Fitness' }));
    await user.click(screen.getByRole('button', { name: /Set my availability/i }));

    // Stage 2 — edit one week at a time, including a test week.
    expect(screen.getByTestId('personal-availability')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Week 1, Tuesday 19:00/ }));
    expect(screen.getByRole('button', { name: /Week 1, Tuesday 19:00/ })).toHaveAttribute(
      'aria-pressed',
      'true'
    );
    await user.click(screen.getByRole('button', { name: /Undo/i }));
    expect(screen.getByRole('button', { name: /Week 1, Tuesday 19:00/ })).toHaveAttribute(
      'aria-pressed',
      'false'
    );
    await user.click(screen.getByRole('button', { name: /Week 1, Tuesday 19:00/ }));

    // Mark a test week slot busy so we can prove it never reaches /api/plan.
    await user.click(screen.getByRole('tab', { name: /Week 5/i }));
    await user.click(screen.getByRole('button', { name: /Week 5, Saturday 10:00/ }));
    await user.click(screen.getByRole('tab', { name: /Week 1/i }));

    expect(screen.getByTestId('to-review-btn')).toBeDisabled();
    await user.click(screen.getByRole('button', { name: /Confirm remaining free time for all 6 weeks/i }));
    expect(screen.getByTestId('to-review-btn')).toBeEnabled();
    await user.click(screen.getByTestId('to-review-btn'));

    // Stage 3 — review, explicit consent starts empty.
    expect(screen.getByTestId('personal-review')).toBeInTheDocument();
    const consent = screen.getByRole('checkbox', { name: /I agree to send my anonymous busy-time/i });
    expect(consent).not.toBeChecked();
    expect(screen.getByTestId('plan-my-week-btn')).toBeDisabled();
    await user.click(consent);
    expect(screen.getByTestId('plan-my-week-btn')).toBeEnabled();

    await user.click(screen.getByTestId('plan-my-week-btn'));
    await waitFor(() => {
      expect(screen.getByTestId('personal-results')).toBeInTheDocument();
    });

    const planCall = calls.find((c) => c.url === '/api/plan');
    expect(planCall).toBeDefined();
    const planBody = planCall!.body as { weeks: string[][] };
    expect(Object.keys(planCall!.body as Record<string, unknown>)).toEqual(['weeks']);
    expect(planBody.weeks).toHaveLength(4);
    expect(planBody.weeks[0]).toContain('Tue 19:00');
    expect(JSON.stringify(planBody)).not.toContain('Sat 10:00');
    expect(JSON.stringify(planBody)).not.toContain('Fitness');

    // Weekend warning because the revised example plan uses weekend days and consent did not allow them.
    expect(screen.getByTestId('weekend-warning')).toBeInTheDocument();

    // Stage 4 — holdout uses the frozen plans and the user's unseen weeks.
    await user.click(screen.getByTestId('personal-reveal-holdout-btn'));
    await waitFor(() => {
      expect(screen.getByTestId('personal-holdout-result')).toBeInTheDocument();
    });
    const scoreCalls = calls.filter((c) => c.url === '/api/score');
    const holdoutCall = scoreCalls[0];
    const holdoutBody = holdoutCall.body as {
      weeks: string[][];
      original: string[];
      revised: string[];
    };
    expect(holdoutBody.weeks).toHaveLength(2);
    expect(holdoutBody.weeks[0]).toEqual(['Sat 10:00']);
    expect(holdoutBody.original).toEqual(CONTRACT_PLAN_RESPONSE.original);
    expect(holdoutBody.revised).toEqual(CONTRACT_PLAN_RESPONSE.revised);
    await waitFor(
      () => {
        expect(screen.getByTestId('personal-holdout-original')).toHaveTextContent(/5\s*\/\s*10/);
        expect(screen.getByTestId('personal-holdout-revised')).toHaveTextContent(/9\s*\/\s*10/);
      },
      { timeout: 3000 }
    );
  });

  it('works offline only through explicit preview mode, and blocks custom schedules there', async () => {
    const user = userEvent.setup();
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('offline'));

    render(<App />);
    await waitFor(() => {
      expect(screen.getByTestId('offline-banner')).toHaveTextContent(/local planner is offline/i);
    });

    // Student sample is allowed in explicit preview mode.
    await user.click(screen.getByTestId('open-preview-btn'));
    expect(screen.getByTestId('offline-banner')).toHaveTextContent(/Preview mode is on/i);
    await user.click(screen.getByRole('button', { name: /Try the student demo/i }));
    await user.click(screen.getByTestId('test-week-btn'));
    await waitFor(() => {
      expect(screen.getByTestId('student-reality')).toBeInTheDocument();
    });

    // Custom schedules are rejected clearly in preview mode.
    await user.click(screen.getByRole('button', { name: 'December 32 home' }));
    await user.click(screen.getByRole('button', { name: /Use my schedule/i }));
    await user.click(screen.getByRole('button', { name: /Set my availability/i }));
    await user.click(screen.getByRole('button', { name: /Confirm remaining free time for all 6 weeks/i }));
    await user.click(screen.getByTestId('to-review-btn'));
    await user.click(screen.getByRole('checkbox', { name: /I agree to send my anonymous busy-time/i }));
    await user.click(screen.getByTestId('plan-my-week-btn'));

    await waitFor(() => {
      expect(screen.getByTestId('personal-plan-error')).toHaveTextContent(
        /Preview mode works only with the sample student weeks/i
      );
    });
    expect(screen.queryByTestId('personal-results')).not.toBeInTheDocument();
  });

  it('pauses decorative motion from the header control', async () => {
    const user = userEvent.setup();
    mockLiveApi();
    render(<App />);

    const toggle = screen.getByRole('button', { name: /Pause decorative motion/i });
    await waitFor(() => {
      expect(screen.getByTestId('winter-scene')).toHaveAttribute('data-paused', 'false');
    });
    await user.click(toggle);
    expect(screen.getByRole('button', { name: /Play decorative motion/i })).toHaveAttribute(
      'aria-pressed',
      'true'
    );
    expect(screen.getByTestId('winter-scene')).toHaveAttribute('data-paused', 'true');
    expect(screen.getByTestId('desk-calendar')).toHaveAttribute('data-revealed', 'true');
  });

  it('lets the user edit the goal text with an honest note for unsupported phrasing', async () => {
    const user = userEvent.setup();
    mockLiveApi();
    render(<App />);
    await user.click(screen.getByRole('button', { name: /Use my schedule/i }));

    await user.type(screen.getByLabelText(/Describe it in your own words/i), 'Practise piano for 1 hour every day');
    expect(screen.getByText(/You wrote about a daily goal/i)).toBeInTheDocument();
    expect(screen.getByText(/will not silently turn a daily goal/i)).toBeInTheDocument();
  });

  it('keeps the "Something else" goal behind a short description check', async () => {
    const user = userEvent.setup();
    mockLiveApi();
    render(<App />);
    await user.click(screen.getByRole('button', { name: /Use my schedule/i }));

    await user.click(screen.getByRole('radio', { name: 'Something else' }));
    await user.click(screen.getByRole('button', { name: /Set my availability/i }));
    expect(screen.getByRole('alert')).toHaveTextContent(/Add a short description/i);

    await user.type(screen.getByLabelText(/Describe it in your own words/i), 'Learn to cook');
    await user.click(screen.getByRole('button', { name: /Set my availability/i }));
    expect(screen.getByTestId('personal-availability')).toBeInTheDocument();
  });

  it('keeps the Under the hood reference content available with honest limits', async () => {
    mockLiveApi();
    render(<App />);

    const hood = document.getElementById('under-the-hood');
    expect(hood).not.toBeNull();
    const panel = within(hood as HTMLElement);
    expect(panel.getByText(/672 schedules checked/i)).toBeInTheDocument();
    expect(panel.getByText(/Why exactly 672 schedules\?/i)).toBeInTheDocument();
    expect(panel.getByText(/AWS integration status/i)).toBeInTheDocument();
    expect(panel.getByText(/not verified/i)).toBeInTheDocument();
  });
});
