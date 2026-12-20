import { AlertTriangle, RefreshCw } from 'lucide-react';
import { friendlyErrorMessage } from '../lib/errors';

interface ErrorNoticeProps {
  title: string;
  error: unknown;
  onRetry?: () => void;
  retryLabel?: string;
  testId?: string;
}

export function ErrorNotice({
  title,
  error,
  onRetry,
  retryLabel = 'Try again',
  testId,
}: ErrorNoticeProps) {
  return (
    <div className="errorNotice" role="alert" data-testid={testId}>
      <AlertTriangle size={20} aria-hidden="true" />
      <div className="errorNotice__body">
        <strong>{title}</strong>
        <p>{friendlyErrorMessage(error)}</p>
      </div>
      {onRetry && (
        <button type="button" className="btn btn--small btn--coral" onClick={onRetry}>
          <RefreshCw size={14} aria-hidden="true" />
          {retryLabel}
        </button>
      )}
    </div>
  );
}
