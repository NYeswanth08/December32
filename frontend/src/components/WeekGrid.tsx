import type { DayCode, SlotLabel } from '../types/contract';
import {
  DAYS,
  DAY_FULL_NAMES,
  SLOTS_BY_DAY,
  formatSlotRange,
  getSlotStartTime,
} from '../lib/slots';
import { formatShortDate } from '../lib/timezone';

interface WeekGridProps {
  contextLabel: string;
  datesByDay: Record<DayCode, string>;
  busy?: readonly SlotLabel[];
  study?: readonly SlotLabel[];
  conflicts?: readonly SlotLabel[];
  moved?: readonly SlotLabel[];
  editable?: boolean;
  compactTimes?: boolean;
  onToggle?: (slot: SlotLabel) => void;
}

type SlotState = 'free' | 'busy' | 'study' | 'conflict';

const STATE_LABEL: Record<SlotState, string> = {
  free: 'Free',
  busy: 'Busy',
  study: 'Study',
  conflict: 'Conflict',
};

export function WeekLegend({ editable = false }: { editable?: boolean }) {
  if (editable) {
    return (
      <div className="weekLegend" aria-label="Calendar legend">
        <span className="weekLegend__item">
          <i className="swatch swatch--free" aria-hidden="true" /> Free
        </span>
        <span className="weekLegend__item">
          <i className="swatch swatch--busy" aria-hidden="true" /> Busy
        </span>
      </div>
    );
  }
  return (
    <div className="weekLegend" aria-label="Calendar legend">
      <span className="weekLegend__item">
        <i className="swatch swatch--study" aria-hidden="true" /> Planned session
      </span>
      <span className="weekLegend__item">
        <i className="swatch swatch--busy" aria-hidden="true" /> Busy time
      </span>
      <span className="weekLegend__item">
        <i className="swatch swatch--conflict" aria-hidden="true" /> Collision
      </span>
      <span className="weekLegend__item">
        <i className="swatch swatch--free" aria-hidden="true" /> Free
      </span>
    </div>
  );
}

export function WeekGrid({
  contextLabel,
  datesByDay,
  busy = [],
  study = [],
  conflicts = [],
  moved = [],
  editable = false,
  compactTimes = false,
  onToggle,
}: WeekGridProps) {
  const busySet = new Set<string>(busy);
  const studySet = new Set<string>(study);
  const conflictSet = new Set<string>(conflicts);
  const movedSet = new Set<string>(moved);

  return (
    <div className="weekGrid" role="group" aria-label={`${contextLabel} calendar`}>
      {DAYS.map((day: DayCode) => (
        <div className="weekDay" key={day}>
          <div className="weekDay__head">
            <span className="weekDay__name">{day}</span>
            <span className="weekDay__date">{formatShortDate(datesByDay[day])}</span>
          </div>
          <div className="weekDay__slots">
            {SLOTS_BY_DAY[day].map((slot) => {
              const isBusy = busySet.has(slot);
              const isStudy = studySet.has(slot);
              const isConflict = conflictSet.has(slot) || (isBusy && isStudy && !editable);
              const state: SlotState = isConflict
                ? 'conflict'
                : editable
                  ? isBusy
                    ? 'busy'
                    : 'free'
                  : isStudy
                    ? 'study'
                    : isBusy
                      ? 'busy'
                      : 'free';
              const stateLabel = STATE_LABEL[state];
              const range = formatSlotRange(slot);
              const isMoved = movedSet.has(slot);
              const className = `slotCell slotCell--${state}${isMoved ? ' slotCell--moved' : ''}`;
              const aria = `${contextLabel}, ${DAY_FULL_NAMES[day]} ${range} — ${
                editable ? (isBusy ? 'busy' : 'free') : stateLabel.toLowerCase()
              }`;

              if (editable) {
                return (
                  <button
                    key={slot}
                    type="button"
                    className={className}
                    aria-pressed={isBusy}
                    aria-label={aria}
                    onClick={() => onToggle?.(slot)}
                  >
                    <span className="slotCell__time">
                      {compactTimes ? getSlotStartTime(slot) : range}
                    </span>
                    <span className="slotCell__state">{isBusy ? 'Busy' : 'Free'}</span>
                  </button>
                );
              }

              return (
                <div key={slot} className={className} aria-label={aria}>
                  <span className="slotCell__time">
                    {compactTimes ? getSlotStartTime(slot) : range}
                  </span>
                  <span className="slotCell__state">
                    {state === 'free' ? '' : stateLabel}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}

interface PlanStripProps {
  slots: readonly SlotLabel[];
  showTimes?: boolean;
}

/** Compact read-only weekly shape used on the goal screen. */
export function PlanStrip({ slots, showTimes = true }: PlanStripProps) {
  const slotSet = new Set<string>(slots);
  return (
    <div className="planStrip" role="img" aria-label={`Weekly plan: ${[...slots].join(', ')}`}>
      {DAYS.map((day) => (
        <div className="planStrip__day" key={day}>
          <span className="planStrip__name">{day}</span>
          <div className="planStrip__cells">
            {SLOTS_BY_DAY[day].map((slot) => {
              const active = slotSet.has(slot);
              return (
                <span
                  key={slot}
                  className={`planStrip__cell${active ? ' is-active' : ''}`}
                >
                  {showTimes && active ? getSlotStartTime(slot) : ''}
                </span>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}
