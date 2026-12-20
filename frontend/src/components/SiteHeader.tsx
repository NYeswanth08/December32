import { Pause, Play } from 'lucide-react';

interface SiteHeaderProps {
  view: 'landing' | 'student' | 'personal';
  motionPaused: boolean;
  reducedMotion: boolean;
  onHome: () => void;
  onHowItWorks: () => void;
  onUnderTheHood: () => void;
  onToggleMotion: () => void;
}

function BrandMark() {
  return (
    <svg
      className="brandLogo"
      viewBox="0 0 34 34"
      width="34"
      height="34"
      aria-hidden="true"
      focusable="false"
    >
      <rect x="3" y="7" width="28" height="24" rx="6" fill="#F4FAFF" />
      <path d="M3 13a6 6 0 0 1 6-6h16a6 6 0 0 1 6 6v2H3v-2Z" fill="#FF705B" />
      <rect x="9" y="3" width="3" height="7" rx="1.5" fill="#A7E8FF" />
      <rect x="22" y="3" width="3" height="7" rx="1.5" fill="#A7E8FF" />
      <path
        d="M29 6.5c2.4 1 3.4 3.2 3 5.6"
        stroke="#65EAD0"
        strokeWidth="1.8"
        strokeLinecap="round"
        fill="none"
      />
      <text
        x="17"
        y="26.2"
        textAnchor="middle"
        fontFamily="Manrope, sans-serif"
        fontWeight="800"
        fontSize="12"
        fill="#071426"
      >
        32
      </text>
    </svg>
  );
}

export function SiteHeader({
  view,
  motionPaused,
  reducedMotion,
  onHome,
  onHowItWorks,
  onUnderTheHood,
  onToggleMotion,
}: SiteHeaderProps) {
  const onLanding = view === 'landing';

  return (
    <header className="siteHeader">
      <div className="siteHeader__inner">
        <button type="button" className="brand" onClick={onHome} aria-label="December 32 home">
          <BrandMark />
          <span className="brand__word">
            December <span className="brand__day">32</span>
          </span>
        </button>

        <nav className="siteNav" aria-label="Main navigation">
          {!onLanding && (
            <button type="button" className="siteNav__link" onClick={onHome}>
              Home
            </button>
          )}
          <button type="button" className="siteNav__link" onClick={onHowItWorks}>
            How it works
          </button>
          <button type="button" className="siteNav__link siteNav__link--optional" onClick={onUnderTheHood}>
            Under the hood
          </button>
          <button
            type="button"
            className="motionToggle"
            onClick={onToggleMotion}
            aria-pressed={motionPaused}
            aria-label={reducedMotion ? 'Motion reduced' : motionPaused ? 'Play decorative motion' : 'Pause decorative motion'}
            disabled={reducedMotion}
            title={
              reducedMotion
                ? 'Your device asks for reduced motion, so decorative motion is off.'
                : motionPaused
                  ? 'Play decorative motion'
                  : 'Pause decorative motion'
            }
          >
            {motionPaused || reducedMotion ? (
              <Play size={14} aria-hidden="true" />
            ) : (
              <Pause size={14} aria-hidden="true" />
            )}
            <span>{reducedMotion ? 'Motion reduced' : motionPaused ? 'Play motion' : 'Pause motion'}</span>
          </button>
        </nav>
      </div>
    </header>
  );
}
