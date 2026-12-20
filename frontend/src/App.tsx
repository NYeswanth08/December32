import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import { ApiError, checkHealth } from './lib/api';
import { usePrefersReducedMotion } from './hooks/usePrefersReducedMotion';
import type { EvidenceEntry } from './hooks/useExperiment';
import type { ApiConnectionState } from './types/contract';
import { SiteHeader } from './components/SiteHeader';
import { Landing } from './components/Landing';
import { StudentJourney } from './components/StudentJourney';
import { PersonalJourney } from './components/PersonalJourney';

type View = 'landing' | 'student' | 'personal';

function scrollToSection(id: string) {
  if (typeof document === 'undefined') return;
  const el = document.getElementById(id);
  if (el && typeof el.scrollIntoView === 'function') {
    try {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } catch {
      // Ignore environments without scrolling.
    }
  }
}

export default function App() {
  const reducedMotion = usePrefersReducedMotion();
  const [view, setView] = useState<View>('landing');
  const [viewDirection, setViewDirection] = useState<'forward' | 'back'>('forward');
  const [apiState, setApiState] = useState<ApiConnectionState>({ status: 'checking' });
  const [fixtureMode, setFixtureMode] = useState(false);
  const [motionPaused, setMotionPaused] = useState(false);
  const [evidence, setEvidence] = useState<EvidenceEntry[]>([]);

  const runHealthCheck = useCallback(async () => {
    setApiState({ status: 'checking' });
    try {
      const health = await checkHealth();
      setApiState({
        status: 'live',
        mode: health.mode,
        checkedAt: new Date().toISOString(),
      });
      setFixtureMode(false);
    } catch (err) {
      const message =
        err instanceof ApiError ? err.message : 'We could not reach the planner.';
      setApiState({
        status: 'offline',
        error: message,
        checkedAt: new Date().toISOString(),
      });
    }
  }, []);

  useEffect(() => {
    void runHealthCheck();
  }, [runHealthCheck]);

  const recordEvidence = useCallback((entry: EvidenceEntry) => {
    setEvidence((prev) => [entry, ...prev].slice(0, 8));
  }, []);

  const goHome = useCallback(() => {
    setViewDirection('back');
    setView('landing');
    if (typeof window !== 'undefined') {
      try {
        window.scrollTo(0, 0);
      } catch {
        // Ignore.
      }
    }
  }, []);

  const goLandingSection = useCallback(
    (id: string) => {
      if (view !== 'landing') {
        setViewDirection('back');
        setView('landing');
        window.setTimeout(() => scrollToSection(id), 60);
      } else {
        scrollToSection(id);
      }
    },
    [view]
  );

  const openStudent = useCallback(() => {
    setViewDirection('forward');
    setView('student');
    if (typeof window !== 'undefined') {
      try {
        window.scrollTo(0, 0);
      } catch {
        // Ignore.
      }
    }
  }, []);

  const openPersonal = useCallback(() => {
    setViewDirection('forward');
    setView('personal');
    if (typeof window !== 'undefined') {
      try {
        window.scrollTo(0, 0);
      } catch {
        // Ignore.
      }
    }
  }, []);

  return (
    <div
      id="top"
      className={`app app--${view}${motionPaused || reducedMotion ? ' motion-paused' : ''}`}
    >
      <a href="#main-content" className="skipLink">
        Skip to main content
      </a>

      <SiteHeader
        view={view}
        motionPaused={motionPaused || reducedMotion}
        reducedMotion={reducedMotion}
        onHome={goHome}
        onHowItWorks={() => goLandingSection('how-it-works')}
        onUnderTheHood={() => goLandingSection('under-the-hood')}
        onToggleMotion={() => setMotionPaused((value) => !value)}
      />

      {apiState.status === 'offline' && (
        <div className="offlineBanner" role="region" aria-label="Planner connection notice" data-testid="offline-banner">
          <div className="offlineBanner__inner">
            <div className="offlineBanner__text">
              <AlertTriangle size={18} aria-hidden="true" />
              {fixtureMode ? (
                <span>
                  <strong>Preview mode is on.</strong> Only the sample student story works right
                  now. Custom schedules need the local planner.
                </span>
              ) : (
                <span>
                  <strong>The local planner is offline.</strong> You can retry, or preview the
                  sample student story with saved example data.
                </span>
              )}
            </div>
            <div className="offlineBanner__actions">
              <button
                type="button"
                className="btn btn--small btn--ghost"
                onClick={() => void runHealthCheck()}
                data-testid="retry-health-btn"
              >
                <RefreshCw size={14} aria-hidden="true" /> Retry connection
              </button>
              {!fixtureMode && (
                <button
                  type="button"
                  className="btn btn--small btn--primary"
                  onClick={() => setFixtureMode(true)}
                  data-testid="open-preview-btn"
                >
                  Open preview mode
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      <div className="viewStage" key={view} data-direction={viewDirection}>
        {view === 'landing' && (
          <Landing
            apiState={apiState}
            fixtureMode={fixtureMode}
            evidence={evidence}
            paused={motionPaused}
            reducedMotion={reducedMotion}
            onTryStudent={openStudent}
            onUsePersonal={openPersonal}
          />
        )}

        {view === 'student' && (
          <StudentJourney
            apiState={apiState}
            fixtureMode={fixtureMode}
            reducedMotion={reducedMotion}
            onEvidence={recordEvidence}
            onExit={goHome}
            onTryPersonal={openPersonal}
          />
        )}

        {view === 'personal' && (
          <PersonalJourney
            apiState={apiState}
            fixtureMode={fixtureMode}
            reducedMotion={reducedMotion}
            onEvidence={recordEvidence}
            onExit={goHome}
            onTryStudent={openStudent}
          />
        )}
      </div>

      {view !== 'landing' && (
        <footer className="journeyFooter">
          <p>
            <strong>December 32</strong> — Test your New Year&apos;s resolution before life tests
            it. Calendar files stay in your browser. Measures calendar fit only.
          </p>
        </footer>
      )}
    </div>
  );
}
