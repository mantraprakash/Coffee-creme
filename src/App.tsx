import { useEffect, useRef, useState, useCallback } from 'react';
import Lenis from 'lenis';
import { ArrowDown, ArrowUp, Droplets } from 'lucide-react';
import { CoffeeScene } from './scene/CoffeeScene';
import {
  COFFEE_TYPES,
  EXTRACTION_SPECS,
  matchSignatureBrew,
  type CoffeeType,
  type TasteProfile,
} from './data/coffeeData';
import { CoffeeTypesSection } from './components/CoffeeTypesSection';
import { WhatsYourTasteSection } from './components/WhatsYourTasteSection';

type SectionId = 'hero' | 'anatomy' | 'types' | 'taste';

const SECTIONS: Array<{ id: SectionId; num: string; label: string }> = [
  { id: 'hero', num: '01', label: 'POUR' },
  { id: 'anatomy', num: '02', label: 'ANATOMY' },
  { id: 'types', num: '03', label: 'BREWS' },
  { id: 'taste', num: '04', label: 'TASTE' },
];

export function App() {
  const canvasHostRef = useRef<HTMLDivElement | null>(null);
  const sceneRef = useRef<CoffeeScene | null>(null);
  const lenisRef = useRef<Lenis | null>(null);

  const [selectedCoffee, setSelectedCoffee] = useState<CoffeeType>(COFFEE_TYPES[0]);
  const [tasteProfile, setTasteProfile] = useState<TasteProfile>({
    intensity: 3,
    creaminess: 2,
    flavor: 'caramel',
    temp: 'hot',
  });

  const [activeSection, setActiveSection] = useState<SectionId>('hero');
  const [scrollPct, setScrollPct] = useState(0);
  const [manualPour, setManualPour] = useState(false);
  const [brewBanner, setBrewBanner] = useState<string | null>(null);
  const pourTimerRef = useRef<number | null>(null);

  const sectionWeightsRef = useRef({
    hero: 1,
    anatomy: 0,
    types: 0,
    taste: 0,
  });

  // Derive active 3D cup visuals from which section is dominant
  const computeActiveVisuals = useCallback(
    (weights: { hero: number; anatomy: number; types: number; taste: number }) => {
      if (weights.taste >= weights.types && weights.taste >= weights.hero && weights.taste >= weights.anatomy) {
        return matchSignatureBrew(tasteProfile).visuals;
      }
      if (weights.types >= weights.hero && weights.types >= weights.anatomy) {
        return selectedCoffee.visuals;
      }
      // Hero & Anatomy use rich Espresso + golden crema pour visuals
      return COFFEE_TYPES[0].visuals;
    },
    [selectedCoffee, tasteProfile]
  );

  // Trigger a 2.8s fresh pour stream animation
  const triggerPourBurst = useCallback((label?: string) => {
    setManualPour(true);
    if (label) {
      setBrewBanner(label);
    }
    if (pourTimerRef.current) window.clearTimeout(pourTimerRef.current);
    pourTimerRef.current = window.setTimeout(() => {
      setManualPour(false);
      setBrewBanner(null);
    }, 2800);
  }, []);

  // Initialize Three.js CoffeeScene
  useEffect(() => {
    if (!canvasHostRef.current) return;
    const scene = new CoffeeScene(canvasHostRef.current);
    sceneRef.current = scene;
    return () => {
      scene.dispose();
      sceneRef.current = null;
    };
  }, []);

  // Sync React state -> 3D scene whenever selection, taste, or pour changes
  useEffect(() => {
    if (!sceneRef.current) return;
    const weights = sectionWeightsRef.current;
    sceneRef.current.setState({
      visuals: computeActiveVisuals(weights),
      manualPourActive: manualPour,
      sectionWeights: weights,
    });
  }, [selectedCoffee, tasteProfile, manualPour, computeActiveVisuals]);

  // Lenis smooth scroll + section weight calculation
  useEffect(() => {
    const lenis = new Lenis({
      duration: 1.15,
      easing: (t) => Math.min(1, 1.001 - Math.pow(2, -10 * t)),
      smoothWheel: true,
    });
    lenisRef.current = lenis;

    const updateScrollMetrics = () => {
      const vh = window.innerHeight || 1;
      const maxScroll = Math.max(document.documentElement.scrollHeight - vh, 1);
      const scrollY = window.scrollY;
      const pct = Math.min(1, Math.max(0, scrollY / maxScroll));
      setScrollPct(Math.round(pct * 100));

      // Compute normalized visibility weights for each section
      const rawWeights: Record<SectionId, number> = {
        hero: 0,
        anatomy: 0,
        types: 0,
        taste: 0,
      };

      for (const s of SECTIONS) {
        const el = document.getElementById(s.id);
        if (!el) continue;
        const rect = el.getBoundingClientRect();
        const centerDist = Math.abs(rect.top + rect.height * 0.5 - vh * 0.5);
        const norm = Math.max(0, 1 - centerDist / (vh * 0.9));
        // Boost overlap coverage
        const visibleTop = Math.max(0, rect.top);
        const visibleBottom = Math.min(vh, rect.bottom);
        const overlap = Math.max(0, visibleBottom - visibleTop) / vh;
        rawWeights[s.id] = overlap * 0.75 + norm * 0.5;
      }

      const sum =
        rawWeights.hero + rawWeights.anatomy + rawWeights.types + rawWeights.taste || 1;

      const normalized = {
        hero: rawWeights.hero / sum,
        anatomy: rawWeights.anatomy / sum,
        types: rawWeights.types / sum,
        taste: rawWeights.taste / sum,
      };
      sectionWeightsRef.current = normalized;

      // Dominant section for theme & HUD highlight
      let bestId: SectionId = 'hero';
      let bestVal = -1;
      for (const s of SECTIONS) {
        if (normalized[s.id] > bestVal) {
          bestVal = normalized[s.id];
          bestId = s.id;
        }
      }
      setActiveSection(bestId);

      if (sceneRef.current) {
        sceneRef.current.setState({
          scrollProgress: pct,
          sectionWeights: normalized,
          visuals: computeActiveVisuals(normalized),
          manualPourActive: manualPour,
        });
      }
    };

    let raf = 0;
    const rafLoop = (time: number) => {
      lenis.raf(time);
      updateScrollMetrics();
      raf = requestAnimationFrame(rafLoop);
    };
    raf = requestAnimationFrame(rafLoop);

    window.addEventListener('resize', updateScrollMetrics);
    updateScrollMetrics();

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', updateScrollMetrics);
      lenis.destroy();
      lenisRef.current = null;
    };
  }, [computeActiveVisuals, manualPour]);

  const scrollToSection = (id: SectionId) => {
    const el = document.getElementById(id);
    if (!el) return;
    if (lenisRef.current) {
      lenisRef.current.scrollTo(el, { offset: 0 });
    } else {
      el.scrollIntoView({ behavior: 'smooth' });
    }
  };

  const isDarkTheme = activeSection === 'anatomy';
  const themeClass =
    activeSection === 'anatomy'
      ? 'theme-coffee'
      : activeSection === 'types'
      ? 'theme-cream'
      : 'theme-white';

  const currentMatch = matchSignatureBrew(tasteProfile);

  return (
    <div className={`app-shell ${themeClass}`}>
      {/* Fixed full-bleed 3D WebGL stage */}
      <div className="webgl-backdrop" ref={canvasHostRef} />

      {/* Subtle Oryzo-style architectural hairline grid overlay */}
      <div className="editorial-grid-lines" aria-hidden="true">
        <span />
        <span />
        <span />
      </div>

      {/* Fixed Top Navigation HUD */}
      <header className={`top-hud ${isDarkTheme ? 'is-dark' : ''}`}>
        <button
          type="button"
          className="brand-mark"
          onClick={() => scrollToSection('hero')}
        >
          <span className="brand-dot" />
          <span className="brand-name">CREMA</span>
          <span className="brand-edition">ATELIER // 01</span>
        </button>

        <div className="hud-telemetry">
          <span>93.0°C</span>
          <span className="sep">·</span>
          <span>9.0 BAR</span>
          <span className="sep">·</span>
          <span>
            {activeSection === 'types'
              ? selectedCoffee.name.toUpperCase()
              : activeSection === 'taste'
              ? currentMatch.title.toUpperCase()
              : manualPour
              ? 'POURING LIVE'
              : `SCROLL ${String(scrollPct).padStart(2, '0')}%`}
          </span>
        </div>

        <nav className="top-nav-links" aria-label="Primary sections">
          {SECTIONS.map((s) => (
            <button
              key={s.id}
              type="button"
              className={`nav-link-btn ${activeSection === s.id ? 'is-active' : ''}`}
              onClick={() => scrollToSection(s.id)}
            >
              {s.label}
            </button>
          ))}
        </nav>
      </header>

      {/* Right-Edge Oryzo-style Vertical Rail */}
      <aside className={`edge-rail ${isDarkTheme ? 'is-dark' : ''}`} aria-label="Section index">
        {SECTIONS.map((s) => (
          <button
            key={s.id}
            type="button"
            className={`rail-item ${activeSection === s.id ? 'is-active' : ''}`}
            onClick={() => scrollToSection(s.id)}
          >
            <span className="rail-num">{s.num}</span>
            <span className="rail-label">{s.label}</span>
            <span className="rail-indicator" />
          </button>
        ))}
      </aside>

      {/* Live Pour Toast */}
      {brewBanner && (
        <div className="pour-toast" role="status">
          <Droplets size={15} />
          <span>{brewBanner}</span>
        </div>
      )}

      <main className="page-content">
        {/* SECTION 01: THE POUR (HERO) */}
        <section id="hero" className="section section-hero">
          <div className="container split-layout split-left-content">
            <div className="hero-copy">
              <div className="eyebrow-row">
                <span className="mono-tag accent">01 / THERMAL EXTRACTION</span>
                <span className="mono-tag muted">REAL-TIME WEBGL POUR</span>
              </div>

              <h1 className="hero-title">
                Coffee, <span className="serif-italic">Distilled</span>
                <br />
                to Liquid <span className="highlight-cream">Crema.</span>
              </h1>

              <p className="hero-subtitle">
                Watch precision-roasted espresso cascade into warm porcelain in real time. Scroll to dissect the crema, compare five signature brews, and calibrate your exact palate.
              </p>

              <div className="hero-actions">
                <button
                  type="button"
                  className={`btn-primary-coffee ${manualPour ? 'is-pouring' : ''}`}
                  onMouseDown={() => setManualPour(true)}
                  onMouseUp={() => setManualPour(false)}
                  onMouseLeave={() => setManualPour(false)}
                  onTouchStart={() => setManualPour(true)}
                  onTouchEnd={() => setManualPour(false)}
                  onClick={() => triggerPourBurst('Fresh 9-Bar Espresso Pouring')}
                >
                  <Droplets size={16} />
                  {manualPour ? 'Pouring Espresso...' : 'Hold or Click to Pour'}
                </button>

                <button
                  type="button"
                  className="btn-ghost-coffee"
                  onClick={() => scrollToSection('types')}
                >
                  Explore Coffee Types
                  <ArrowDown size={15} />
                </button>
              </div>

              <div className="hero-metrics-strip">
                <div>
                  <span className="mono-label">CREMA RATIO</span>
                  <strong>18.5g → 37g</strong>
                </div>
                <div>
                  <span className="mono-label">PALETTE</span>
                  <strong>Coffee · Cream · White</strong>
                </div>
                <div>
                  <span className="mono-label">FLOW STATE</span>
                  <strong>{manualPour ? 'Active Stream' : 'Continuous'}</strong>
                </div>
              </div>
            </div>

            <div className="stage-spacer" aria-hidden="true" />
          </div>
        </section>

        {/* SECTION 02: ANATOMY & ROAST TELEMETRY */}
        <section id="anatomy" className="section section-anatomy">
          <div className="container split-layout split-right-content">
            <div className="stage-spacer" aria-hidden="true" />

            <div className="anatomy-copy">
              <div className="eyebrow-row">
                <span className="mono-tag accent">02 / THE ANATOMY</span>
                <span className="mono-tag light-muted">DARK ROAST ARCHITECTURE</span>
              </div>

              <h2 className="section-title light">
                Every Bubble Is <span className="serif-italic">Calculated.</span>
              </h2>
              <p className="section-lead light">
                Beneath the glossy porcelain rim sits a three-phase emulsion: dense roasted aromatics, dissolved crema lipids, and silky steamed microfoam.
              </p>

              <div className="telemetry-grid">
                {EXTRACTION_SPECS.map((spec) => (
                  <article key={spec.index} className="telemetry-card">
                    <div className="telemetry-card-head">
                      <span className="mono-tag accent">{spec.index}</span>
                      <span className="mono-label light">{spec.label}</span>
                    </div>
                    <h3 className="telemetry-value">{spec.value}</h3>
                    <p className="telemetry-detail">{spec.detail}</p>
                  </article>
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* SECTION 03: DIFFERENT TYPES OF COFFEE */}
        <CoffeeTypesSection
          selectedId={selectedCoffee.id}
          onSelect={(coffee) => {
            setSelectedCoffee(coffee);
            triggerPourBurst(`Switched vessel to ${coffee.name}`);
          }}
          onTriggerPour={() => triggerPourBurst(`Pouring ${selectedCoffee.name}`)}
        />

        {/* SECTION 04: WHAT'S YOUR TASTE? */}
        <WhatsYourTasteSection
          profile={tasteProfile}
          onChange={setTasteProfile}
          onBrewMyCup={() => triggerPourBurst(`Brewing ${currentMatch.title}`)}
        />

        {/* FOOTER */}
        <footer className="site-footer">
          <div className="container footer-inner">
            <div>
              <span className="mono-tag accent">CREMA // ROAST LAB</span>
              <h2 className="footer-heading">
                Pure Coffee. Silky Cream. <span className="serif-italic">Porcelain White.</span>
              </h2>
            </div>

            <button
              type="button"
              className="btn-ghost-coffee"
              onClick={() => scrollToSection('hero')}
            >
              Back to First Pour
              <ArrowUp size={15} />
            </button>
          </div>
        </footer>
      </main>
    </div>
  );
}

export default App;
