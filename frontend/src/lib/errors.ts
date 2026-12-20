import { ApiError } from './api';

/** Turns API errors into short, human, actionable sentences. */
export function friendlyErrorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    switch (error.kind) {
      case 'network':
        return 'We could not reach the planner. Check that the local server is running, then try again.';
      case 'timeout':
        return 'The planner took too long to answer. Your inputs are safe here. Try again.';
      case 'aborted':
        return 'The request was cancelled. Your inputs are still here.';
      case 'invalid_response':
        return 'The planner sent an unexpected answer, so nothing was shown. Please try again.';
      default:
        return error.message || 'The planner could not finish that request. Please try again.';
    }
  }
  if (error instanceof Error && error.message) return error.message;
  return 'Something went wrong. Please try again.';
}
