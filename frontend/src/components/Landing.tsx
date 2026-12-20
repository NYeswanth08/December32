import {
  ArrowRight,
  CalendarDays,
  Clock,
  Lock,
  ShieldCheck,
  Target,
} from 'lucide-react';
import type { EvidenceEntry } from '../hooks/useExperiment';
import { useReveal } from '../hooks/useReveal';
import type { ApiConnectionState } from '../types/contract';
import { DeskCalendar } from './DeskCalendar';
import { SceneBackground } from './SceneBackground';
import { UnderTheHood } from './UnderTheHood';

interface LandingProps {
  apiState: ApiConnectionState;
  fixtureMode: boolean;
  evidence: readonly EvidenceEntry[];
  paused: boolean;
  reducedMotion: boolean;
  onTryStudent: () => void;
  onUsePersonal: () => void;
}

export function Landing({
  apiState,
  fixtureMode,
  evidence,
  paused,
  reducedMotion,
  onTryStudent,
  onUsePersonal,
}: LandingProps) {
  const frozen = paused || reducedMotion;
  const howHead = useReveal<HTMLDivElement>(reducedMotion);
  const steps = useReveal<HTMLOListElement>(reducedMotion);
  const howNote = useReveal<HTMLDivElement>(reducedMotion);

  return (
    <div className="landing">
      <section className="hero" aria-labelledby="hero-title">
        <SceneBackground paused={paused} reducedMotion={reducedMotion} />
        <div className="hero__inner">
          <div className="hero__copy">
            <p className="hero__eyebrow revealItem" style={{ ['--reveal-delay' as string]: '80ms' }}>
              <span className="hero__eyebrowDot" aria-hidden="true" />
              An extra day before the new year
            </p>
            <h1
              id="hero-title"
              className="hero__title revealItem"
              style={{ ['--reveal-delay' as string]: '160ms' }}
            >
              Will your goal <em>fit your week?</em>
            </h1>
            <p className="hero__lead revealItem" style={{ ['--reveal-delay' as string]: '280ms' }}>
              Try your New Year&apos;s resolution against your real schedule. Find the conflicts
              before they find you.
            </p>
            <div
              className="hero__actions revealItem"
              style={{ ['--reveal-delay' as string]: '400ms' }}
            >
              <button type="button" className="btn btn--primary btn--lg" onClick={onTryStudent}>
                Try the student demo
                <ArrowRight size={18} aria-hidden="true" />
              </button>
              <button type="button" className="btn btn--ghost btn--lg" onClick={onUsePersonal}>
                <CalendarDays size={18} aria-hidden="true" />
                Use my schedule
              </button>
            </div>
            <p className="hero__note revealItem" style={{ ['--reveal-delay' as string]: '520ms' }}>
              <Lock size={14} aria-hidden="true" />
              No account. Your calendar stays in your browser.
            </p>
          </div>

          <div className="hero__visual">
            <DeskCalendar paused={paused} reducedMotion={reducedMotion} />
          </div>
        </div>
        <div className={`hero__scrollCue${frozen ? ' is-frozen' : ''}`} aria-hidden="true">
          <span>Scroll to see how it works</span>
          <span className="hero__scrollLine" />
        </div>
      </section>

      <section id="how-it-works" className="section how" aria-labelledby="how-title">
        <div className="section__inner">
          <div
            ref={howHead.ref}
            className={`sectionHead revealBox${howHead.visible ? ' is-visible' : ''}`}
          >
            <span className="eyebrow">How it works</span>
            <h2 id="how-title" className="sectionTitle">
              Four steps to a week that <em>actually fits.</em>
            </h2>
            <p className="sectionLead">
              December 32 is an imaginary extra day before the new year. Use it to rehearse your
              resolution, find the collisions, and try a better weekly routine before January 1.
            </p>
          </div>

          <ol
            ref={steps.ref}
            className={`stepsGrid stagger revealBox${steps.visible ? ' is-visible' : ''}`}
          >
            <li className="stepCard">
              <span className="stepCard__num">01</span>
              <span className="stepCard__icon">
                <Target size={20} aria-hidden="true" />
              </span>
              <h3>Name your goal</h3>
              <p>Pick a goal and confirm five one-hour sessions each week. That is 300 minutes.</p>
            </li>
            <li className="stepCard">
              <span className="stepCard__num">02</span>
              <span className="stepCard__icon">
                <CalendarDays size={20} aria-hidden="true" />
              </span>
              <h3>Mark busy time</h3>
              <p>
                Tap busy slots one week at a time, or import a calendar file. Event names stay on
                your device.
              </p>
            </li>
            <li className="stepCard">
              <span className="stepCard__num">03</span>
              <span className="stepCard__icon">
                <Clock size={20} aria-hidden="true" />
              </span>
              <h3>Find a better time</h3>
              <p>
                The planner checks 672 weekly arrangements across four weeks. Your five hours stay
                the same.
              </p>
            </li>
            <li className="stepCard">
              <span className="stepCard__num">04</span>
              <span className="stepCard__icon">
                <ShieldCheck size={20} aria-hidden="true" />
              </span>
              <h3>Test two unseen weeks</h3>
              <p>
                Freeze the new plan, then test both plans on two more weeks. See what fits and what
                does not.
              </p>
            </li>
          </ol>

          <div
            ref={howNote.ref}
            className={`how__note revealBox${howNote.visible ? ' is-visible' : ''}`}
          >
            <ShieldCheck size={18} aria-hidden="true" />
            <p>
              <strong>An honest promise:</strong> December 32 measures calendar fit only. A free
              slot does not guarantee motivation or a finished habit.
            </p>
          </div>

        </div>
      </section>

      <UnderTheHood
        apiState={apiState}
        fixtureMode={fixtureMode}
        evidence={evidence}
        reducedMotion={reducedMotion}
      />

      <footer className="siteFooter">
        <div className="siteFooter__inner">
          <div className="siteFooter__brand">
            <strong>December 32</strong>
            <p>Test your New Year&apos;s resolution before life tests it.</p>
          </div>
          <div className="siteFooter__col">
            <span>Explore</span>
            <a href="#how-it-works">How it works</a>
            <a href="#under-the-hood">Under the hood</a>
          </div>
          <div className="siteFooter__col siteFooter__col--wide">
            <span>Privacy</span>
            <p>
              Calendar files and goal text stay in your browser. We send only anonymous busy time
              slots. December 32 checks calendar fit only, not habit success.
            </p>
          </div>
        </div>
        <div className="siteFooter__base">
          <p>
            Typefaces: Manrope and Instrument Serif (SIL Open Font License). Calendar parsing by
            <code> ical.js</code> (MPL-2.0).
          </p>
        </div>
      </footer>
    </div>
  );
}
