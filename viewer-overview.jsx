// viewer-overview.jsx — Overview "counterfactual mass re-targeting" interactive.
// Anchor on a captured Ground-Truth sample, then RE-TARGET its mass to the
// opposite end (Light<->Heavy) two ways and see which intervention bites harder:
//   • Baseline : flip the TEXT mass only
//   • Ours     : flip the text mass AND steer with ACG
// Reuses the shared core (window.useClock / VideoPanel / Transport).
// Mounts via window.mountOverviewViewer() into #overview-viewer.
(function () {
  const { useState, useEffect } = React;

  const theme = {
    bg: '#ffffff', stage: '#f3f6f8', border: '#e2e6ea', ink: '#1f2733', inkSoft: '#5b6573',
    accent: '#2ea866', accentSoft: 'rgba(46,168,102,.10)', chipBg: '#ffffff', barBg: '#ffffff',
    stripeA: '#eef1f4', stripeB: '#e8ecf0', panelShadow: '0 6px 20px rgba(15,30,50,.06)',
    font: "'Noto Sans',sans-serif", serif: "'Castoro',serif",
  };

  const loadColor = { Light: '#2ea866', Heavy: '#d6483b' };
  const posture = { Light: 'upright posture', Heavy: 'lowered COM · forward lean' };

  const DATASETS = ['PA-HOI', 'FORCE'];

  // One counterfactual case per (dataset, flip direction).
  //  cfVid -> per-case clips: static/videos/{cfVid}__{gt|finetuned|ours}.mp4
  //           gt = captured reference, finetuned = text-only flip, ours = text + ACG flip
  const CASES = [
    { dataset: 'PA-HOI', from: 'Light', to: 'Heavy', object: 'Box',   cfVid: 'cf_pahoi_l2h' },
    { dataset: 'PA-HOI', from: 'Heavy', to: 'Light', object: 'Box',   cfVid: 'cf_pahoi_h2l' },
    { dataset: 'FORCE',  from: 'Light', to: 'Heavy', object: 'Crate', cfVid: 'cf_force_l2h' },
    { dataset: 'FORCE',  from: 'Heavy', to: 'Light', object: 'Crate', cfVid: 'cf_force_h2l' },
  ];

  // Per-case description & discussion (from the counterfactual analysis).
  // kind: 'ours' = ACG clearly wins, 'tie' = Text and Text+ACG end up similar.
  const NOTES = {
    cf_pahoi_l2h: { best: "Text ≈ Text + ACG", kind: "tie",
      desc: "GT carries a 5 kg empty box (light); we flip the text to heavy.",
      finding: "Compared with GT, both Text and Text + ACG carry the box more hunched forward, so both end up looking heavier — the two interventions look about the same here." },
    cf_pahoi_h2l: { best: "Text + ACG", kind: "ours",
      desc: "GT carries a heavy bucket and sets it down; we flip the text to light.",
      finding: "GT and Text alone look almost identical (still heavy). Only Text + ACG holds the bucket away from the body and carries it more upright, so it clearly looks lighter." },
    cf_force_l2h: { best: "Text ≈ Text + ACG", kind: "tie",
      desc: "GT carries a 5 kg light container; we flip the text to 30 kg.",
      finding: "Both Text and Text + ACG lean the upper body backward to counterbalance a heavy load, so both read as heavier than GT — again the two look about the same." },
    cf_force_h2l: { best: "Text + ACG (subtle)", kind: "ours",
      desc: "GT lifts and carries a 25 kg heavy suitcase; we flip the text to 5 kg.",
      finding: "Text and Text + ACG look almost the same here, but Ours leans the torso back a touch less and stays closer to upright, so it reads as slightly lighter." },
  };

  // Panel "methods" — ids/colors match the shared core & drive the video path.
  const M = {
    gt:       { id: 'gt',        color: '#3b424e', tag: 'GT',   short: 'Ground Truth' },
    baseline: { id: 'finetuned', color: '#d6483b', tag: 'TEXT', short: 'Baseline' },
    ours:     { id: 'ours',      color: '#2ea866', tag: 'ACG',  short: 'Ours' },
  };

  function Toggle({ label, options, value, render, onChange }) {
    return (
      <div style={{ display: 'inline-flex', alignItems: 'center', gap: 9 }}>
        <span style={{ fontSize: 12, fontWeight: 700, letterSpacing: '.04em', color: theme.inkSoft, fontFamily: theme.font }}>{label}</span>
        <div style={{ display: 'inline-flex', padding: 3, gap: 3, background: theme.chipBg, border: `1px solid ${theme.border}`, borderRadius: 999 }}>
          {options.map((o) => {
            const on = o === value;
            return (
              <button key={o} onClick={() => onChange(o)} style={{
                padding: '7px 16px', borderRadius: 999, border: 'none', cursor: 'pointer',
                background: on ? theme.ink : 'transparent', color: on ? '#fff' : theme.inkSoft,
                fontSize: 12.5, fontWeight: 700, fontFamily: theme.font, transition: 'all .15s', whiteSpace: 'nowrap',
              }}>{render ? render(o) : o}</button>
            );
          })}
        </div>
      </div>
    );
  }

  function Panel({ seqId, name, load, method, label, sub, clock, onMeta, reference }) {
    return (
      <div className="cf-col" style={{ flex: '1 1 220px', minWidth: 0, display: 'flex', flexDirection: 'column', gap: 8 }}>
        <div style={{ aspectRatio: '3 / 4', width: '100%' }}>
          <window.VideoPanel seq={{ id: seqId, name: name, load: load }} method={method}
            t={clock.t} duration={clock.duration} theme={theme}
            playing={clock.playing} speed={clock.speed} onMeta={onMeta} />
        </div>
        <div style={{ textAlign: 'center', fontFamily: theme.font }}>
          <div style={{ fontSize: 12.5, fontWeight: 700, color: theme.ink }}>
            {label}
            {reference && <span style={{ marginLeft: 6, fontSize: 9.5, fontWeight: 700, letterSpacing: '.04em', textTransform: 'uppercase', color: theme.inkSoft, border: `1px solid ${theme.border}`, borderRadius: 4, padding: '1px 5px' }}>reference</span>}
          </div>
          <div style={{ fontSize: 11, color: theme.inkSoft, marginTop: 2 }}>{sub}</div>
        </div>
      </div>
    );
  }

  function OverviewViewer() {
    const [dataset, setDataset] = useState('PA-HOI');
    const [dir, setDir] = useState('Light → Heavy');
    const [measured, setMeasured] = useState(0);

    const fromWanted = dir.indexOf('Light') === 0 ? 'Light' : 'Heavy';
    const cse = CASES.find((c) => c.dataset === dataset && c.from === fromWanted) || CASES[0];

    const clock = window.useClock(measured > 0 ? measured : 4.0);
    useEffect(() => { setMeasured(0); clock.setT(0); clock.setPlaying(true); }, [dataset, dir]);
    const onMeta = (d) => { if (d && isFinite(d)) setMeasured((m) => Math.max(m, d)); };

    const toC = loadColor[cse.to];

    return (
      <div style={{ fontFamily: theme.font, color: theme.ink }}>
        {/* controls */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 14, flexWrap: 'wrap', marginBottom: 14 }}>
          <Toggle label="Dataset" options={DATASETS} value={dataset} onChange={setDataset} />
          <Toggle label="Re-target" options={['Light → Heavy', 'Heavy → Light']} value={dir} onChange={setDir} />
        </div>

        {/* counterfactual banner */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', margin: '0 2px 12px',
          padding: '9px 13px', borderRadius: 10, background: theme.accentSoft, border: `1px solid ${theme.border}` }}>
          <span style={{ fontSize: 11, fontWeight: 800, letterSpacing: '.12em', textTransform: 'uppercase', color: theme.inkSoft }}>Counterfactual</span>
          <span style={{ fontSize: 13, color: theme.ink }}>
            same captured motion, mass re-targeted
            <b style={{ color: loadColor[cse.from] }}> {cse.from}</b>
            <span style={{ color: theme.inkSoft }}> → </span>
            <b style={{ color: toC }}>{cse.to}</b>
          </span>
        </div>

        {/* panels: GT (reference) | text-flip | text+ACG-flip */}
        <div className="cf-row" style={{ display: 'flex', gap: 14, flexWrap: 'wrap', alignItems: 'stretch' }}>
          {/* the two interventions we compare */}
          <Panel clock={clock} onMeta={onMeta}
            seqId={cse.cfVid} name={cse.object} load={cse.to} method={M.baseline}
            label={`Text → ${cse.to}`} sub="flip text mass only (baseline)" />
          <Panel clock={clock} onMeta={onMeta}
            seqId={cse.cfVid} name={cse.object} load={cse.to} method={M.ours}
            label={`Text + ACG → ${cse.to}`} sub="flip text mass + ACG (ours)" />
          {/* divider — Ground Truth is the reference, shown on the right */}
          <div className="cf-divider" style={{ flex: '0 0 1px', alignSelf: 'stretch', minHeight: 120, background: theme.border, margin: '0 2px' }}></div>
          <Panel clock={clock} onMeta={onMeta} reference
            seqId={cse.cfVid} name={cse.object} load={cse.from} method={M.gt}
            label="Ground Truth" sub={`captured · truly ${cse.from.toLowerCase()}`} />
        </div>

        {(() => {
          const note = NOTES[cse.cfVid];
          const bk = note.kind === 'ours' ? M.ours.color : theme.inkSoft;
          return (
            <div style={{ margin: '14px 2px 0', padding: '12px 14px', background: theme.stage, border: `1px solid ${theme.border}`, borderRadius: 10, fontFamily: theme.font }}>
              <div style={{ fontSize: 12, marginBottom: 6 }}>
                <span style={{ fontWeight: 800, letterSpacing: '.06em', textTransform: 'uppercase', color: theme.inkSoft }}>Closest to target</span>
                <span style={{ marginLeft: 8, fontWeight: 800, color: bk }}>{note.best}</span>
              </div>
              <p style={{ margin: 0, fontSize: 13, color: theme.inkSoft, lineHeight: 1.55 }}>
                <b style={{ color: theme.ink }}>{note.desc}</b> {note.finding}
              </p>
            </div>
          );
        })()}

        {/* transport */}
        <div style={{ marginTop: 16, maxWidth: 760, marginLeft: 'auto', marginRight: 'auto' }}>
          <window.Transport clock={clock} theme={theme} />
        </div>
      </div>
    );
  }

  window.mountOverviewViewer = function (el) {
    ReactDOM.createRoot(el).render(<OverviewViewer />);
  };
})();
