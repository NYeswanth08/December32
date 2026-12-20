import type {
  HealthResponse,
  PlanRequestPayload,
  PlanResponsePayload,
  ScoreRequestPayload,
  ScoreResponsePayload,
  ServerMode,
  SlotLabel,
} from '../types/contract';
import {
  sortSlotsCanonically,
  validateFiveDayPlan,
  validatePlanResponse,
  validateScoreResponse,
  validateUniqueSlotList,
} from './slots';

export type ApiErrorKind =
  | 'network'
  | 'timeout'
  | 'aborted'
  | 'validation'
  | 'server'
  | 'invalid_response';

export class ApiError extends Error {
  readonly kind: ApiErrorKind;
  readonly status?: number;

  constructor(kind: ApiErrorKind, message: string, status?: number) {
    super(message);
    this.name = 'ApiError';
    this.kind = kind;
    this.status = status;
  }
}

const VALID_MODES = new Set<ServerMode>(['local', 'sam', 'lambda']);
const DEFAULT_TIMEOUT_MS = 15000;

/** Strictly construct the outgoing /api/plan payload containing ONLY 4 weeks of anonymous slot labels. */
export function buildPlanRequestPayload(weeks1to4: readonly (readonly SlotLabel[])[]): PlanRequestPayload {
  if (weeks1to4.length !== 4) {
    throw new ApiError('validation', 'Planning requires exactly 4 weeks of availability.');
  }
  const normalized = weeks1to4.map((w) => {
    if (!validateUniqueSlotList(w, 14)) {
      throw new ApiError('validation', 'Each planning week must have 0 to 14 unique valid slot labels.');
    }
    return sortSlotsCanonically(w);
  });
  return {
    weeks: [normalized[0], normalized[1], normalized[2], normalized[3]],
  };
}

/** Strictly construct the outgoing /api/score payload containing ONLY 2 weeks and the two frozen plans. */
export function buildScoreRequestPayload(
  weeks5to6: readonly (readonly SlotLabel[])[],
  original: readonly SlotLabel[],
  revised: readonly SlotLabel[]
): ScoreRequestPayload {
  if (weeks5to6.length !== 2) {
    throw new ApiError('validation', 'Holdout evaluation requires exactly 2 weeks.');
  }
  const normalizedWeeks = weeks5to6.map((w) => {
    if (!validateUniqueSlotList(w, 14)) {
      throw new ApiError('validation', 'Each evaluation week must have 0 to 14 unique valid slot labels.');
    }
    return sortSlotsCanonically(w);
  });
  if (!validateFiveDayPlan(original) || !validateFiveDayPlan(revised)) {
    throw new ApiError('validation', 'Both plans must contain exactly 5 distinct valid day slots.');
  }
  return {
    weeks: [normalizedWeeks[0], normalizedWeeks[1]],
    original: sortSlotsCanonically(original),
    revised: sortSlotsCanonically(revised),
  };
}

async function fetchJson(
  url: string,
  init: RequestInit,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  externalSignal?: AbortSignal
): Promise<unknown> {
  const controller = new AbortController();
  let timedOut = false;

  const timer = window.setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  const onExternalAbort = () => controller.abort();
  if (externalSignal) {
    if (externalSignal.aborted) {
      window.clearTimeout(timer);
      throw new ApiError('aborted', 'Request was cancelled before it finished.');
    }
    externalSignal.addEventListener('abort', onExternalAbort, { once: true });
  }

  try {
    const response = await fetch(url, {
      ...init,
      signal: controller.signal,
      headers: {
        Accept: 'application/json',
        ...(init.body ? { 'Content-Type': 'application/json' } : {}),
        ...(init.headers ?? {}),
      },
    });

    let body: unknown;
    try {
      body = await response.json();
    } catch {
      if (!response.ok) {
        throw new ApiError(
          response.status >= 400 && response.status < 500 ? 'validation' : 'server',
          `API returned HTTP ${response.status} without valid JSON.`,
          response.status
        );
      }
      throw new ApiError('invalid_response', 'API response was not valid JSON.', response.status);
    }

    if (!response.ok) {
      const serverMsg =
        body &&
        typeof body === 'object' &&
        typeof (body as Record<string, unknown>).error === 'string' &&
        ((body as Record<string, unknown>).error as string).trim()
          ? ((body as Record<string, unknown>).error as string).trim()
          : `Request failed with HTTP ${response.status}.`;
      const kind: ApiErrorKind =
        response.status === 400 || response.status === 422 ? 'validation' : 'server';
      throw new ApiError(kind, serverMsg, response.status);
    }

    return body;
  } catch (err) {
    if (err instanceof ApiError) throw err;
    if (err instanceof DOMException && err.name === 'AbortError') {
      if (timedOut) {
        throw new ApiError(
          'timeout',
          'The API took too long to respond. Your local schedule was preserved — retry when ready.'
        );
      }
      throw new ApiError('aborted', 'Request cancelled. Your local schedule was preserved.');
    }
    throw new ApiError(
      'network',
      'Unable to reach the local API on /api. Check that the backend server is running and retry.'
    );
  } finally {
    window.clearTimeout(timer);
    if (externalSignal) {
      externalSignal.removeEventListener('abort', onExternalAbort);
    }
  }
}

export async function checkHealth(
  signal?: AbortSignal,
  timeoutMs = 5000
): Promise<HealthResponse> {
  const data = await fetchJson('/api/health', { method: 'GET' }, timeoutMs, signal);
  if (!data || typeof data !== 'object') {
    throw new ApiError('invalid_response', 'Health endpoint returned invalid JSON.');
  }
  const obj = data as Record<string, unknown>;
  if (obj.ok !== true || typeof obj.mode !== 'string' || !VALID_MODES.has(obj.mode as ServerMode)) {
    throw new ApiError('invalid_response', 'Health endpoint returned an unexpected status payload.');
  }
  return { ok: true, mode: obj.mode as ServerMode };
}

export async function requestPlan(
  payload: PlanRequestPayload,
  signal?: AbortSignal,
  timeoutMs = DEFAULT_TIMEOUT_MS
): Promise<PlanResponsePayload> {
  // Enforce strict v1 payload shape right before transmission.
  const sanitized = buildPlanRequestPayload(payload.weeks);
  const data = await fetchJson(
    '/api/plan',
    { method: 'POST', body: JSON.stringify(sanitized) },
    timeoutMs,
    signal
  );
  if (!validatePlanResponse(data)) {
    throw new ApiError(
      'invalid_response',
      'Planner returned a response that does not match the v1 contract.'
    );
  }
  return data;
}

export async function requestScore(
  payload: ScoreRequestPayload,
  signal?: AbortSignal,
  timeoutMs = DEFAULT_TIMEOUT_MS
): Promise<ScoreResponsePayload> {
  // Enforce strict v1 payload shape right before transmission.
  const sanitized = buildScoreRequestPayload(payload.weeks, payload.original, payload.revised);
  const data = await fetchJson(
    '/api/score',
    { method: 'POST', body: JSON.stringify(sanitized) },
    timeoutMs,
    signal
  );
  if (!validateScoreResponse(data)) {
    throw new ApiError(
      'invalid_response',
      'Scoring endpoint returned a response that does not match the v1 contract.'
    );
  }
  return data;
}
