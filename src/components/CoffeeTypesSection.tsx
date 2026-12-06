import { COFFEE_TYPES, type CoffeeType } from '../data/coffeeData';
import { SensoryRadar } from './SensoryRadar';

interface CoffeeTypesSectionProps {
  selectedId: CoffeeType['id'];
  onSelect: (coffee: CoffeeType) => void;
  onTriggerPour: () => void;
}

export function CoffeeTypesSection({
  selectedId,
  onSelect,
  onTriggerPour,
}: CoffeeTypesSectionProps) {
  const active = COFFEE_TYPES.find((c) => c.id === selectedId) ?? COFFEE_TYPES[0];

  return (
    <section id="types" className="section section-types">
      <div className="container split-layout split-left-content">
        <div className="types-panel">
          <div className="eyebrow-row">
            <span className="mono-tag">03 / ARCHITECTURES OF BREW</span>
            <span className="mono-tag muted">INTERACTIVE 3D SPEC</span>
          </div>

          <h2 className="section-title">
            Five Disciplines of <span className="serif-italic">Extraction</span>
          </h2>
          <p className="section-lead">
            Select a style to reshape the cup, liquid density, and microfoam dome in real time.
          </p>

          <div className="type-tabs" role="tablist" aria-label="Coffee types">
            {COFFEE_TYPES.map((coffee, index) => {
              const isSelected = coffee.id === active.id;
              return (
                <button
                  key={coffee.id}
                  role="tab"
                  aria-selected={isSelected}
                  className={`type-tab ${isSelected ? 'is-active' : ''}`}
                  onClick={() => onSelect(coffee)}
                >
                  <span className="tab-num">0{index + 1}</span>
                  <span className="tab-name">{coffee.name.replace('Single-Origin ', '').replace('Atelier ', '').replace('Micro-Silk ', '').replace('Velvet ', '').replace('V60 Amber ', '')}</span>
                </button>
              );
            })}
          </div>

          <div className="type-card">
            <div className="type-card-header">
              <div>
                <div className="mono-tag accent">{active.code}</div>
                <h3 className="type-card-title">{active.name}</h3>
                <p className="type-card-origin">{active.origin}</p>
              </div>
              <button type="button" className="btn-pour-mini" onClick={onTriggerPour}>
                Pour Shot
              </button>
            </div>

            <p className="type-card-desc">{active.description}</p>

            {/* Layer composition bar */}
            <div className="composition-block">
              <div className="composition-header">
                <span className="mono-label">CUP COMPOSITION</span>
                <span className="mono-label">{active.volume} · {active.ratio}</span>
              </div>
              <div className="composition-bar">
                {active.layers.espresso > 0 && (
                  <div
                    className="comp-seg comp-espresso"
                    style={{ width: `${active.layers.espresso}%` }}
                    title={`Espresso ${active.layers.espresso}%`}
                  />
                )}
                {active.layers.water > 0 && (
                  <div
                    className="comp-seg comp-water"
                    style={{ width: `${active.layers.water}%` }}
                    title={`Filtered Coffee ${active.layers.water}%`}
                  />
                )}
                {active.layers.milk > 0 && (
                  <div
                    className="comp-seg comp-milk"
                    style={{ width: `${active.layers.milk}%` }}
                    title={`Steamed Milk ${active.layers.milk}%`}
                  />
                )}
                {active.layers.foam > 0 && (
                  <div
                    className="comp-seg comp-foam"
                    style={{ width: `${active.layers.foam}%` }}
                    title={`Crema / Foam ${active.layers.foam}%`}
                  />
                )}
              </div>
              <div className="composition-legend">
                {active.layers.espresso > 0 && (
                  <span><i className="dot dot-espresso" /> Espresso {active.layers.espresso}%</span>
                )}
                {active.layers.water > 0 && (
                  <span><i className="dot dot-water" /> Filter Brew {active.layers.water}%</span>
                )}
                {active.layers.milk > 0 && (
                  <span><i className="dot dot-milk" /> Steamed Cream {active.layers.milk}%</span>
                )}
                {active.layers.foam > 0 && (
                  <span><i className="dot dot-foam" /> Microfoam {active.layers.foam}%</span>
                )}
              </div>
            </div>

            <div className="type-bottom-grid">
              <div className="spec-mini-grid">
                <div className="spec-cell">
                  <span className="mono-label">TEMP</span>
                  <strong>{active.temp}</strong>
                </div>
                <div className="spec-cell">
                  <span className="mono-label">TIME</span>
                  <strong>{active.extractionTime}</strong>
                </div>
                <div className="spec-cell">
                  <span className="mono-label">ROAST</span>
                  <strong>{active.roast.split('·')[0]}</strong>
                </div>
                <div className="spec-cell">
                  <span className="mono-label">CAFFEINE</span>
                  <strong>{active.caffeineMg} mg</strong>
                </div>

                <div className="notes-wrap">
                  <span className="mono-label">TASTING NOTES</span>
                  <div className="notes-pills">
                    {active.notes.map((note) => (
                      <span key={note} className="note-pill">
                        {note}
                      </span>
                    ))}
                  </div>
                </div>
              </div>

              <div className="radar-box">
                <SensoryRadar metrics={active.sensory} />
              </div>
            </div>
          </div>
        </div>

        {/* Spacer column where the 3D cup sits visually on desktop */}
        <div className="stage-spacer" aria-hidden="true">
          <div className="stage-hud-badge">
            <span className="mono-label">LIVE VESSEL PREVIEW</span>
            <strong>{active.name}</strong>
            <span className="mono-tag muted">DRAG CURSOR TO ORBIT</span>
          </div>
        </div>
      </div>
    </section>
  );
}
