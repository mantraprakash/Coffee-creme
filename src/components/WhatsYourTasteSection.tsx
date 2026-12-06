import { Sparkles, Snowflake, Flame } from 'lucide-react';
import {
  matchSignatureBrew,
  type FlavorDirection,
  type SignatureBrewMatch,
  type TasteProfile,
} from '../data/coffeeData';
import { SensoryRadar } from './SensoryRadar';

interface WhatsYourTasteSectionProps {
  profile: TasteProfile;
  onChange: (next: TasteProfile) => void;
  onBrewMyCup: () => void;
}

const INTENSITY_LABELS = ['Delicate', 'Light', 'Balanced', 'Rich', 'Bold'];
const CREAM_LABELS = ['Black', 'Dash', 'Silky', 'Creamy', 'Cloud Foam'];

const FLAVOR_OPTIONS: Array<{
  id: FlavorDirection;
  title: string;
  notes: string;
}> = [
  { id: 'floral', title: 'Floral & Bright', notes: 'Jasmine · Citrus · Bergamot' },
  { id: 'chocolate', title: 'Cacao & Nut', notes: 'Dark Cocoa · Hazelnut · Velvety' },
  { id: 'caramel', title: 'Caramel & Sweet', notes: 'Brown Sugar · Fig · Almond' },
  { id: 'spiced', title: 'Spiced & Earthy', notes: 'Cardamom · Cedar · Molasses' },
];

export function WhatsYourTasteSection({
  profile,
  onChange,
  onBrewMyCup,
}: WhatsYourTasteSectionProps) {
  const match: SignatureBrewMatch = matchSignatureBrew(profile);

  return (
    <section id="taste" className="section section-taste">
      <div className="container split-layout split-right-content">
        {/* Left spacer where 3D custom cup morphs live */}
        <div className="stage-spacer" aria-hidden="true">
          <div className="stage-hud-badge stage-hud-taste">
            <span className="mono-label">CUSTOM PALATE SYNTHESIS</span>
            <strong>{match.title}</strong>
            <span className="mono-tag accent">{match.badge}</span>
          </div>
        </div>

        <div className="taste-panel">
          <div className="eyebrow-row">
            <span className="mono-tag">04 / PALATE CALIBRATION</span>
            <span className="mono-tag muted">LIVE CUP MORPH</span>
          </div>

          <h2 className="section-title">
            What&apos;s Your <span className="serif-italic">Taste?</span>
          </h2>
          <p className="section-lead">
            Dial in roast intensity, milk texture, and temperature. Watch the cup and crema calibrate to your signature brew.
          </p>

          <div className="taste-controls">
            {/* Intensity */}
            <div className="control-group">
              <div className="control-header">
                <span className="mono-label">01 · ROAST INTENSITY</span>
                <span className="control-value">{INTENSITY_LABELS[profile.intensity - 1]}</span>
              </div>
              <div className="pill-row cols-5">
                {[1, 2, 3, 4, 5].map((lvl) => (
                  <button
                    key={lvl}
                    type="button"
                    className={`pill-btn ${profile.intensity === lvl ? 'is-active' : ''}`}
                    onClick={() => onChange({ ...profile, intensity: lvl })}
                  >
                    {INTENSITY_LABELS[lvl - 1]}
                  </button>
                ))}
              </div>
            </div>

            {/* Creaminess */}
            <div className="control-group">
              <div className="control-header">
                <span className="mono-label">02 · CREAM &amp; MICROFOAM</span>
                <span className="control-value">{CREAM_LABELS[profile.creaminess]}</span>
              </div>
              <div className="pill-row cols-5">
                {[0, 1, 2, 3, 4].map((lvl) => (
                  <button
                    key={lvl}
                    type="button"
                    className={`pill-btn ${profile.creaminess === lvl ? 'is-active' : ''}`}
                    onClick={() => onChange({ ...profile, creaminess: lvl })}
                  >
                    {CREAM_LABELS[lvl]}
                  </button>
                ))}
              </div>
            </div>

            {/* Flavor notes */}
            <div className="control-group">
              <div className="control-header">
                <span className="mono-label">03 · AROMATIC DIRECTION</span>
                <span className="control-value">{profile.flavor.toUpperCase()}</span>
              </div>
              <div className="flavor-grid">
                {FLAVOR_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    className={`flavor-card ${profile.flavor === opt.id ? 'is-active' : ''}`}
                    onClick={() => onChange({ ...profile, flavor: opt.id })}
                  >
                    <strong>{opt.title}</strong>
                    <span>{opt.notes}</span>
                  </button>
                ))}
              </div>
            </div>

            {/* Temperature */}
            <div className="control-group">
              <div className="control-header">
                <span className="mono-label">04 · SERVING TEMPERATURE</span>
                <span className="control-value">
                  {profile.temp === 'hot' ? 'STEAMING HOT' : 'FLASH CHILLED'}
                </span>
              </div>
              <div className="pill-row cols-2">
                <button
                  type="button"
                  className={`pill-btn temp-btn ${profile.temp === 'hot' ? 'is-active' : ''}`}
                  onClick={() => onChange({ ...profile, temp: 'hot' })}
                >
                  <Flame size={15} />
                  Hot &amp; Steaming
                </button>
                <button
                  type="button"
                  className={`pill-btn temp-btn ${profile.temp === 'iced' ? 'is-active' : ''}`}
                  onClick={() => onChange({ ...profile, temp: 'iced' })}
                >
                  <Snowflake size={15} />
                  Chilled Over Ice
                </button>
              </div>
            </div>
          </div>

          {/* Signature Brew Output Card */}
          <div className="signature-card">
            <div className="signature-top">
              <div>
                <span className="mono-tag accent">YOUR SIGNATURE MATCH</span>
                <h3 className="signature-title">{match.title}</h3>
                <p className="signature-origin">{match.origin}</p>
              </div>
              <div className="signature-radar-mini">
                <SensoryRadar metrics={match.sensory} />
              </div>
            </div>

            <p className="signature-summary">{match.summary}</p>

            <div className="recipe-grid">
              <div className="recipe-cell">
                <span className="mono-label">DOSE</span>
                <strong>{match.recipe.dose}</strong>
              </div>
              <div className="recipe-cell">
                <span className="mono-label">YIELD</span>
                <strong>{match.recipe.yield}</strong>
              </div>
              <div className="recipe-cell">
                <span className="mono-label">TEMP</span>
                <strong>{match.recipe.temperature}</strong>
              </div>
              <div className="recipe-cell">
                <span className="mono-label">GRIND</span>
                <strong>{match.recipe.grind}</strong>
              </div>
            </div>

            <div className="signature-footer">
              <div className="notes-pills">
                {match.tastingNotes.map((note) => (
                  <span key={note} className="note-pill">
                    {note}
                  </span>
                ))}
              </div>
              <button type="button" className="btn-primary-coffee" onClick={onBrewMyCup}>
                <Sparkles size={15} />
                Brew My Cup
              </button>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
