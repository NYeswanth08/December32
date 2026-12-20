import { AlertTriangle, Lock, RefreshCw, Server, ShieldCheck } from 'lucide-react';
import type { EvidenceEntry } from '../hooks/useExperiment';
import { useReveal } from '../hooks/useReveal';
import type { ApiConnectionState } from '../types/contract';

interface UnderTheHoodProps {
  apiState: ApiConnectionState;
  fixtureMode: boolean;
  evidence: readonly EvidenceEntry[];
  reducedMotion: boolean;
}

function runtimeLabel(apiState: ApiConnectionState, fixtureMode: boolean): string {
  if (apiState.status === 'live') return `Live ${apiState.mode} API connected`;
  if (apiState.status === 'checking') return 'Checking the planner connection…';
  return fixtureMode
    ? 'Offline preview mode — sample contract data only'
    : 'Planner offline — no live calculations';
}

export function UnderTheHood({
  apiState,
  fixtureMode,
  evidence,
  reducedMotion,
}: UnderTheHoodProps) {
  const live = apiState.status === 'live';
  const head = useReveal<HTMLDivElement>(reducedMotion);
  const flow = useReveal<HTMLDivElement>(reducedMotion);
  const grid = useReveal<HTMLDivElement>(reducedMotion);
  const details = useReveal<HTMLDivElement>(reducedMotion);

  return (
    <section id="under-the-hood" className="section hood" aria-labelledby="hood-title">
      <div className="section__inner">
        <div
          ref={head.ref}
          className={`sectionHead revealBox${head.visible ? ' is-visible' : ''}`}
        >
          <span className="eyebrow">For the curious</span>
          <h2 id="hood-title" className="sectionTitle">
            Under the <em>hood</em>
          </h2>
          <p className="sectionLead">
            The simple story above is backed by a small, deterministic planner. Here is exactly
            what happens to your time slots when you press a button.
          </p>
        </div>

        <div
          ref={flow.ref}
          className={`hoodFlow stagger revealBox${flow.visible ? ' is-visible' : ''}`}
          role="region"
          aria-label="Architecture: how data moves through December 32"
        >
          <div className="archNode" tabIndex={0}>
            <span className="archNode__tag">1 · Your browser</span>
            <strong>Goal &amp; calendar</strong>
            <p>Calendar files are parsed on your device. Event names stay in this tab.</p>
          </div>
          <div className="archArrow" aria-hidden="true">
            →
          </div>
          <div className="archNode" tabIndex={0}>
            <span className="archNode__tag">2 · POST /api/plan</span>
            <strong>Weeks 1–4 only</strong>
            <p>Sends four lists of busy time labels. No weeks 5–6, no titles, no notes.</p>
          </div>
          <div className="archArrow" aria-hidden="true">
            →
          </div>
          <div className="archNode" tabIndex={0}>
            <span className="archNode__tag">3 · Python engine</span>
            <strong>672 schedules checked</strong>
            <p>Each plan keeps five one-hour sessions. The best fit by the fixed ranking rule is revised.</p>
          </div>
          <div className="archArrow" aria-hidden="true">
            →
          </div>
          <div className="archNode" tabIndex={0}>
            <span className="archNode__tag">4 · Frozen plan</span>
            <strong>Both plans locked</strong>
            <p>The original and revised plans are saved on the page before the unseen weeks are opened.</p>
          </div>
          <div className="archArrow" aria-hidden="true">
            →
          </div>
          <div className="archNode" tabIndex={0}>
            <span className="archNode__tag">5 · POST /api/score</span>
            <strong>Weeks 5–6 test</strong>
            <p>The same two frozen plans are scored on the last two weeks. No re-planning happens here.</p>
          </div>
        </div>

        <div
          ref={grid.ref}
          className={`hoodGrid stagger revealBox${grid.visible ? ' is-visible' : ''}`}
        >
          <div className="hoodPanel">
            <h3>
              <Server size={18} aria-hidden="true" /> Runtime status
            </h3>
            <p className="runtimeStatus" data-testid="runtime-status">
              <span className={`statusDot${live ? ' statusDot--live' : ''}`} aria-hidden="true" />
              {runtimeLabel(apiState, fixtureMode)}
            </p>
            {apiState.status === 'live' && (
              <p className="hoodMuted">
                The mode label comes from the server at <code>GET /api/health</code>. A local
                Python run reports <code>local</code>; it is not an AWS deployment.
              </p>
            )}
            {apiState.status === 'offline' && (
              <p className="hoodMuted">
                <AlertTriangle size={14} aria-hidden="true" /> {fixtureMode
                  ? 'Preview mode only works for the sample student weeks. Custom schedules always need the live planner.'
                  : 'Start the local planner to calculate real schedules.'}
              </p>
            )}
          </div>

          <div className="hoodPanel">
            <h3>
              <ShieldCheck size={18} aria-hidden="true" /> Privacy &amp; data flow
            </h3>
            <ul className="hoodList">
              <li>Goal words, calendar file text, event titles, locations, and categories never leave the browser.</li>
              <li>
                <code>POST /api/plan</code> receives only <code>{'{ weeks: [4 lists] }'}</code> of
                anonymous labels such as <code>Mon 19:00</code>.
              </li>
              <li>
                <code>POST /api/score</code> receives <code>{'{ weeks: [2 lists], original, revised }'}</code>.
              </li>
              <li>The backend is stateless. It stores nothing and asks for no account.</li>
            </ul>
          </div>

          <div className="hoodPanel">
            <h3>
              <Lock size={18} aria-hidden="true" /> Sanitised API evidence
            </h3>
            {evidence.length === 0 ? (
              <p className="hoodMuted">
                No planning or scoring call yet in this session. Run the student demo and the
                request summaries will appear here.
              </p>
            ) : (
              <ol className="evidenceList" data-testid="api-evidence">
                {evidence.slice(0, 6).map((entry, index) => (
                  <li key={`${entry.endpoint}-${index}`}>
                    <span className="evidenceTag">
                      {entry.source === 'fixture' ? 'preview' : live ? apiState.mode : 'offline'}
                    </span>
                    <span>
                      <strong>{entry.endpoint}</strong> — {entry.summary}
                    </span>
                  </li>
                ))}
              </ol>
            )}
            <p className="hoodMuted">
              Summaries contain counts only. No personal text or calendar contents are stored.
            </p>
          </div>
        </div>

        <div
          ref={details.ref}
          className={`hoodDetails stagger revealBox${details.visible ? ' is-visible' : ''}`}
        >
          <details>
            <summary>Why exactly 672 schedules?</summary>
            <div className="hoodDetailBody">
              <p>
                A weekly plan uses five different days out of seven. Each chosen day also picks one
                of two allowed one-hour starts: 19:00 or 20:00 on weekdays, 10:00 or 16:00 on
                weekends.
              </p>
              <p className="formula" aria-label="7 choose 5 times 2 to the power 5 equals 21 times 32 equals 672">
                C(7, 5) × 2⁵ = 21 × 32 = <strong>672</strong>
              </p>
              <p>Every candidate keeps the same five hours per week.</p>
            </div>
          </details>
          <details>
            <summary>How does the planner choose the revised plan?</summary>
            <div className="hoodDetailBody">
              <ol className="hoodOrdered">
                <li>Fewest total conflicts across planning weeks 1–4.</li>
                <li>Fewest conflicts in the single worst planning week.</li>
                <li>Fewest moves away from the original Monday–Friday 19:00 plan.</li>
                <li>Fewest later starts (20:00 on weekdays, 16:00 on weekends).</li>
                <li>A fixed, deterministic order breaks any remaining tie.</li>
              </ol>
              <p>No randomness, no hidden scoring, and no motivation estimate.</p>
            </div>
          </details>
          <details>
            <summary>Why are the last two weeks kept separate?</summary>
            <div className="hoodDetailBody">
              <p>
                The planner only sees the first four weeks. The original and revised plans are
                frozen before weeks 5–6 are sent to the scoring endpoint. That way a plan cannot
                peek at the test weeks and look better than it really is. The score endpoint never
                re-plans; it only counts which sessions fit.
              </p>
            </div>
          </details>
          <details>
            <summary>What does December 32 not measure?</summary>
            <div className="hoodDetailBody">
              <p>
                It measures calendar fit only. A free slot does not promise motivation, focus, or
                habit completion. The planner also uses fixed v1 rules: five one-hour sessions per
                week starting from a Monday–Friday 19:00 baseline.
              </p>
            </div>
          </details>
          <details>
            <summary>AWS integration status</summary>
            <div className="hoodDetailBody">
              <p>
                A Lambda adapter and AWS SAM template exist in the project. The SAM CLI and a
                container runtime were not available in this workspace, so local SAM and cloud
                deployment are <strong>not verified</strong>. No AWS resources were deployed.
                This site is running against the local Python API.
              </p>
            </div>
          </details>
        </div>

        <p className="hoodFootnote">
          <RefreshCw size={14} aria-hidden="true" /> Curious how the numbers are generated? The
          planner code is deterministic and uses only the Python standard library.
        </p>
      </div>
    </section>
  );
}
