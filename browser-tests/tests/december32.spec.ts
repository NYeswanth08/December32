import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '../..');
const STUDENT_ICS = path.join(ROOT, 'test-data', 'student-example.ics');
const PLAN_REQ_PATH = path.join(ROOT, 'contract', 'plan-request.json');
const PLAN_RES_PATH = path.join(ROOT, 'contract', 'plan-response.json');
const SCORE_RES_PATH = path.join(ROOT, 'contract', 'score-response.json');
const WEEKEND_RES_PATH = path.join(ROOT, 'contract', 'weekend-response.json');

test.describe('December 32 end-to-end flows', () => {
  test('landing page renders headline, December 32 calendar, both journeys, and no overflow', async ({
    page,
  }) => {
    await page.goto('/');
    await expect(
      page.getByRole('heading', { name: /Will your goal fit your week\?/i })
    ).toBeVisible();
    await expect(page.getByRole('button', { name: /Try the student demo/i })).toBeVisible();
    await expect(page.getByRole('button', { name: /Use my schedule/i })).toBeVisible();
    await expect(page.getByLabel('Day 32')).toHaveText('32');
    await expect(page.getByTestId('runtime-status')).toContainText(/Live local API connected/i);

    const vpWidth = page.viewportSize()!.width;
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth
    );
    expect(overflow).toBeLessThanOrEqual(2);
    for (const loc of [
      page.getByRole('heading', { name: /Will your goal fit your week\?/i }),
      page.getByRole('button', { name: /Try the student demo/i }),
      page.getByRole('button', { name: /Use my schedule/i }),
    ]) {
      const box = await loc.boundingBox();
      expect(box).not.toBeNull();
      expect(box!.x + box!.width).toBeLessThanOrEqual(vpWidth + 1);
    }
  });

  test('student demo: goal, collisions, frozen plan, holdout reveal, weekend reversal, export, and replay', async ({
    page,
  }) => {
    const expectedPlan = JSON.parse(await readFile(PLAN_RES_PATH, 'utf-8'));
    const expectedScore = JSON.parse(await readFile(SCORE_RES_PATH, 'utf-8'));
    const expectedWeekend = JSON.parse(await readFile(WEEKEND_RES_PATH, 'utf-8'));

    const captured: Array<{ url: string; body: Record<string, unknown> | null }> = [];
    page.on('request', (req) => {
      const url = req.url();
      if (url.includes('/api/plan') || url.includes('/api/score')) {
        const raw = req.postData();
        captured.push({ url, body: raw ? JSON.parse(raw) : null });
      }
    });

    await page.goto('/');
    await expect(page.getByTestId('runtime-status')).toContainText(/Live local API connected/i);

    await page.getByRole('button', { name: /Try the student demo/i }).click();
    await expect(page.getByTestId('student-goal')).toBeVisible();

    // Weeks 1–4 planning request (must contain only 4 weeks and no private words)
    await page.getByTestId('test-week-btn').click();
    await expect(page.getByTestId('student-reality')).toBeVisible();
    await expect(page.getByTestId('reality-count')).toContainText('12');

    const planReq = captured.find((r) => r.url.includes('/api/plan'));
    expect(planReq).toBeDefined();
    expect(Object.keys(planReq!.body!)).toEqual(['weeks']);
    expect((planReq!.body!.weeks as unknown[]).length).toBe(4);
    expect(JSON.stringify(planReq!.body)).not.toContain('cybersecurity');
    expect(JSON.stringify(planReq!.body)).not.toContain('Evening lab');

    // Solution screen shows before/after fits and 300 min/week
    await page.getByTestId('find-better-time-btn').click();
    await expect(page.getByTestId('plan-original-stat')).toContainText('12 / 20 fit');
    await expect(page.getByTestId('plan-revised-stat')).toContainText('20 / 20 fit');

    // Reveal sealed weeks 5 & 6
    await page.getByTestId('reveal-holdout-btn').click();
    await expect(page.getByTestId('student-reveal')).toBeVisible();
    const scoreReq = captured.find((r) => r.url.includes('/api/score'));
    expect(scoreReq!.body!.original).toEqual(expectedPlan.original);
    expect(scoreReq!.body!.revised).toEqual(expectedPlan.revised);
    expect((scoreReq!.body!.weeks as unknown[]).length).toBe(2);

    await expect(page.getByTestId('holdout-score-original')).toContainText(
      `${expectedScore.original.sessions_that_fit}`
    );
    await expect(page.getByTestId('holdout-score-revised')).toContainText(
      `${expectedScore.revised.sessions_that_fit}`
    );

    // Inspect a missed session
    await page
      .getByRole('button', { name: /Inspect missed session: Week 6 Mon 19:00/i })
      .first()
      .click();
    await expect(page.getByTestId('missed-session-inspector')).toContainText('Mon 19:00');

    // Weekend what-if reversal keeps the initial holdout visible
    await page.getByTestId('weekend-counterexample-btn').click();
    await expect(page.getByTestId('weekend-score-original')).toContainText(
      `${expectedWeekend.original.sessions_that_fit}`
    );
    await expect(page.getByTestId('weekend-score-revised')).toContainText(
      `${expectedWeekend.revised.sessions_that_fit}`
    );
    await expect(page.getByTestId('holdout-score-revised')).toContainText('9');

    // Export .ics preview and downloaded file check
    await page.getByTestId('ics-details').locator('summary').click();
    await expect(page.getByTestId('ics-preview')).toContainText('BEGIN:VCALENDAR');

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

    // Replay demo resets to goal screen
    await page.getByRole('button', { name: /Replay demo/i }).click();
    await expect(page.getByTestId('student-goal')).toBeVisible();
  });

  test('personal journey: synthetic .ics import stays local and matches contract slots', async ({
    page,
  }) => {
    const expectedPlanReq = JSON.parse(await readFile(PLAN_REQ_PATH, 'utf-8')) as {
      weeks: string[][];
    };
    const planBodies: string[] = [];
    page.on('request', (req) => {
      if (req.url().includes('/api/plan')) {
        planBodies.push(req.postData() || '');
      }
    });

    await page.goto('/');
    await expect(page.getByTestId('runtime-status')).toContainText(/Live local API connected/i);

    await page.getByRole('button', { name: /Use my schedule/i }).click();
    await expect(page.getByTestId('personal-goal')).toBeVisible();
    await page.getByRole('button', { name: /Set my availability/i }).click();

    // Open date/timezone disclosure and choose UTC to match the synthetic fixture.
    await page.getByText(/Dates, time zone & weekend sessions/i).click();
    await page.locator('#timezone-select').selectOption('UTC');

    // Open import disclosure and load the synthetic calendar.
    await page.getByText(/Import a calendar file \(\.ics\)/i).click();
    await page.locator('#ics-file-input').setInputFiles(STUDENT_ICS);
    await expect(page.getByTestId('import-summary')).toBeVisible();
    await expect(page.getByTestId('import-summary')).not.toContainText('Delayed Train');

    await page.getByRole('button', { name: /Confirm all 6 weeks are free/i }).click();
    await page.getByTestId('to-review-btn').click();
    await expect(page.getByTestId('personal-review')).toBeVisible();

    await page.getByRole('checkbox', { name: /I agree to send my anonymous busy-time/i }).check();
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

    // Reveal holdout weeks from the imported calendar
    await page.getByTestId('personal-reveal-holdout-btn').click();
    await expect(page.getByTestId('personal-holdout-result')).toBeVisible();
    await expect(page.getByTestId('personal-holdout-original')).toContainText('5');
    await expect(page.getByTestId('personal-holdout-revised')).toContainText('9');

    await page.getByTestId('personal-start-over').click();
    await expect(page.getByTestId('personal-goal')).toBeVisible();
  });

  test('simulated API error shows retry notice and never produces fake results', async ({
    page,
  }) => {
    await page.goto('/');
    await expect(page.getByTestId('runtime-status')).toContainText(/Live local API connected/i);

    await page.route('**/api/plan', (route) =>
      route.fulfill({
        status: 500,
        contentType: 'application/json',
        body: JSON.stringify({ error: 'Injected test failure.' }),
      })
    );

    await page.getByRole('button', { name: /Try the student demo/i }).click();
    await page.getByTestId('test-week-btn').click();
    await expect(page.getByTestId('student-plan-error')).toContainText(
      /We could not check your week yet/i
    );
    await expect(page.getByTestId('student-plan-error')).toContainText(/Injected test failure/i);
    await expect(page.getByTestId('student-reality')).not.toBeVisible();
  });
});
