"""Unit tests for the shared December 32 service logic."""
import itertools
import json
import random
import unittest
from pathlib import Path
from unittest import mock

import sys

BACKEND = Path(__file__).resolve().parents[1]
ROOT = BACKEND.parent
if str(BACKEND) not in sys.path:
    sys.path.insert(0, str(BACKEND))

import december32  # noqa: E402
import service  # noqa: E402


def read_contract(name):
    return json.loads((ROOT / "contract" / f"{name}.json").read_text(encoding="utf-8"))


class ContractFixtureTests(unittest.TestCase):
    def test_plan_fixture_matches_contract(self):
        result = service.plan(read_contract("plan-request"))
        expected = read_contract("plan-response")
        self.assertEqual(result, expected)

    def test_score_fixture_matches_contract(self):
        planned = service.plan(read_contract("plan-request"))
        payload = read_contract("score-request")
        payload["original"] = planned["original"]
        payload["revised"] = planned["revised"]
        result = service.score(payload)
        self.assertEqual(result, read_contract("score-response"))
        self.assertEqual(result["original"]["sessions_that_fit"], 5)
        self.assertEqual(result["revised"]["sessions_that_fit"], 9)

    def test_weekend_reversal_matches_contract(self):
        planned = service.plan(read_contract("plan-request"))
        payload = read_contract("weekend-request")
        payload["original"] = planned["original"]
        payload["revised"] = planned["revised"]
        result = service.score(payload)
        self.assertEqual(result, read_contract("weekend-response"))
        self.assertEqual(result["original"]["sessions_that_fit"], 10)
        self.assertEqual(result["revised"]["sessions_that_fit"], 6)

    def test_standalone_starter_event_still_works(self):
        result = december32.lambda_handler({}, None)
        self.assertEqual(result["schedules_checked"], 672)
        self.assertEqual(result["weekly_minutes_each_plan"], 300)
        self.assertEqual(
            result["revised"],
            ["Mon 19:00", "Wed 19:00", "Fri 19:00",
             "Sat 10:00", "Sun 10:00"],
        )
        self.assertEqual(
            result["unseen_weeks_5_and_6"]["original"]["sessions_that_fit"], 5
        )
        self.assertEqual(
            result["unseen_weeks_5_and_6"]["revised"]["sessions_that_fit"], 9
        )


class PlanningBehaviourTests(unittest.TestCase):
    def test_candidate_invariants(self):
        choices = list(december32.candidates())
        self.assertEqual(len(choices), 672)
        self.assertEqual(len(set(choices)), 672)
        self.assertEqual(len(december32.ORIGINAL), 5)
        self.assertEqual(service.PLAN_MINUTES, 300)
        for plan in choices:
            self.assertEqual(len(plan), 5)
            self.assertEqual(len({slot.split(" ")[0] for slot in plan}), 5)
            self.assertTrue(all(slot in december32.ALL for slot in plan))
            self.assertEqual(len(set(plan)), 5)
        # 21 day choices x 32 time patterns per choice.
        day_choices = sum(1 for _ in itertools.combinations(range(7), 5))
        self.assertEqual(day_choices, 21)
        self.assertEqual(2 ** 5, 32)
        self.assertEqual(day_choices * 32, 672)

    def test_all_free_preserves_original(self):
        result = service.plan({"weeks": [[], [], [], []]})
        self.assertEqual(result["revised"], result["original"])
        self.assertEqual(result["schedules_checked"], 672)
        self.assertEqual(result["planning_weeks_1_to_4"]["original"]
                         ["sessions_that_fit"], 20)
        self.assertEqual(result["planning_weeks_1_to_4"]["revised"]
                         ["sessions_that_fit"], 20)

    def test_all_blocked_reports_zero_fit(self):
        blocked = sorted(december32.ALL)
        result = service.plan({"weeks": [blocked] * 4})
        self.assertEqual(result["revised"], result["original"])
        self.assertEqual(result["planning_weeks_1_to_4"]["original"]
                         ["sessions_that_fit"], 0)
        self.assertEqual(result["planning_weeks_1_to_4"]["revised"]
                         ["sessions_that_fit"], 0)
        self.assertEqual(result["planning_weeks_1_to_4"]["revised"]
                         ["sessions_planned"], 20)

    def test_deterministic_tie_break(self):
        # Only Mon 19:00 is blocked. Moving Mon to Sat 10:00 or Sun 10:00
        # ties on misses, worst week, moves and later choices. The plan
        # tuple tie-break chooses Sat 10:00 before Sun 10:00.
        result = service.plan({"weeks": [["Mon 19:00"]] * 4})
        self.assertEqual(
            result["revised"],
            ["Tue 19:00", "Wed 19:00", "Thu 19:00", "Fri 19:00", "Sat 10:00"],
        )
        self.assertEqual(result["planning_weeks_1_to_4"]["revised"]
                         ["sessions_that_fit"], 20)

    def test_equal_score_is_a_tie_not_a_win(self):
        # Only later evening slots are blocked, so both frozen plans fit
        # every session in both weeks.
        weeks = [["Mon 20:00"], ["Tue 20:00"]]
        original = ["Mon 19:00", "Tue 19:00", "Wed 19:00",
                    "Thu 19:00", "Fri 19:00"]
        revised = ["Mon 19:00", "Wed 19:00", "Fri 19:00",
                   "Sat 10:00", "Sun 10:00"]
        result = service.score(
            {"weeks": weeks, "original": original, "revised": revised}
        )
        self.assertEqual(
            result["original"]["sessions_that_fit"],
            result["revised"]["sessions_that_fit"],
        )

    def test_both_plans_conflict_everywhere(self):
        blocked = sorted(december32.ALL)
        payload = {
            "weeks": [blocked, blocked],
            "original": list(december32.ORIGINAL),
            "revised": ["Mon 19:00", "Wed 19:00", "Fri 19:00",
                        "Sat 10:00", "Sun 10:00"],
        }
        result = service.score(payload)
        for role in ("original", "revised"):
            self.assertEqual(result[role]["sessions_that_fit"], 0)
            self.assertEqual(result[role]["sessions_planned"], 10)
            self.assertEqual(result[role]["sessions_by_week"], [0, 0])
            self.assertEqual(len(result[role]["conflicts_by_week"][0]), 5)

    def test_score_respects_supplied_plans_exactly(self):
        weeks = [[], ["Sat 10:00"]]
        original = ["Sat 10:00", "Mon 19:00", "Tue 19:00",
                    "Wed 19:00", "Thu 19:00"]
        revised = ["Sun 16:00", "Mon 19:00", "Tue 19:00",
                   "Wed 19:00", "Thu 19:00"]
        result = service.score(
            {"weeks": weeks, "original": original, "revised": revised}
        )
        self.assertEqual(result["original"]["sessions_by_week"], [5, 4])
        self.assertEqual(result["original"]["conflicts_by_week"],
                         [[], ["Sat 10:00"]])
        self.assertEqual(result["revised"]["sessions_by_week"], [5, 5])
        self.assertEqual(result["revised"]["conflicts_by_week"], [[], []])

    def test_weekend_scenario_does_not_change_plans(self):
        planned = service.plan(read_contract("plan-request"))
        for scenario in ("score-request", "weekend-request"):
            payload = read_contract(scenario)
            payload.update({key: planned[key]
                            for key in ("original", "revised")})
            result = service.score(payload)
            self.assertEqual(planned["original"], payload["original"])
            self.assertEqual(planned["revised"], payload["revised"])
            self.assertEqual(result["original"]["sessions_planned"], 10)

    def test_repeatability(self):
        payload = {"weeks": read_contract("plan-request")["weeks"]}
        first = json.dumps(service.plan(payload), sort_keys=True)
        for _ in range(5):
            self.assertEqual(json.dumps(service.plan(payload), sort_keys=True),
                             first)

    def test_changing_last_two_weeks_never_changes_plan(self):
        # The plan endpoint accepts exactly four weeks, so late weeks cannot
        # enter. Changing weeks 5 and 6 only changes score output.
        base = [week[:] for week in read_contract("plan-request")["weeks"]]
        planned = service.plan({"weeks": base})
        original = planned["original"]
        revised = planned["revised"]
        variants = [
            [[], []],
            [sorted(december32.ALL), sorted(december32.ALL)],
            [["Mon 19:00"], ["Sat 10:00", "Sun 10:00"]],
            [["Tue 19:00", "Thu 19:00"], ["Wed 20:00"]],
        ]
        for later in variants:
            scored = service.score(
                {"weeks": later, "original": original, "revised": revised}
            )
            again = service.plan({"weeks": base})
            self.assertEqual(again, planned)
            self.assertEqual(original, again["original"])
            self.assertEqual(revised, again["revised"])
            self.assertEqual(scored["original"]["sessions_planned"], 10)

    def test_score_never_triggers_search(self):
        payload = read_contract("score-request")
        planned = service.plan(read_contract("plan-request"))
        payload.update({key: planned[key] for key in ("original", "revised")})
        with mock.patch.object(service, "choose",
                               side_effect=AssertionError("search called")):
            result = service.score(payload)
        self.assertEqual(result, read_contract("score-response"))

    def test_score_does_not_call_candidates(self):
        payload = read_contract("score-request")
        with mock.patch.object(december32, "candidates",
                               side_effect=AssertionError("search called")):
            result = service.score(payload)
        self.assertEqual(result, read_contract("score-response"))

    def test_health_payload(self):
        for mode in ("local", "sam", "lambda"):
            self.assertEqual(service.health_payload(mode),
                             {"ok": True, "mode": mode})
        with self.assertRaises(ValueError):
            service.health_payload("cloud")


class IndependentObjectiveTests(unittest.TestCase):
    """Recompute the objective with a separate implementation."""

    @staticmethod
    def oracle_evaluate(plan, weeks):
        conflicts = []
        counts = []
        for week in weeks:
            blocked = set(week)
            missed = [slot for slot in plan if slot in blocked]
            conflicts.append(missed)
            counts.append(len(plan) - len(missed))
        return {
            "sessions_that_fit": sum(counts),
            "sessions_planned": len(plan) * len(weeks),
            "sessions_by_week": counts,
            "conflicts_by_week": conflicts,
        }

    @staticmethod
    def oracle_choose(weeks):
        blocked_weeks = [set(week) for week in weeks]
        all_plans = []
        for day_indexes in itertools.combinations(range(7), 5):
            day_start_options = []
            for index in day_indexes:
                day_start_options.append(december32.SLOTS[index])
            for starts in itertools.product(*day_start_options):
                all_plans.append(tuple(starts))
        original = set(december32.ORIGINAL)
        later_slots = {day[1] for day in december32.SLOTS}

        def objective(plan):
            misses = [len(set(plan) & week) for week in blocked_weeks]
            moves = len(set(plan) - original)
            later = len(set(plan) & later_slots)
            return (sum(misses), max(misses), moves, later, plan)

        best = min(all_plans, key=objective)
        return list(best), len(all_plans)

    def test_random_cases_match_oracle(self):
        labels = sorted(december32.ALL)
        rng = random.Random(32)
        for case in range(12):
            weeks = []
            for _ in range(4):
                size = rng.randint(0, len(labels))
                weeks.append(rng.sample(labels, size))
            result = service.plan({"weeks": weeks})
            revised, count = self.oracle_choose(weeks)
            self.assertEqual(result["revised"], revised, f"case {case}")
            self.assertEqual(result["schedules_checked"], count)
            self.assertEqual(
                result["planning_weeks_1_to_4"]["original"],
                self.oracle_evaluate(december32.ORIGINAL, weeks),
            )
            self.assertEqual(
                result["planning_weeks_1_to_4"]["revised"],
                self.oracle_evaluate(revised, weeks),
            )

    def test_unusual_conflict_patterns(self):
        cases = [
            [["Sat 10:00", "Sun 10:00"]] * 4,
            [["Sat 16:00", "Sun 16:00"]] * 4,
            [["Mon 20:00", "Tue 20:00", "Wed 20:00", "Thu 20:00",
              "Fri 20:00"]] * 4,
            [["Tue 19:00", "Thu 19:00"], ["Mon 19:00"],
             ["Fri 19:00"], ["Wed 19:00"]],
            [["Mon 19:00", "Mon 20:00"], ["Sat 10:00"], [], ["Sun 16:00"]],
        ]
        for weeks in cases:
            result = service.plan({"weeks": weeks})
            revised, _ = self.oracle_choose(weeks)
            self.assertEqual(result["revised"], revised)


class ValidationTests(unittest.TestCase):
    def bad_plan_payloads(self):
        week = ["Mon 19:00"]
        return [
            [],
            "weeks",
            None,
            {},
            {"weeks": None},
            {"weeks": []},
            {"weeks": [week] * 3},
            {"weeks": [week] * 5},
            {"weeks": [week] * 6},
            {"weeks": [week] * 4, "eventTitle": "synthetic"},
            {"weeks": [week] * 4, "_flag": True},
            {"weeks": [week, week, week, "Mon 19:00"]},
            {"weeks": [week, week, week, {"Mon 19:00": True}]},
            {"weeks": [week, week, week, 42]},
            {"weeks": [week, week, week, [None]]},
            {"weeks": [week, week, week, [42]]},
            {"weeks": [week, week, week, [True]]},
            {"weeks": [week, week, week, [["Mon 19:00"]]]},
            {"weeks": [week, week, week, ["Mon 19:00 "]]},
            {"weeks": [week, week, week, ["mon 19:00"]]},
            {"weeks": [week, week, week, ["Mon  19:00"]]},
            {"weeks": [week, week, week, ["Tue 18:00"]]},
            {"weeks": [week, week, week, ["Fri 21:00"]]},
            {"weeks": [week, week, week, ["Sat 19:00"]]},
            {"weeks": [week, week, week, ["Mon 19:00", "Mon 19:00"]]},
            {"weeks": [week, week, week,
                       ["Mon 19:00", "Tue 19:00", "Wed 19:00", "Thu 19:00",
                        "Fri 19:00", "Sat 10:00", "Sat 16:00", "Sun 10:00",
                        "Sun 16:00", "Mon 20:00", "Tue 20:00", "Wed 20:00",
                        "Thu 20:00", "Fri 20:00", "Sat 10:00"]]},
        ]

    def test_bad_plan_inputs(self):
        for payload in self.bad_plan_payloads():
            with self.subTest(payload=payload):
                with self.assertRaises(service.ApiError) as caught:
                    service.plan(payload)
                self.assertEqual(caught.exception.status, 400)
                self.assertTrue(caught.exception.message.strip())

    def test_too_many_weeks_never_accepts_later_weeks(self):
        six = [["Mon 19:00"]] * 6
        with self.assertRaises(service.ApiError):
            service.plan({"weeks": six})
        with self.assertRaises(service.ApiError):
            service.plan({"weeks": six[:4], "held_out": six[4:]})

    def bad_score_payloads(self):
        good_weeks = [[], []]
        original = list(december32.ORIGINAL)
        revised = ["Mon 19:00", "Wed 19:00", "Fri 19:00",
                   "Sat 10:00", "Sun 10:00"]
        base = {"weeks": good_weeks, "original": original,
                "revised": revised}
        bad = []

        def variant(**changes):
            item = {key: (value[:] if isinstance(value, list) else value)
                    for key, value in base.items()}
            item.update(changes)
            bad.append(item)

        variant(held_out=[[]])
        variant(original=None)
        variant(revised="Mon 19:00")
        variant(weeks=good_weeks * 2)
        variant(weeks=[[]])
        variant(weeks=[[], ["bad slot"]])
        variant(weeks=[[], ["Mon 19:00", "Mon 19:00"]])
        variant(original=original[:4])
        variant(original=original + ["Sat 10:00"])
        variant(original=["Mon 19:00", "Mon 20:00", "Tue 19:00",
                          "Wed 19:00", "Thu 19:00"])
        variant(original=["Mon 19:00", "Mon 19:00", "Wed 19:00",
                          "Thu 19:00", "Fri 19:00"])
        variant(original=["Mon 19:00", "Tue 19:00", "Wed 19:00",
                          "Thu 19:00", "Sat 12:00"])
        variant(original=["Mon 19:00", "Tue 19:00", "Wed 19:00",
                          "Thu 19:00", "Fri 19:00", "Sat 10:00"])
        variant(original=["Mon 19:00", "Tue 19:00", "Wed 19:00",
                          "Thu 19:00", 5])
        variant(revised=["Mon 19:00", "Tue 19:00", "Wed 19:00",
                         "Thu 19:00", "Fri 19:00 "])
        variant(revised=["Mon 19:00", "Tue 19:00", "Wed 19:00",
                         "Thu 19:00", "Fri 19:00", "extra"])
        bad.append({"weeks": good_weeks, "original": original})
        bad.append({"weeks": good_weeks, "original": original,
                    "revised": revised, "mode": "lambda"})
        bad.append(["weeks"])
        return bad

    def test_bad_score_inputs(self):
        for payload in self.bad_score_payloads():
            with self.subTest(payload=payload):
                with self.assertRaises(service.ApiError) as caught:
                    service.score(payload)
                self.assertEqual(caught.exception.status, 400)
                self.assertTrue(caught.exception.message.strip())

    def test_messages_do_not_echo_values(self):
        marker = "Mon 19:00"
        with self.assertRaises(service.ApiError) as caught:
            service.plan({"weeks": [["Mon 19:00 ", "Thu 19:00"]] * 4,
                          "secret": marker})
        self.assertNotIn("secret", caught.exception.message)
        with self.assertRaises(service.ApiError) as caught:
            service.score({
                "weeks": [[], []],
                "original": list(december32.ORIGINAL),
                "revised": ["Private Event 19:00", "Tue 19:00", "Wed 19:00",
                            "Thu 19:00", "Fri 19:00"],
            })
        self.assertNotIn("Private Event", caught.exception.message)


if __name__ == "__main__":
    unittest.main()
