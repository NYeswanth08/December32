"""Shared schedule planning and scoring logic for December 32.

The functions here are used by the local HTTP server and the Lambda proxy
adapter. The standalone starter in december32.py stays usable on its own.
"""
from december32 import ALL, ORIGINAL, evaluate, choose

SESSION_MINUTES = 60
PLAN_LENGTH = len(ORIGINAL)
PLAN_MINUTES = PLAN_LENGTH * SESSION_MINUTES
PLAN_WEEKS = 4
SCORE_WEEKS = 2
MAX_SLOTS_PER_WEEK = len(ALL)


class ApiError(Exception):
    """An input or request error with a safe, actionable message."""

    def __init__(self, message, status=400):
        super().__init__(message)
        self.message = message
        self.status = status


def validate_weeks(weeks, expected_count, label="weeks"):
    """Validate a list of anonymous blocked-slot weeks and freeze each week.

    Shared by plan and score so neither endpoint can accept more weeks than
    its contract allows.
    """
    if not isinstance(weeks, list) or len(weeks) != expected_count:
        raise ApiError(
            f"{label} must be a list of exactly {expected_count} weeks."
        )
    frozen = []
    for index, week in enumerate(weeks, start=1):
        if not isinstance(week, list):
            raise ApiError(
                f"Week {index} must be a list of allowed slot labels."
            )
        if len(week) > MAX_SLOTS_PER_WEEK:
            raise ApiError(
                f"Week {index} has too many slots. Use at most "
                f"{MAX_SLOTS_PER_WEEK}."
            )
        if not all(isinstance(slot, str) for slot in week):
            raise ApiError(
                f"Week {index} must contain only slot label strings."
            )
        for slot in week:
            if slot not in ALL:
                raise ApiError(
                    f"Week {index} contains an unsupported slot label. "
                    "Use labels such as Mon 19:00."
                )
        if len(week) != len(set(week)):
            raise ApiError(
                f"Week {index} contains duplicate slot labels."
            )
        frozen.append(frozenset(week))
    return frozen


def validate_plan(plan, label):
    """Validate one frozen weekly plan with five distinct days."""
    if not isinstance(plan, list):
        raise ApiError(f"{label} must be a list of five slot labels.")
    if len(plan) != PLAN_LENGTH:
        raise ApiError(f"{label} must contain exactly {PLAN_LENGTH} sessions.")
    if not all(isinstance(slot, str) for slot in plan):
        raise ApiError(f"{label} must contain only slot label strings.")
    for slot in plan:
        if slot not in ALL:
            raise ApiError(
                f"{label} contains an unsupported slot label. "
                "Use labels such as Mon 19:00."
            )
    if len(plan) != len(set(plan)):
        raise ApiError(f"{label} contains duplicate slots.")
    days = {slot.split(" ")[0] for slot in plan}
    if len(days) != PLAN_LENGTH:
        raise ApiError(f"{label} must use five distinct days.")
    return list(plan)


def _require_object(payload):
    if not isinstance(payload, dict):
        raise ApiError("Request body must be a JSON object.")
    return payload


def _reject_extra_fields(payload, allowed):
    extra = set(payload) - set(allowed)
    if extra:
        raise ApiError("Request contains unsupported fields.")
    missing = [key for key in allowed if key not in payload]
    if missing:
        raise ApiError(
            "Request is missing required fields: " + ", ".join(missing)
        )


def validate_plan_request(payload):
    """Accept only the weeks key with four weeks of blocked slots."""
    payload = _require_object(payload)
    _reject_extra_fields(payload, ("weeks",))
    return validate_weeks(payload["weeks"], PLAN_WEEKS)


def validate_score_request(payload):
    """Accept only weeks (two), original and revised plans."""
    payload = _require_object(payload)
    _reject_extra_fields(payload, ("weeks", "original", "revised"))
    weeks = validate_weeks(payload["weeks"], SCORE_WEEKS)
    original = validate_plan(payload["original"], "original")
    revised = validate_plan(payload["revised"], "revised")
    return weeks, original, revised


def plan(payload):
    """Select one repeating weekly plan using only the four supplied weeks."""
    training = validate_plan_request(payload)
    selected, count = choose(training)
    return {
        "schedules_checked": count,
        "weekly_minutes_each_plan": PLAN_MINUTES,
        "original": list(ORIGINAL),
        "revised": list(selected),
        "planning_weeks_1_to_4": {
            "original": evaluate(ORIGINAL, training),
            "revised": evaluate(selected, training),
        },
    }


def score(payload):
    """Evaluate the two frozen plans on two unseen weeks without any search."""
    weeks, original, revised = validate_score_request(payload)
    return {
        "original": evaluate(original, weeks),
        "revised": evaluate(revised, weeks),
    }


def health_payload(mode):
    """Report liveness and the real runtime mode without identifiers."""
    if mode not in ("local", "sam", "lambda"):
        raise ValueError("Unsupported runtime mode")
    return {"ok": True, "mode": mode}
