/**
 * Honest, deterministic, client-side rule-based draft extractor.
 * This is NOT AI / Bedrock — it extracts obvious numeric patterns into a draft
 * for explicit user confirmation and flags ambiguities (especially daily vs weekly).
 */

export interface GoalDraftSuggestion {
  sessionsPerWeek: number | null;
  minutesPerSession: number | null;
  weeklyHoursMentioned: number | null;
  preferredTimeLabel: '19:00' | '20:00' | null;
  weekdaysMentioned: boolean;
  dailyAmbiguityDetected: boolean;
  unsupportedConstraints: string[];
  uncertainGoal: boolean;
  explanation: string;
}

const WORD_NUMBERS: Record<string, number> = {
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
};

function parseNumberToken(token: string): number | null {
  const clean = token.trim().toLowerCase();
  if (clean in WORD_NUMBERS) return WORD_NUMBERS[clean];
  const parsed = Number(clean);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

export function extractLocalGoalDraft(rawText: string): GoalDraftSuggestion {
  const text = rawText.trim();
  const lower = text.toLowerCase();

  if (!text) {
    return {
      sessionsPerWeek: null,
      minutesPerSession: null,
      weeklyHoursMentioned: null,
      preferredTimeLabel: null,
      weekdaysMentioned: false,
      dailyAmbiguityDetected: false,
      unsupportedConstraints: [],
      uncertainGoal: true,
      explanation: 'Enter a short resolution statement or configure the structured fields directly.',
    };
  }

  const unsupportedConstraints: string[] = [];

  // Detect daily wording that must NEVER silently turn into a weekly target.
  const dailyPatterns = [
    /\b(every\s*day|daily|each\s*day|per\s*day|a\s*day|\/day)\b/i,
    /\b(\d+|one|two|three)\s*(hours?|hrs?|minutes?|mins?)\s*(a|per|every|each)\s*day\b/i,
  ];
  const dailyAmbiguityDetected = dailyPatterns.some((re) => re.test(lower));

  // Detect explicit weekly hours (e.g., "five hours every week", "5 hrs/week").
  let weeklyHoursMentioned: number | null = null;
  const weeklyHourMatch =
    /\b(one|two|three|four|five|six|seven|eight|nine|ten|\d+(?:\.\d+)?)\s*(?:hours?|hrs?)\s*(?:a|per|every|each)?\s*week\b/i.exec(
      lower
    );
  if (weeklyHourMatch) {
    weeklyHoursMentioned = parseNumberToken(weeklyHourMatch[1]);
  }

  // Detect explicit sessions per week (e.g., "3 times a week", "5 sessions/week").
  let sessionsPerWeek: number | null = null;
  const sessionsMatch =
    /\b(one|two|three|four|five|six|seven|eight|nine|ten|\d+)\s*(?:times|sessions|days)\s*(?:a|per|every|each)\s*week\b/i.exec(
      lower
    );
  if (sessionsMatch) {
    sessionsPerWeek = parseNumberToken(sessionsMatch[1]);
  }

  // Detect explicit duration in minutes.
  let minutesPerSession: number | null = null;
  const minMatch = /\b(\d+)\s*(?:minutes?|mins?)\b/i.exec(lower);
  if (minMatch) {
    minutesPerSession = parseNumberToken(minMatch[1]);
  }

  const weekdaysMentioned = /\b(every\s*weekday|weekdays?|mon(?:day)?\s*(?:-|to|through)\s*fri(?:day)?)\b/i.test(
    lower
  );

  // Detect preferred start time (7-8 PM -> 19:00, 8-9 PM -> 20:00).
  let preferredTimeLabel: '19:00' | '20:00' | null = null;
  if (/\b(?:7|19)(?::00)?\s*(?:-|–|to)?\s*(?:8|20)?(?::00)?\s*(?:pm)?\b/i.test(lower) && /\b7\s*(?:-|–|to)\s*8|\b19:00\b|\b7\s*pm\b/i.test(lower)) {
    preferredTimeLabel = '19:00';
  } else if (/\b8\s*(?:-|–|to)\s*9|\b20:00\b|\b8\s*pm\b/i.test(lower)) {
    preferredTimeLabel = '20:00';
  }

  // Detect times outside the v1 solver window (mornings, noon, 6 PM, 9 PM, etc.).
  if (/\b(?:5|6|9|10|11)\s*(?:am|pm)\b|\bmorning\b|\blunch\b|\bnoon\b|\bmidnight\b/i.test(lower)) {
    unsupportedConstraints.push(
      'Custom time-of-day windows outside Mon–Fri 19:00/20:00 and Sat–Sun 10:00/16:00 are not supported by the v1 planner.'
    );
  }

  // Detect fixed-day / no-weekend wording.
  if (/\bno\s*weekends?\b|\bnever\s*(?:on\s*)?(?:weekends?|sat|sun)\b|\bweekdays?\s*only\b/i.test(lower)) {
    unsupportedConstraints.push(
      'Locking out weekends is flagged below — uncheck “Allow moving weekday sessions to weekend slots” to preserve your constraint.'
    );
  }

  if (weeklyHoursMentioned === 5 && sessionsPerWeek === null) {
    sessionsPerWeek = 5;
    minutesPerSession = minutesPerSession ?? 60;
  } else if (weeklyHoursMentioned !== null && weeklyHoursMentioned !== 5) {
    unsupportedConstraints.push(
      `Found ${weeklyHoursMentioned} hours/week, while the v1 contract solves exactly 5 sessions × 60 minutes (300 minutes/week).`
    );
    sessionsPerWeek = weeklyHoursMentioned;
    minutesPerSession = minutesPerSession ?? 60;
  }

  if (weekdaysMentioned && sessionsPerWeek === null) {
    sessionsPerWeek = 5;
    minutesPerSession = minutesPerSession ?? 60;
  }

  if (minutesPerSession !== null && minutesPerSession !== 60) {
    unsupportedConstraints.push(
      `Found ${minutesPerSession}-minute sessions, while the v1 contract supports 60-minute sessions only.`
    );
  }

  const uncertainGoal =
    dailyAmbiguityDetected ||
    (weeklyHoursMentioned === null && sessionsPerWeek === null) ||
    unsupportedConstraints.length > 0;

  const notes: string[] = [];
  if (dailyAmbiguityDetected) {
    notes.push(
      'Daily phrasing detected (“every day” / “per day”). Please explicitly confirm whether you mean a 5-session weekly target (300 min/week) before computing — a daily goal will not be silently converted.'
    );
  }
  if (weeklyHoursMentioned !== null) {
    notes.push(`Draft matched ${weeklyHoursMentioned} hour(s)/week from text.`);
  } else if (sessionsPerWeek === null) {
    notes.push('No clear weekly frequency found — please confirm the structured settings manually.');
  }
  if (preferredTimeLabel) {
    notes.push(`Matched preferred weekday start ${preferredTimeLabel}.`);
  }
  if (notes.length === 0) {
    notes.push('Draft extracted from text rules. Review and confirm all fields before running.');
  }

  return {
    sessionsPerWeek,
    minutesPerSession,
    weeklyHoursMentioned,
    preferredTimeLabel,
    weekdaysMentioned,
    dailyAmbiguityDetected,
    unsupportedConstraints,
    uncertainGoal,
    explanation: notes.join(' '),
  };
}
