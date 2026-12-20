import { useCallback, useEffect, useRef, useState } from 'react';
import {
  CONTRACT_PLAN_REQUEST,
  CONTRACT_PLAN_RESPONSE,
  CONTRACT_SCORE_REQUEST,
  CONTRACT_SCORE_RESPONSE,
  CONTRACT_WEEKEND_REQUEST,
  CONTRACT_WEEKEND_RESPONSE,
} from '../data/fixtures';
import {
  ApiError,
  buildPlanRequestPayload,
  buildScoreRequestPayload,
  requestPlan,
  requestScore,
} from '../lib/api';
import { plansEqual } from '../lib/slots';
import type {
  ApiConnectionState,
  FrozenPlanSnapshot,
  ScoreEvaluationSnapshot,
  SlotLabel,
} from '../types/contract';

export type EvidenceEndpoint = 'POST /api/plan' | 'POST /api/score';

export interface EvidenceEntry {
  endpoint: EvidenceEndpoint;
  source: 'live' | 'fixture';
  summary: string;
}

interface UseExperimentOptions {
  apiState: ApiConnectionState;
  fixtureMode: boolean;
  onEvidence?: (entry: EvidenceEntry) => void;
}

function weeksEqual(
  a: readonly (readonly SlotLabel[])[],
  b: readonly (readonly SlotLabel[])[]
): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (!plansEqual(a[i], b[i])) return false;
  }
  return true;
}

function toApiError(err: unknown, fallback: string): ApiError {
  if (err instanceof ApiError) return err;
  return new ApiError('network', fallback);
}

/**
 * Holds the frozen planning snapshot and the two scoring evaluations for a
 * journey. It enforces the 4-week planning / 2-week scoring split, ignores
 * stale responses, and never substitutes example data on a live failure.
 */
export function useExperiment({ apiState, fixtureMode, onEvidence }: UseExperimentOptions) {
  const [frozenPlan, setFrozenPlan] = useState<FrozenPlanSnapshot | null>(null);
  const [holdoutEvaluation, setHoldoutEvaluation] = useState<ScoreEvaluationSnapshot | null>(null);
  const [weekendEvaluation, setWeekendEvaluation] = useState<ScoreEvaluationSnapshot | null>(null);

  const [planLoading, setPlanLoading] = useState(false);
  const [planError, setPlanError] = useState<ApiError | null>(null);
  const [holdoutLoading, setHoldoutLoading] = useState(false);
  const [holdoutError, setHoldoutError] = useState<ApiError | null>(null);
  const [weekendLoading, setWeekendLoading] = useState(false);
  const [weekendError, setWeekendError] = useState<ApiError | null>(null);

  const planReqIdRef = useRef(0);
  const planAbortRef = useRef<AbortController | null>(null);
  const holdoutReqIdRef = useRef(0);
  const holdoutAbortRef = useRef<AbortController | null>(null);
  const weekendReqIdRef = useRef(0);
  const weekendAbortRef = useRef<AbortController | null>(null);

  const frozenRef = useRef<FrozenPlanSnapshot | null>(null);
  frozenRef.current = frozenPlan;

  const snapshotSeqRef = useRef(0);
  const evidenceRef = useRef(onEvidence);
  evidenceRef.current = onEvidence;

  const cancelRequests = useCallback(() => {
    planReqIdRef.current += 1;
    planAbortRef.current?.abort();
    planAbortRef.current = null;
    setPlanLoading(false);

    holdoutReqIdRef.current += 1;
    holdoutAbortRef.current?.abort();
    holdoutAbortRef.current = null;
    setHoldoutLoading(false);

    weekendReqIdRef.current += 1;
    weekendAbortRef.current?.abort();
    weekendAbortRef.current = null;
    setWeekendLoading(false);
  }, []);

  useEffect(() => {
    return () => {
      planAbortRef.current?.abort();
      holdoutAbortRef.current?.abort();
      weekendAbortRef.current?.abort();
    };
  }, []);

  const resetPlan = useCallback(() => {
    cancelRequests();
    setFrozenPlan(null);
    setHoldoutEvaluation(null);
    setWeekendEvaluation(null);
    setPlanError(null);
    setHoldoutError(null);
    setWeekendError(null);
  }, [cancelRequests]);

  const resetHoldout = useCallback(() => {
    holdoutReqIdRef.current += 1;
    holdoutAbortRef.current?.abort();
    holdoutAbortRef.current = null;
    setHoldoutLoading(false);
    setHoldoutError(null);

    weekendReqIdRef.current += 1;
    weekendAbortRef.current?.abort();
    weekendAbortRef.current = null;
    setWeekendLoading(false);
    setWeekendError(null);
    setHoldoutEvaluation(null);
    setWeekendEvaluation(null);
  }, []);

  const clearWeekend = useCallback(() => {
    weekendReqIdRef.current += 1;
    weekendAbortRef.current?.abort();
    weekendAbortRef.current = null;
    setWeekendLoading(false);
    setWeekendError(null);
    setWeekendEvaluation(null);
  }, []);

  const matchesContractPlan = useCallback(
    (weeks4: readonly (readonly SlotLabel[])[]) =>
      weeksEqual(weeks4, CONTRACT_PLAN_REQUEST.weeks),
    []
  );

  const matchesContractHoldout = useCallback(
    (weeks2: readonly (readonly SlotLabel[])[], snapshot: FrozenPlanSnapshot) =>
      weeksEqual(weeks2, CONTRACT_SCORE_REQUEST.weeks) &&
      plansEqual(snapshot.response.original, CONTRACT_SCORE_REQUEST.original) &&
      plansEqual(snapshot.response.revised, CONTRACT_SCORE_REQUEST.revised),
    []
  );

  const runPlan = useCallback(
    async (weeks4: readonly (readonly SlotLabel[])[]): Promise<FrozenPlanSnapshot | null> => {
      const reqId = ++planReqIdRef.current;
      planAbortRef.current?.abort();
      planAbortRef.current = null;
      setPlanError(null);
      setHoldoutEvaluation(null);
      setWeekendEvaluation(null);
      setHoldoutError(null);
      setWeekendError(null);

      let payload;
      try {
        payload = buildPlanRequestPayload(weeks4);
      } catch (err) {
        setPlanError(toApiError(err, 'The planning input was not valid.'));
        return null;
      }

      if (apiState.status === 'offline' && fixtureMode) {
        if (!matchesContractPlan(weeks4)) {
          setPlanError(
            new ApiError(
              'validation',
              'Preview mode works only with the sample student weeks. Connect the local planner to calculate your own schedule.'
            )
          );
          return null;
        }
        snapshotSeqRef.current += 1;
        const snapshot: FrozenPlanSnapshot = {
          id: snapshotSeqRef.current,
          frozenAt: new Date().toISOString(),
          source: 'fixture',
          serverMode: 'fixture',
          request: payload,
          response: CONTRACT_PLAN_RESPONSE,
        };
        setFrozenPlan(snapshot);
        evidenceRef.current?.({
          endpoint: 'POST /api/plan',
          source: 'fixture',
          summary:
            'Preview data: 4 planning weeks, sample only. 672 schedules checked; revised plan fits 20/20 sessions in the planning weeks.',
        });
        return snapshot;
      }

      if (apiState.status !== 'live') {
        setPlanError(
          new ApiError(
            'network',
            apiState.status === 'checking'
              ? 'Still checking the planner connection. Try again in a moment.'
              : 'The planner is offline. Start the local server, then try again.'
          )
        );
        return null;
      }

      const controller = new AbortController();
      planAbortRef.current = controller;
      setPlanLoading(true);
      try {
        const response = await requestPlan(payload, controller.signal);
        if (planReqIdRef.current !== reqId) return null;
        snapshotSeqRef.current += 1;
        const snapshot: FrozenPlanSnapshot = {
          id: snapshotSeqRef.current,
          frozenAt: new Date().toISOString(),
          source: 'live',
          serverMode: apiState.mode,
          request: payload,
          response,
        };
        setFrozenPlan(snapshot);
        const busyCount = payload.weeks.reduce((sum, w) => sum + w.length, 0);
        evidenceRef.current?.({
          endpoint: 'POST /api/plan',
          source: 'live',
          summary: `4 anonymity-safe planning weeks (${busyCount} busy slot labels). ${response.schedules_checked} schedules checked. Revised plan fits ${response.planning_weeks_1_to_4.revised.sessions_that_fit}/${response.planning_weeks_1_to_4.revised.sessions_planned} sessions across weeks 1–4.`,
        });
        return snapshot;
      } catch (err) {
        if (planReqIdRef.current !== reqId) return null;
        setPlanError(toApiError(err, 'The planner request failed. Please try again.'));
        return null;
      } finally {
        if (planReqIdRef.current === reqId) {
          setPlanLoading(false);
          planAbortRef.current = null;
        }
      }
    },
    [apiState, fixtureMode, matchesContractPlan]
  );

  const cancelPlan = useCallback(() => {
    planReqIdRef.current += 1;
    planAbortRef.current?.abort();
    planAbortRef.current = null;
    setPlanLoading(false);
    setPlanError(new ApiError('aborted', 'Planning was cancelled. Your inputs are still here.'));
  }, []);

  const runHoldout = useCallback(
    async (weeks2: readonly (readonly SlotLabel[])[]): Promise<ScoreEvaluationSnapshot | null> => {
      const snapshot = frozenRef.current;
      if (!snapshot) {
        setHoldoutError(new ApiError('validation', 'Plan your first four weeks before testing the last two.'));
        return null;
      }
      const reqId = ++holdoutReqIdRef.current;
      holdoutAbortRef.current?.abort();
      holdoutAbortRef.current = null;
      setHoldoutError(null);
      setWeekendEvaluation(null);
      setWeekendError(null);

      let payload;
      try {
        payload = buildScoreRequestPayload(weeks2, snapshot.response.original, snapshot.response.revised);
      } catch (err) {
        setHoldoutError(toApiError(err, 'The test weeks were not valid.'));
        return null;
      }

      if (apiState.status === 'offline' && fixtureMode) {
        if (!matchesContractHoldout(weeks2, snapshot)) {
          setHoldoutError(
            new ApiError(
              'validation',
              'Preview mode works only with the sample student weeks. Connect the local planner to test your own schedule.'
            )
          );
          return null;
        }
        snapshotSeqRef.current += 1;
        const evaluation: ScoreEvaluationSnapshot = {
          id: snapshotSeqRef.current,
          evaluatedAt: new Date().toISOString(),
          source: 'fixture',
          serverMode: 'fixture',
          request: payload,
          response: CONTRACT_SCORE_RESPONSE,
        };
        setHoldoutEvaluation(evaluation);
        evidenceRef.current?.({
          endpoint: 'POST /api/score',
          source: 'fixture',
          summary: 'Preview data: 2 unseen weeks with both frozen plans. Original 5/10, revised 9/10 sessions fit.',
        });
        return evaluation;
      }

      if (apiState.status !== 'live') {
        setHoldoutError(new ApiError('network', 'The planner is offline. Start the local server, then try again.'));
        return null;
      }

      const controller = new AbortController();
      holdoutAbortRef.current = controller;
      setHoldoutLoading(true);
      try {
        const response = await requestScore(payload, controller.signal);
        if (holdoutReqIdRef.current !== reqId) return null;
        snapshotSeqRef.current += 1;
        const evaluation: ScoreEvaluationSnapshot = {
          id: snapshotSeqRef.current,
          evaluatedAt: new Date().toISOString(),
          source: 'live',
          serverMode: apiState.mode,
          request: payload,
          response,
        };
        setHoldoutEvaluation(evaluation);
        evidenceRef.current?.({
          endpoint: 'POST /api/score',
          source: 'live',
          summary: `2 unseen weeks + 2 frozen plans. Original fits ${response.original.sessions_that_fit}/${response.original.sessions_planned}, revised fits ${response.revised.sessions_that_fit}/${response.revised.sessions_planned}.`,
        });
        return evaluation;
      } catch (err) {
        if (holdoutReqIdRef.current !== reqId) return null;
        setHoldoutError(toApiError(err, 'The scoring request failed. Please try again.'));
        return null;
      } finally {
        if (holdoutReqIdRef.current === reqId) {
          setHoldoutLoading(false);
          holdoutAbortRef.current = null;
        }
      }
    },
    [apiState, fixtureMode, matchesContractHoldout]
  );

  const runWeekend = useCallback(async (): Promise<ScoreEvaluationSnapshot | null> => {
    const snapshot = frozenRef.current;
    if (!snapshot) return null;
    const reqId = ++weekendReqIdRef.current;
    weekendAbortRef.current?.abort();
    weekendAbortRef.current = null;
    setWeekendError(null);

    let payload;
    try {
      payload = buildScoreRequestPayload(
        CONTRACT_WEEKEND_REQUEST.weeks,
        snapshot.response.original,
        snapshot.response.revised
      );
    } catch (err) {
      setWeekendError(toApiError(err, 'The weekend scenario could not be prepared.'));
      return null;
    }

    if (apiState.status === 'offline' && fixtureMode) {
      const matches =
        plansEqual(snapshot.response.original, CONTRACT_WEEKEND_REQUEST.original) &&
        plansEqual(snapshot.response.revised, CONTRACT_WEEKEND_REQUEST.revised);
      if (!matches) {
        setWeekendError(
          new ApiError(
            'validation',
            'Preview mode works only with the sample student plans. Connect the local planner to try this scenario.'
          )
        );
        return null;
      }
      snapshotSeqRef.current += 1;
      const evaluation: ScoreEvaluationSnapshot = {
        id: snapshotSeqRef.current,
        evaluatedAt: new Date().toISOString(),
        source: 'fixture',
        serverMode: 'fixture',
        request: payload,
        response: CONTRACT_WEEKEND_RESPONSE,
      };
      setWeekendEvaluation(evaluation);
      evidenceRef.current?.({
        endpoint: 'POST /api/score',
        source: 'fixture',
        summary: 'Preview data: weekend-busy scenario. Original 10/10, revised 6/10 sessions fit.',
      });
      return evaluation;
    }

    if (apiState.status !== 'live') {
      setWeekendError(new ApiError('network', 'The planner is offline. Start the local server, then try again.'));
      return null;
    }

    const controller = new AbortController();
    weekendAbortRef.current = controller;
    setWeekendLoading(true);
    try {
      const response = await requestScore(payload, controller.signal);
      if (weekendReqIdRef.current !== reqId) return null;
      snapshotSeqRef.current += 1;
      const evaluation: ScoreEvaluationSnapshot = {
        id: snapshotSeqRef.current,
        evaluatedAt: new Date().toISOString(),
        source: 'live',
        serverMode: apiState.mode,
        request: payload,
        response,
      };
      setWeekendEvaluation(evaluation);
      evidenceRef.current?.({
        endpoint: 'POST /api/score',
        source: 'live',
        summary: `Weekend-busy scenario with the same frozen plans. Original fits ${response.original.sessions_that_fit}/${response.original.sessions_planned}, revised fits ${response.revised.sessions_that_fit}/${response.revised.sessions_planned}.`,
      });
      return evaluation;
    } catch (err) {
      if (weekendReqIdRef.current !== reqId) return null;
      setWeekendError(toApiError(err, 'The weekend scenario failed. Please try again.'));
      return null;
    } finally {
      if (weekendReqIdRef.current === reqId) {
        setWeekendLoading(false);
        weekendAbortRef.current = null;
      }
    }
  }, [apiState, fixtureMode]);

  return {
    frozenPlan,
    holdoutEvaluation,
    weekendEvaluation,
    planLoading,
    planError,
    holdoutLoading,
    holdoutError,
    weekendLoading,
    weekendError,
    runPlan,
    cancelPlan,
    runHoldout,
    runWeekend,
    resetPlan,
    resetHoldout,
    clearWeekend,
  };
}
