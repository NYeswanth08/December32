import { expect, test, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '../..');
const STUDENT_ICS = path.join(ROOT, 'test-data', 'student-example.ics');
const PLAN_REQUEST_PATH = path.join(ROOT, 'contract', 'plan-request.json');
const PLAN_RESPONSE_PATH = path.join(ROOT, 'contract', 'plan-response.json');
const SCORE_RESPONSE_PATH = path.join(ROOT, 'contract', 'score-response.json');
const WEEKEND_RESPONSE_PATH = path.join(ROOT, 'contract', 'weekend-response.json');

async function horizontalOverflow(page: Page): Promise<number> {
  return page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
}

async function expectNoOverflow(page: Page) {
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(2);
}

test.describe('December 32 end-to-end flows', () => {
  test('landing page shows the winter scene, December 32 calendar tear, and both journeys', async ({
    page,
  }) => {
    await page.goto('/');

    await expect(
      page.getByRole('heading', { name: 'Will your goal fit your week?' })
    ).toBeVisible();
    await expect(
      page.getByText(/Try your New Year's resolution against your real schedule/i)
    ).toBeVisible();
    await expect(page.getByRole('button', { name: 'Try the student demo' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Use my schedule' })).toBeVisible();
    await expect(page.getByLabel('Day 32')).toHaveText('32');
    await expect(page.getByTestId('runtime-status')).toContainText(/Live local API connected/i);

    // The page tear completes to reveal December 32, and can be replayed.
    const calendar = page.getByTestId('desk-calendar');
    await expect(calendar).toHaveAttribute('data-revealed', 'true');
    await calendar.click();
    await expect(calendar).toHaveAttribute('data-revealed', 'false');
    await expect(calendar).toHaveAttribute('data-revealed', 'true', { timeout: 4000 });

    // Movement control pauses decorative motion.
    const motion = page.getByRole('button', { name: /Pause decorative motion/i });
    await motion.click();
    await expect(page.getByTestId('winter-scene')).toHaveAttribute('data-paused', 'true');
    await expect(page.getByRole('button', { name: /Play decorative motion/i })).toHaveAttribute(
      'aria-pressed',
      'true'
    );
    await page.getByRole('button', { name: /Play decorative motion/i }).click();
    await expect(page.getByTestId('winter-scene')).toHaveAttribute('data-paused', 'false');

    // Layout checks at the current viewport.
    await expectNoOverflow(page);
    const vpWidth = page.viewportSize()!.width;
    for (const loc of [
      page.getByRole('heading', { name: 'Will your goal fit your week?' }),
      page.getByRole('button', { name: 'Try the student demo' }),
      page.getByRole('button', { name: 'Use my schedule' }),
    ]) {
      const box = await loc.boundingBox();
      expect(box).not.toBeNull();
      expect(box!.x).toBeGreaterThanOrEqual(-1);
      expect(box!.x + box!.width).toBeLessThanOrEqual(vpWidth + 1);
    }
  });

  test('student story: four planning weeks, frozen plans, two unseen weeks, weekend reversal, export, replay', async ({
    page,
  }) => {
    const expectedPlan = JSON.parse(await readFile(PLAN_RESPONSE_PATH, 'utf-8'));
    const expectedScore = JSON.parse(await readFile(SCORE_RESPONSE_PATH, 'utf-8'));
    const expectedWeekend = JSON.parse(await readFile(WEEKEND_RESPONSE_PATH, 'utf-8'));

    const capturedRequests: Array<{ url: string; body: Record<string, unknown> | null }> = [];
    page.on('request', (req) => {
      const url = req.url();
      if (url.includes('/api/plan') || url.includes('/api/score')) {
        const raw = req.postData();
        capturedRequests.push({ url, body: raw ? JSON.parse(raw) : null });
      }
    });

    await page.goto('/');
    await expect(page.getByTestId('runtime-status')).toContainText(/Live local API connected/i);

    await page.getByRole('button', { name: 'Try the student demo' }).click();
    await expect(page.getByTestId('student-goal')).toBeVisible();
    await expect(
      page.getByText('I want to study cybersecurity for one hour every weekday.')
    ).toBeVisible();
    await expect(page.getByText('5 hours per week')).toBeVisible();

    // Screen 2: reality, 12 of 20 fit, conflicts animate through all four weeks.
    await page.getByTestId('test-week-btn').click();
    await expect(page.getByTestId('student-reality')).toBeVisible();
    await expect(page.getByTestId('reality-count')).toContainText(/12\s*of 20/);
    await expect(page.locator('[data-testid="four-week-preview"] .miniWeek.is-visible')).toHaveCount(4);
    await expect(
      page.getByText(/Tuesday and Thursday evenings are already busy/i)
    ).toBeVisible();

    const planReq = capturedRequests.find((r) => r.url.includes('/api/plan'));
    expect(planReq).toBeDefined();
    expect(Object.keys(planReq!.body!)).toEqual(['weeks']);
    expect((planReq!.body!.weeks as unknown[]).length).toBe(4);
    expect(JSON.stringify(planReq!.body)).not.toContain('cybersecurity');
    expect(JSON.stringify(planReq!.body)).not.toContain('Evening lab');

    // Screen 3: revised plan keeps the same five hours and moves evenings to the weekend.
    await page.getByTestId('find-better-time-btn').click();
    await expect(page.getByRole('heading', { name: 'Same goal. Better timing.' })).toBeVisible();
    await expect(page.getByTestId('plan-original-stat')).toHaveText('12 / 20 fit');
    await expect(page.getByTestId('plan-revised-stat')).toHaveText('20 / 20 fit');
    await expect(page.getByText('Sat 10:00').first()).toBeVisible();
    await expect(page.getByText('Sun 10:00').first()).toBeVisible();

    // Screen 4: reveal scores both frozen plans on the same two weeks.
    await page.getByTestId('reveal-holdout-btn').click();
    await expect(page.getByTestId('student-reveal')).toBeVisible();
    await expect(page.getByTestId('holdout-score-original')).toContainText(
      new RegExp(
        `${expectedScore.original.sessions_that_fit}\\s*/\\s*${expectedScore.original.sessions_planned}`
      )
    );
    await expect(page.getByTestId('holdout-score-revised')).toContainText(
      new RegExp(
        `${expectedScore.revised.sessions_that_fit}\\s*/\\s*${expectedScore.revised.sessions_planned}`
      )
    );
    await expect(page.getByTestId('reveal-headline')).toHaveText('4 more sessions fit.');
    await expect(page.getByText(/Not everything fits yet/i)).toBeVisible();

    const firstScoreReq = capturedRequests.find((r) => r.url.includes('/api/score'));
    expect(firstScoreReq).toBeDefined();
    expect(Object.keys(firstScoreReq!.body!).sort()).toEqual(['original', 'revised', 'weeks']);
    expect((firstScoreReq!.body!.weeks as unknown[]).length).toBe(2);
    expect(firstScoreReq!.body!.original).toEqual(expectedPlan.original);
    expect(firstScoreReq!.body!.revised).toEqual(expectedPlan.revised);

    // Inspect a missed session.
    await page
      .getByRole('button', { name: /Inspect missed session: Week 6 Mon 19:00/i })
      .first()
      .click();
    await expect(page.getByTestId('missed-session-inspector')).toContainText('Mon 19:00');

    // Weekend what-if reverses the result while the initial comparison stays on screen.
    await page.getByTestId('weekend-counterexample-btn').click();
    await expect(page.getByTestId('weekend-score-original')).toContainText(
      new RegExp(
        `${expectedWeekend.original.sessions_that_fit}\\s*/\\s*${expectedWeekend.original.sessions_planned}`
      )
    );
    await expect(page.getByTestId('weekend-score-revised')).toContainText(
      new RegExp(
        `${expectedWeekend.revised.sessions_that_fit}\\s*/\\s*${expectedWeekend.revised.sessions_planned}`
      )
    );
    await expect(page.getByTestId('holdout-score-revised')).toContainText(/9\s*\/\s*10/);
    const weekendReq = capturedRequests.filter((r) => r.url.includes('/api/score')).pop();
    expect(weekendReq!.body!.original).toEqual(expectedPlan.original);
    expect(weekendReq!.body!.revised).toEqual(expectedPlan.revised);

    // Export .ics and inspect the real downloaded file.
    const downloadPromise = page.waitForEvent('download');
    await page.getByTestId('download-ics-btn').click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toBe('december32-revised-plan.ics');
    const dlPath = await download.path();
    expect(dlPath).toBeTruthy();
    const dlContent = await readFile(dlPath!, 'utf-8');
    expect((dlContent.match(/BEGIN:VEVENT/g) || []).length).toBe(30);
    expect(dlContent).toContain('PRODID:-//December 32//Schedule Rehearsal//EN');
    expect(dlContent).not.toContain('cybersecurity');

    await page.getByTestId('ics-details').locator('summary').click();
    await expect(page.getByTestId('ics-preview')).toContainText('BEGIN:VCALENDAR');
    await expectNoOverflow(page);

    // Replay resets the demo to the goal screen.
    await page.getByRole('button', { name: 'Replay demo' }).click();
    await expect(page.getByTestId('student-goal')).toBeVisible();
    await expect(page.getByTestId('student-reveal')).not.toBeVisible();
  });

  test('personal journey: edit one week at a time, freeze plans, keep four-week planning and two-week scoring boundaries', async ({
    page,
  }) => {
    const capturedRequests: Array<{ url: string; body: Record<string, unknown> | null }> = [];
    page.on('request', (req) => {
      const url = req.url();
      if (url.includes('/api/plan') || url.includes('/api/score')) {
        const raw = req.postData();
        capturedRequests.push({ url, body: raw ? JSON.parse(raw) : null });
      }
    });

    await page.goto('/');
    await page.getByRole('button', { name: 'Use my schedule' }).click();
    await expect(page.getByTestId('personal-goal')).toBeVisible();
    await page.getByRole('radio', { name: 'Fitness' }).check();
    await page.getByRole('button', { name: /Set my availability/i }).click();

    // Stage 2: tap, undo, redo, copy across weeks, edit individual weeks.
    await expect(page.getByTestId('personal-availability')).toBeVisible();
    const week1Tue = page.getByRole('button', { name: /Week 1, Tuesday 19:00/ });
    await week1Tue.click();
    await expect(week1Tue).toHaveAttribute('aria-pressed', 'true');
    await page.getByRole('button', { name: /^Undo$/ }).click();
    await expect(week1Tue).toHaveAttribute('aria-pressed', 'false');
    await week1Tue.click();

    await page.getByRole('button', { name: /Copy to all weeks/i }).click();
    await page.getByRole('tab', { name: /Week 5/i }).click();
    await expect(page.getByRole('button', { name: /Week 5, Tuesday 19:00/ })).toHaveAttribute(
      'aria-pressed',
      'true'
    );
    await page.getByRole('button', { name: /^Undo$/ }).click();
    await expect(page.getByRole('button', { name: /Week 5, Tuesday 19:00/ })).toHaveAttribute(
      'aria-pressed',
      'false'
    );

    // Mark a test week slot busy; it must never appear in /api/plan.
    await page.getByRole('button', { name: /Week 5, Saturday 10:00/ }).click();
    await page.getByRole('tab', { name: /Week 1/i }).click();

    await expect(page.getByTestId('to-review-btn')).toBeDisabled();
    await page.getByRole('button', { name: /Confirm remaining free time for all 6 weeks/i }).click();
    await expect(page.getByTestId('to-review-btn')).toBeEnabled();
    await page.getByTestId('to-review-btn').click();

    // Stage 3: consent starts empty and is required.
    await expect(page.getByTestId('personal-review')).toBeVisible();
    const consent = page.locator('#privacy-consent');
    await expect(consent).not.toBeChecked();
    await expect(page.getByTestId('plan-my-week-btn')).toBeDisabled();
    await consent.check();
    await expect(page.getByTestId('plan-my-week-btn')).toBeEnabled();
    const planResponsePromise = page.waitForResponse(
      (res) => res.url().includes('/api/plan') && res.request().method() === 'POST'
    );
    await page.getByTestId('plan-my-week-btn').click();
    const frozenPlanBody = (await (await planResponsePromise).json()) as {
      original: string[];
      revised: string[];
    };
    await expect(page.getByTestId('personal-results')).toBeVisible();

    const planReq = capturedRequests.find((r) => r.url.includes('/api/plan'));
    expect(planReq).toBeDefined();
    const planBody = planReq!.body as { weeks: string[][] };
    expect(Object.keys(planReq!.body!)).toEqual(['weeks']);
    expect(planBody.weeks).toHaveLength(4);
    expect(planBody.weeks[0]).toContain('Tue 19:00');
    expect(JSON.stringify(planBody)).not.toContain('Sat 10:00');
    expect(JSON.stringify(planBody)).not.toContain('Fitness');

    // Weekend permission was not given, so the weekend suggestion is flagged honestly.
    await expect(page.getByTestId('weekend-warning')).toBeVisible();

    // Stage 4: score the two frozen plans on the user's two unseen weeks.
    await page.getByTestId('personal-reveal-holdout-btn').click();
    await expect(page.getByTestId('personal-holdout-result')).toBeVisible();
    const scoreReq = capturedRequests.find((r) => r.url.includes('/api/score'));
    expect(scoreReq).toBeDefined();
    const scoreBody = scoreReq!.body as {
      weeks: string[][];
      original: string[];
      revised: string[];
    };
    expect(scoreBody.weeks).toHaveLength(2);
    expect(scoreBody.weeks[0]).toEqual(['Sat 10:00']);
    // Both frozen plans sent to scoring are exactly the plans returned by /api/plan.
    expect(scoreBody.original).toEqual(frozenPlanBody.original);
    expect(scoreBody.revised).toEqual(frozenPlanBody.revised);
    await expect(page.getByTestId('personal-holdout-original')).toBeVisible();
    await expect(page.getByTestId('personal-holdout-revised')).toBeVisible();
    await expectNoOverflow(page);

    // Start over clears the journey back to stage 1.
    await page.getByTestId('personal-start-over').click();
    await expect(page.getByTestId('personal-goal')).toBeVisible();
    await expect(page.getByTestId('personal-results')).not.toBeVisible();
  });

  test('imports a local .ics calendar, keeps titles out of /api/plan, and matches the contract weeks', async ({
    page,
  }) => {
    const expectedPlanReq = JSON.parse(await readFile(PLAN_REQUEST_PATH, 'utf-8')) as {
      weeks: string[][];
    };
    const planBodies: string[] = [];
    page.on('request', (req) => {
      if (req.url().includes('/api/plan')) planBodies.push(req.postData() || '');
    });

    await page.goto('/');
    await page.getByRole('button', { name: 'Use my schedule' }).click();
    await page.getByRole('button', { name: /Set my availability/i }).click();

    // Compact details: choose UTC, then import the synthetic student calendar.
    await page
      .getByText('Dates, time zone & weekend sessions')
      .click();
    await page.locator('#timezone-select').selectOption('UTC');
    await page.getByText('Import a calendar file (.ics)').click();
    await page.locator('#ics-file-input').setInputFiles(STUDENT_ICS);
    await expect(page.getByTestId('import-summary')).toContainText(/Local import summary/i);
    await expect(page.getByTestId('import-summary')).toContainText(/student-example\.ics/i);

    const ack = page.locator('#ics-ack');
    if (await ack.isVisible().catch(() => false)) {
      await ack.check();
    }

    await page.getByRole('button', { name: /Confirm remaining free time for all 6 weeks/i }).click();
    await page.getByTestId('to-review-btn').click();
    await page.locator('#privacy-consent').check();
    await page.getByTestId('plan-my-week-btn').click();
    await expect(page.getByTestId('personal-results')).toBeVisible();

    expect(planBodies.length).toBeGreaterThanOrEqual(1);
    const uploadedPayload = JSON.parse(planBodies[0]) as { weeks: string[][] };
    expect(uploadedPayload.weeks.map((w) => [...w].sort())).toEqual(
      expectedPlanReq.weeks.map((w) => [...w].sort())
    );
    expect(planBodies[0]).not.toContain('Synthetic');
    expect(planBodies[0]).not.toContain('SUMMARY');
    expect(planBodies[0]).not.toContain('Delayed Train');
  });

  test('recovers from a failed planning request without showing fake results', async ({ page }) => {
    let failOnce = true;
    await page.route('**/api/plan', async (route) => {
      if (failOnce) {
        failOnce = false;
        await route.fulfill({
          status: 500,
          contentType: 'application/json',
          body: JSON.stringify({ error: 'Injected test failure.' }),
        });
        return;
      }
      await route.continue();
    });

    await page.goto('/');
    await page.getByRole('button', { name: 'Try the student demo' }).click();
    await page.getByTestId('test-week-btn').click();

    await expect(page.getByTestId('student-plan-error')).toBeVisible();
    await expect(page.getByTestId('student-plan-error')).toContainText(/Injected test failure/i);
    await expect(page.getByTestId('student-reality')).not.toBeVisible();

    await page.getByRole('button', { name: 'Try again' }).click();
    await expect(page.getByTestId('student-reality')).toBeVisible();
    await expect(page.getByTestId('reality-count')).toContainText(/12\s*of 20/);
  });

  test('offline mode shows a banner and explicit preview works only for the sample student story', async ({
    page,
  }) => {
    await page.route('**/api/health', (route) =>
      route.fulfill({
        status: 503,
        contentType: 'application/json',
        body: JSON.stringify({ error: 'Offline for test.' }),
      })
    );

    await page.goto('/');
    await expect(page.getByTestId('offline-banner')).toBeVisible();
    await expect(page.getByTestId('offline-banner')).toContainText(/local planner is offline/i);
    await page.getByTestId('open-preview-btn').click();
    await expect(page.getByTestId('offline-banner')).toContainText(/Preview mode is on/i);

    await page.getByRole('button', { name: 'Try the student demo' }).click();
    await page.getByTestId('test-week-btn').click();
    await expect(page.getByTestId('student-reality')).toBeVisible();
    await expect(page.getByTestId('reality-count')).toContainText(/12\s*of 20/);

    // Custom schedules stay disabled in preview mode and explain why.
    await page.getByRole('button', { name: 'December 32 home' }).click();
    await page.getByRole('button', { name: 'Use my schedule' }).click();
    await page.getByRole('button', { name: /Set my availability/i }).click();
    await page.getByRole('button', { name: /Confirm remaining free time for all 6 weeks/i }).click();
    await page.getByTestId('to-review-btn').click();
    await page.locator('#privacy-consent').check();
    await page.getByTestId('plan-my-week-btn').click();
    await expect(page.getByTestId('personal-plan-error')).toContainText(/Preview mode works only/i);
    await expect(page.getByTestId('personal-results')).not.toBeVisible();
  });

  test('reduced motion: calendar shows December 32 immediately, motion is disabled, keyboard skip works', async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/');

    await expect(page.getByTestId('desk-calendar')).toHaveAttribute('data-revealed', 'true');
    await expect(page.getByTestId('winter-scene')).toHaveAttribute('data-paused', 'true');
    const motion = page.getByRole('button', { name: /Motion reduced/i });
    await expect(motion).toBeDisabled();

    // Skip link is the first keyboard stop and points to main content.
    await page.keyboard.press('Tab');
    await expect(page.locator('.skipLink')).toBeFocused();

    await page.getByRole('button', { name: 'Try the student demo' }).click();
    await page.getByTestId('test-week-btn').click();
    await expect(page.getByTestId('student-reality')).toBeVisible();
    await expect(page.getByTestId('reality-count')).toContainText(/12\s*of 20/);
    await expect(page.locator('[data-testid="four-week-preview"] .miniWeek.is-visible')).toHaveCount(4);
  });
});
