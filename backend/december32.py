"""December 32 | Test a weekly resolution against six weeks of availability.

Run locally with python december32.py, or use a private Python Lambda test
with handler december32.lambda_handler and event {}. No packages required.
The built-in timetable is entirely fictional. No calendar access is needed.
"""
from itertools import combinations, product
import json

DAYS = ("Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun")
# Each day's two allowed one-hour sessions are in the user's local time.
SLOTS = tuple(tuple(f"{day} {time}" for time in
                    (("19:00", "20:00") if i < 5 else ("10:00", "16:00")))
              for i, day in enumerate(DAYS))
ALL = frozenset(s for day in SLOTS for s in day)
ORIGINAL = tuple(day[0] for day in SLOTS[:5])

# In this designed example two evening labs recur. Each entry is a blocked
# 60-minute window. Any overlap makes the whole session unavailable.
LABS = ["Tue 19:00", "Tue 20:00", "Thu 19:00", "Thu 20:00"]
DEMO = [
    LABS + ["Mon 20:00", "Sat 16:00"],
    LABS + ["Wed 20:00", "Sun 16:00"],
    LABS + ["Fri 20:00", "Sat 16:00"],
    LABS + ["Mon 20:00", "Sun 16:00"],
    LABS + ["Sat 16:00"],
    LABS + ["Mon 19:00", "Sun 16:00"],
]

def validate(weeks):
    if not isinstance(weeks, list) or len(weeks) != 6:
        raise ValueError("Supply six weeks, one list of blocked slots per week.")
    for week in weeks:
        if not isinstance(week, list) or len(week) > 14 or not all(
            isinstance(slot, str) and slot in ALL for slot in week
        ) or len(week) != len(set(week)):
            raise ValueError("Use at most 14 unique allowed slots per week.")
    return [frozenset(week) for week in weeks]

def candidates():
    # Five distinct days out of seven, with one of two possible starts each.
    for days in combinations(SLOTS, 5):
        yield from product(*days)

def choose(training):
    """Choose one fixed repeating schedule. Only the first four weeks enter."""
    def rank(plan):
        misses = [sum(s in week for s in plan) for week in training]
        return (sum(misses), max(misses), len(set(plan) - set(ORIGINAL)),
                sum(s == day[1] for day in SLOTS for s in plan), plan)
    options = list(candidates())
    return min(options, key=rank), len(options)

def evaluate(plan, weeks):
    conflicts = [[s for s in plan if s in week] for week in weeks]
    counts = [len(plan) - len(missed) for missed in conflicts]
    return {"sessions_that_fit": sum(counts), "sessions_planned": len(plan)*len(weeks),
            "sessions_by_week": counts, "conflicts_by_week": conflicts}

def lambda_handler(event, context):
    """Pass {} for the demo or {"weeks": [[], [], [], [], [], []]} for custom data."""
    if not isinstance(event, dict) or set(event) - {"weeks"}:
        raise ValueError("Use {} for sample data or supply only the weeks field.")
    weeks = validate(event.get("weeks", DEMO))
    train, held = weeks[:4], weeks[4:]
    selected, count = choose(train)
    return {
        "source": "custom availability" if "weeks" in event else "synthetic student example",
        "schedules_checked": count,
        "weekly_minutes_each_plan": 300,
        "original": list(ORIGINAL),
        "revised": list(selected),
        "unseen_weeks_5_and_6": {name: evaluate(p, held)
            for name, p in [("original", ORIGINAL), ("revised", selected)]},
        "planning_weeks_1_to_4": {name: evaluate(p, train)
            for name, p in [("original", ORIGINAL), ("revised", selected)]},
        "interpretation": "Measures calendar fit only. Availability does not prove completion."
    }

if __name__ == "__main__":
    print(json.dumps(lambda_handler({}, None), indent=2))
