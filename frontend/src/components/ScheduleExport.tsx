import { useMemo, useState } from 'react';
import { Download, FileText } from 'lucide-react';
import type { SlotLabel, WeekDateInfo } from '../types/contract';
import { generatePlanIcs } from '../lib/ics';

interface ScheduleExportProps {
  originalPlan: readonly SlotLabel[];
  revisedPlan: readonly SlotLabel[];
  startMondayISO: string;
  timeZone: string;
  weekInfos: readonly WeekDateInfo[];
}

function downloadIcs(filename: string, content: string) {
  const blob = new Blob([content], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export function ScheduleExport({
  originalPlan,
  revisedPlan,
  startMondayISO,
  timeZone,
  weekInfos,
}: ScheduleExportProps) {
  const [previewOpen, setPreviewOpen] = useState(false);

  const revisedIcs = useMemo(
    () =>
      generatePlanIcs({
        planName: 'Revised',
        slots: revisedPlan,
        startMondayISO,
        timeZone,
        weekInfos,
      }),
    [revisedPlan, startMondayISO, timeZone, weekInfos]
  );

  const originalIcs = useMemo(
    () =>
      generatePlanIcs({
        planName: 'Original',
        slots: originalPlan,
        startMondayISO,
        timeZone,
        weekInfos,
      }),
    [originalPlan, startMondayISO, timeZone, weekInfos]
  );

  return (
    <section className="exportBlock" aria-labelledby="export-title">
      <div className="exportBlock__head">
        <div>
          <span className="eyebrow">Take it with you</span>
          <h3 id="export-title">Save your schedule</h3>
          <p>
            Download a calendar file with 30 one-hour sessions across the six weeks. It imports
            into most calendar apps and never writes to your calendar directly.
          </p>
        </div>
      </div>
      <div className="exportBlock__actions">
        <button
          type="button"
          className="btn btn--primary btn--small"
          data-testid="download-ics-btn"
          onClick={() => downloadIcs('december32-revised-plan.ics', revisedIcs)}
        >
          <Download size={16} aria-hidden="true" /> Download schedule
        </button>
        <button
          type="button"
          className="btn btn--ghost btn--small"
          data-testid="download-original-ics-btn"
          onClick={() => downloadIcs('december32-original-plan.ics', originalIcs)}
        >
          <Download size={16} aria-hidden="true" /> Download original
        </button>
      </div>
      <details
        className="techDetails"
        data-testid="ics-details"
        onToggle={(event) => setPreviewOpen(event.currentTarget.open)}
      >
        <summary>
          <FileText size={15} aria-hidden="true" /> Preview the calendar file (technical details)
        </summary>
        {previewOpen && (
          <pre className="icsPreview" data-testid="ics-preview">
            {revisedIcs}
          </pre>
        )}
      </details>
    </section>
  );
}
