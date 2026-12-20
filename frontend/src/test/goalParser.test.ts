import { describe, expect, it } from 'vitest';
import { extractLocalGoalDraft } from '../lib/goalParser';

describe('local rule-based goal draft parser', () => {
  it('parses the five-hour weekly resolution draft cleanly', () => {
    const draft = extractLocalGoalDraft(
      'Study cybersecurity for five hours every week at 7-8 PM on weekdays.'
    );
    expect(draft.sessionsPerWeek).toBe(5);
    expect(draft.minutesPerSession).toBe(60);
    expect(draft.preferredTimeLabel).toBe('19:00');
    expect(draft.dailyAmbiguityDetected).toBe(false);
    expect(draft.uncertainGoal).toBe(false);
  });

  it('flags daily phrasing so it cannot silently convert to a weekly target', () => {
    const draft = extractLocalGoalDraft('Practice coding for 1 hour every day.');
    expect(draft.dailyAmbiguityDetected).toBe(true);
    expect(draft.uncertainGoal).toBe(true);
  });

  it('flags unsupported frequencies, durations, and times outside v1', () => {
    const draft = extractLocalGoalDraft('Run 3 hours per week for 90 minutes at 6 AM.');
    expect(draft.uncertainGoal).toBe(true);
    expect(draft.unsupportedConstraints.length).toBeGreaterThanOrEqual(2);
  });
});
