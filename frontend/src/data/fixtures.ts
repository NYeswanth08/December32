import type {
  BlockCategory,
  PlanRequestPayload,
  PlanResponsePayload,
  ScoreRequestPayload,
  ScoreResponsePayload,
  SlotLabel,
  WeekBlockMetaMap,
} from '../types/contract';

/**
 * Exact reproducible baseline fixtures matching contract/*.json (version 1).
 * Used ONLY in explicit Fixture preview mode when no live backend is reachable,
 * and for loading the fictional student example timetable.
 * Never substituted silently when a live API request fails.
 */
export const CONTRACT_PLAN_REQUEST: PlanRequestPayload = {
  weeks: [
    ['Tue 19:00', 'Tue 20:00', 'Thu 19:00', 'Thu 20:00', 'Mon 20:00', 'Sat 16:00'],
    ['Tue 19:00', 'Tue 20:00', 'Thu 19:00', 'Thu 20:00', 'Wed 20:00', 'Sun 16:00'],
    ['Tue 19:00', 'Tue 20:00', 'Thu 19:00', 'Thu 20:00', 'Fri 20:00', 'Sat 16:00'],
    ['Tue 19:00', 'Tue 20:00', 'Thu 19:00', 'Thu 20:00', 'Mon 20:00', 'Sun 16:00'],
  ],
};

export const CONTRACT_PLAN_RESPONSE: PlanResponsePayload = {
  schedules_checked: 672,
  weekly_minutes_each_plan: 300,
  original: ['Mon 19:00', 'Tue 19:00', 'Wed 19:00', 'Thu 19:00', 'Fri 19:00'],
  revised: ['Mon 19:00', 'Wed 19:00', 'Fri 19:00', 'Sat 10:00', 'Sun 10:00'],
  planning_weeks_1_to_4: {
    original: {
      sessions_that_fit: 12,
      sessions_planned: 20,
      sessions_by_week: [3, 3, 3, 3],
      conflicts_by_week: [
        ['Tue 19:00', 'Thu 19:00'],
        ['Tue 19:00', 'Thu 19:00'],
        ['Tue 19:00', 'Thu 19:00'],
        ['Tue 19:00', 'Thu 19:00'],
      ],
    },
    revised: {
      sessions_that_fit: 20,
      sessions_planned: 20,
      sessions_by_week: [5, 5, 5, 5],
      conflicts_by_week: [[], [], [], []],
    },
  },
};

export const CONTRACT_SCORE_REQUEST: ScoreRequestPayload = {
  weeks: [
    ['Tue 19:00', 'Tue 20:00', 'Thu 19:00', 'Thu 20:00', 'Sat 16:00'],
    ['Tue 19:00', 'Tue 20:00', 'Thu 19:00', 'Thu 20:00', 'Mon 19:00', 'Sun 16:00'],
  ],
  original: ['Mon 19:00', 'Tue 19:00', 'Wed 19:00', 'Thu 19:00', 'Fri 19:00'],
  revised: ['Mon 19:00', 'Wed 19:00', 'Fri 19:00', 'Sat 10:00', 'Sun 10:00'],
};

export const CONTRACT_SCORE_RESPONSE: ScoreResponsePayload = {
  original: {
    sessions_that_fit: 5,
    sessions_planned: 10,
    sessions_by_week: [3, 2],
    conflicts_by_week: [
      ['Tue 19:00', 'Thu 19:00'],
      ['Mon 19:00', 'Tue 19:00', 'Thu 19:00'],
    ],
  },
  revised: {
    sessions_that_fit: 9,
    sessions_planned: 10,
    sessions_by_week: [5, 4],
    conflicts_by_week: [[], ['Mon 19:00']],
  },
};

export const CONTRACT_WEEKEND_REQUEST: ScoreRequestPayload = {
  weeks: [
    ['Sat 10:00', 'Sun 10:00'],
    ['Sat 10:00', 'Sun 10:00'],
  ],
  original: ['Mon 19:00', 'Tue 19:00', 'Wed 19:00', 'Thu 19:00', 'Fri 19:00'],
  revised: ['Mon 19:00', 'Wed 19:00', 'Fri 19:00', 'Sat 10:00', 'Sun 10:00'],
};

export const CONTRACT_WEEKEND_RESPONSE: ScoreResponsePayload = {
  original: {
    sessions_that_fit: 10,
    sessions_planned: 10,
    sessions_by_week: [5, 5],
    conflicts_by_week: [[], []],
  },
  revised: {
    sessions_that_fit: 6,
    sessions_planned: 10,
    sessions_by_week: [3, 3],
    conflicts_by_week: [
      ['Sat 10:00', 'Sun 10:00'],
      ['Sat 10:00', 'Sun 10:00'],
    ],
  },
};

export const STUDENT_DEMO_GOAL_TEXT =
  'I want to study cybersecurity for five hours every week in 2027. I think 7-8 PM every weekday will work, even though two evenings often disappear into labs and travel.';

export const STUDENT_DEMO_WEEKS: SlotLabel[][] = [
  ...CONTRACT_PLAN_REQUEST.weeks.map((w) => [...w]),
  ...CONTRACT_SCORE_REQUEST.weeks.map((w) => [...w]),
];

function buildSampleMeta(weekSlots: SlotLabel[], weekIndex: number): WeekBlockMetaMap {
  const map: WeekBlockMetaMap = {};
  for (const slot of weekSlots) {
    let category: BlockCategory = 'other';
    let syntheticHint = 'Busy window (fictional)';
    if (slot.startsWith('Tue ') || slot.startsWith('Thu ')) {
      category = 'classes';
      syntheticHint = 'Evening lab & commute (fictional)';
    } else if (slot.startsWith('Sat ') || slot.startsWith('Sun ')) {
      category = 'rest';
      syntheticHint = 'Afternoon rest / family time (fictional)';
    } else if (weekIndex === 5 && slot === 'Mon 19:00') {
      category = 'travel';
      syntheticHint = 'Delayed transit / lab overrun (fictional)';
    } else {
      category = 'travel';
      syntheticHint = 'Commute / errands buffer (fictional)';
    }
    map[slot] = { category, origin: 'sample', syntheticHint };
  }
  return map;
}

export function buildStudentDemoMeta(): WeekBlockMetaMap[] {
  return STUDENT_DEMO_WEEKS.map((w, i) => buildSampleMeta(w, i));
}

export function buildEmptyWeeks(): SlotLabel[][] {
  return [[], [], [], [], [], []];
}

export function buildEmptyMeta(): WeekBlockMetaMap[] {
  return [{}, {}, {}, {}, {}, {}];
}
