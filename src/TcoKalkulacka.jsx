import React, { useState, useEffect, useRef, useMemo } from 'react';

const APPLE_BLUE = '#0071E3';
const APPLE_DARK = '#1D1D1F';
const APPLE_GRAY = '#F5F5F7';
const APPLE_GREEN = '#34C759';
const APPLE_RED = '#FF3B30';
const WIN_ORANGE = '#FF9500';

/* ═══════════════════════════════════════════
   DEVICE DATA - v4 conservative
   Energy: Watts × 6h/day × 220 days × 6 Kč/kWh / 1000
   ═══════════════════════════════════════════ */

const NOTEBOOKS = {
  mac: {
    name: 'MacBook Air M4',
    shortName: 'Mac',
    price: 27000,
    color: APPLE_BLUE,
    lifespan: 6,
    ticketsPerYear: 2.4,
    ticketCostHours: 0.5,
    antivirPerYear: 0,
    accessoryCost: 800,
    energyPerYear: 48,
    residualPct: { 1: 0.80, 2: 0.70, 3: 0.55, 4: 0.45, 5: 0.35, 6: 0.25, 7: 0.18 },
  },
  win15: {
    name: 'Windows 15 000 Kč',
    shortName: 'Win 15k',
    price: 15000,
    color: APPLE_RED,
    lifespan: 3.5,
    ticketsPerYear: 6,
    ticketCostHours: 0.75,
    antivirPerYear: 500,
    accessoryCost: 300,
    energyPerYear: 174,
    residualPct: { 1: 0.50, 2: 0.30, 3: 0.12, 4: 0.03, 5: 0, 6: 0, 7: 0 },
  },
  win20: {
    name: 'Windows 20 000 Kč',
    shortName: 'Win 20k',
    price: 20000,
    color: WIN_ORANGE,
    lifespan: 5,          // FIXED: was 4.5 → now 5 years = 1 purchase in 5yr scenario
    ticketsPerYear: 4.5,  // slightly less than cheap
    ticketCostHours: 0.6,
    antivirPerYear: 500,
    accessoryCost: 200,
    energyPerYear: 143,
    residualPct: { 1: 0.55, 2: 0.38, 3: 0.22, 4: 0.12, 5: 0.05, 6: 0.02, 7: 0 },
  },
};

const TABLETS = {
  ipad: {
    name: 'iPad 11" (2026)',
    shortName: 'iPad',
    price: 9400,
    color: APPLE_BLUE,
    lifespan: 5.5,
    ticketsPerYear: 1.5,
    ticketCostHours: 0.4,
    antivirPerYear: 0,
    accessoryCost: 800,
    energyPerYear: 24,
    residualPct: { 1: 0.72, 2: 0.55, 3: 0.40, 4: 0.30, 5: 0.20, 6: 0.12, 7: 0.05 },
  },
  android: {
    name: 'Android tablet 5 000 Kč',
    shortName: 'Android 5k',
    price: 5000,
    color: APPLE_RED,
    lifespan: 2.5,
    ticketsPerYear: 3,        // FIXED: was 4.5 → more conservative
    ticketCostHours: 0.5,     // FIXED: was 0.6
    antivirPerYear: 200,      // FIXED: was 300
    accessoryCost: 400,
    energyPerYear: 32,
    residualPct: { 1: 0.25, 2: 0.08, 3: 0, 4: 0, 5: 0, 6: 0, 7: 0 },
  },
};

/* ═══════════════════════════════════════════
   CALCULATION ENGINE
   ═══════════════════════════════════════════ */

function lerp(table, year) {
  const keys = Object.keys(table).map(Number).sort((a, b) => a - b);
  if (year <= keys[0]) return table[keys[0]];
  if (year >= keys[keys.length - 1]) return table[keys[keys.length - 1]];
  for (let i = 0; i < keys.length - 1; i++) {
    if (year >= keys[i] && year <= keys[i + 1]) {
      const t = (year - keys[i]) / (keys[i + 1] - keys[i]);
      return table[keys[i]] * (1 - t) + table[keys[i + 1]] * t;
    }
  }
  return 0;
}

function calcTCO(dev, count, years, itRate) {
  // Purchase logic: how many devices do we need over the period?
  // Start with 1 purchase at year 0. Each device lasts dev.lifespan years.
  // Buy replacement only if remaining time after device dies > 1 year.
  // Otherwise the old device "limps along" to the end (slower but functional).
  //
  // Examples (Android 2.5yr lifespan):
  //   3yr: device 1 covers 0→2.5, remaining 0.5yr → limp → 1 purchase
  //   4yr: device 1 covers 0→2.5, remaining 1.5yr → buy #2 → 2 purchases
  //   5yr: device 1→2.5, device 2→5.0, remaining 0yr → 2 purchases
  //   6yr: device 1→2.5, device 2→5.0, remaining 1yr → limp → 2 purchases
  //   7yr: device 1→2.5, device 2→5.0, remaining 2yr → buy #3 → 3 purchases
  
  let purchases = 1;
  let covered = dev.lifespan; // years covered by first device
  while (years - covered > 1) {
    purchases++;
    covered += dev.lifespan;
  }
  const finalPurchases = purchases;
  const hw = dev.price * finalPurchases;
  const it = dev.ticketsPerYear * dev.ticketCostHours * itRate * years;
  const sw = dev.antivirPerYear * years;
  const acc = dev.accessoryCost * finalPurchases;
  const nrg = dev.energyPerYear * years;
  const lastAge = years - (finalPurchases - 1) * dev.lifespan;
  const resid = dev.price * lerp(dev.residualPct, Math.max(0, lastAge));

  const perDev = hw + it + sw + acc + nrg - resid;
  return {
    hw: hw * count, it: it * count, sw: sw * count,
    acc: acc * count, nrg: nrg * count, resid: resid * count,
    perDevice: perDev, perYear: perDev / years, total: perDev * count,
    purchases: finalPurchases,
    b: { hw, it, sw, acc, nrg, resid, total: perDev },
  };
}

function cumulative(dev, count, maxY, itRate) {
  return Array.from({ length: maxY }, (_, i) => calcTCO(dev, count, i + 1, itRate).total);
}

/* ═══════════════════════════════════════════
   UI HELPERS
   ═══════════════════════════════════════════ */

function useInView(ref, threshold = 0.15) {
  const [v, setV] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const obs = new IntersectionObserver(([e]) => e.isIntersecting && setV(true), { threshold });
    obs.observe(el);
    return () => obs.disconnect();
  }, [ref, threshold]);
  return v;
}

function AnimNum({ value, suffix = '', prefix = '' }) {
  const ref = useRef(null);
  const vis = useInView(ref);
  const [d, setD] = useState(0);
  useEffect(() => {
    if (!vis) return;
    const s = performance.now();
    const tick = (now) => {
      const p = Math.min((now - s) / 1200, 1);
      setD((1 - Math.pow(1 - p, 3)) * value);
      if (p < 1) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }, [vis, value]);
  return <span ref={ref}>{prefix}{Math.round(d).toLocaleString('cs-CZ')}{suffix}</span>;
}

const fmtK = (v) => Math.round(v).toLocaleString('cs-CZ') + ' Kč';

/* ═══════════════════════════════════════════
   CHART
   ═══════════════════════════════════════════ */

function Chart({ lines, years, title }) {
  const ref = useRef(null);
  const vis = useInView(ref);
  const allVals = lines.flatMap((l) => l.data);
  const maxV = Math.max(...allVals) * 1.08;
  const W = 680, H = 320, pL = 72, pR = 16, pT = 20, pB = 44;
  const iW = W - pL - pR, iH = H - pT - pB;
  const x = (i) => pL + (i / (years - 1)) * iW;
  const y = (v) => pT + iH - (v / maxV) * iH;

  return (
    <div ref={ref} style={{ overflowX: 'auto' }}>
      <h3 style={{ ...secTitle, fontSize: 'clamp(18px,3vw,26px)', marginBottom: 24 }}>{title}</h3>
      <svg viewBox={`0 0 ${W} ${H}`} style={{ width: '100%', maxWidth: W, opacity: vis ? 1 : 0, transition: 'opacity 0.6s' }}>
        {[0, 0.25, 0.5, 0.75, 1].map((p) => (
          <g key={p}>
            <line x1={pL} y1={y(maxV * p)} x2={W - pR} y2={y(maxV * p)} stroke="#E5E5EA" />
            <text x={pL - 8} y={y(maxV * p) + 4} textAnchor="end" fontSize={11} fill="#86868B" fontFamily="Plus Jakarta Sans,sans-serif">{Math.round(maxV * p / 1000)}k</text>
          </g>
        ))}
        {Array.from({ length: years }, (_, i) => (
          <text key={i} x={x(i)} y={H - 8} textAnchor="middle" fontSize={12} fill="#86868B" fontFamily="Plus Jakarta Sans,sans-serif">{i + 1}. rok</text>
        ))}
        {lines.map((l) => (
          <g key={l.name}>
            <path d={l.data.map((v, i) => `${i === 0 ? 'M' : 'L'}${x(i)},${y(v)}`).join(' ')} fill="none" stroke={l.color} strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" />
            {l.data.map((v, i) => <circle key={i} cx={x(i)} cy={y(v)} r={4} fill={l.color} />)}
          </g>
        ))}
        {lines.map((l, idx) => (
          <g key={'leg' + l.name}>
            <circle cx={pL + idx * 160 + 8} cy={pT + 8} r={5} fill={l.color} />
            <text x={pL + idx * 160 + 18} y={pT + 12} fontSize={12} fill={APPLE_DARK} fontWeight={600} fontFamily="Plus Jakarta Sans,sans-serif">{l.name}</text>
          </g>
        ))}
      </svg>
    </div>
  );
}

/* ═══════════════════════════════════════════
   COMPARISON TABLE
   ═══════════════════════════════════════════ */

function CompTable({ devices, years }) {
  const ref = useRef(null);
  const vis = useInView(ref);
  const hasMultiPurchase = devices.some(d => d.purchases > 1);
  const rows = [
    { label: 'Pořizovací cena', key: 'hw', icon: '🛒', note: true },
    { label: 'IT podpora', key: 'it', icon: '🔧' },
    { label: 'Software / antivir', key: 'sw', icon: '🛡️' },
    { label: 'Příslušenství', key: 'acc', icon: '🔌' },
    { label: 'Energie', key: 'nrg', icon: '⚡' },
    { label: 'Přeprodejní hodnota', key: 'resid', icon: '♻️', neg: true },
    { label: 'CELKEM za ' + years + ' let', key: 'total', icon: '📊', bold: true },
  ];

  return (
    <div ref={ref} style={{ overflowX: 'auto', opacity: vis ? 1 : 0, transform: vis ? 'none' : 'translateY(20px)', transition: 'all 0.5s' }}>
      <table style={{ width: '100%', borderCollapse: 'separate', borderSpacing: '0 4px', minWidth: 480 }}>
        <thead>
          <tr>
            <th style={{ ...thS, textAlign: 'left' }}>Položka / 1 zařízení</th>
            {devices.map((d) => (
              <th key={d.name} style={{ ...thS, color: d.color }}>
                {d.name}
                <div style={{ fontSize: 10, fontWeight: 400, color: '#A1A1A6' }}>
                  životnost {d.lifespan} r. → {d.purchases}× nákup
                </div>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.key}>
              <td style={{ ...tdS, fontWeight: r.bold ? 800 : 400, borderTop: r.bold ? `2px solid ${APPLE_DARK}` : 'none' }}>
                <span style={{ marginRight: 6 }}>{r.icon}</span>{r.label}
              </td>
              {devices.map((d) => {
                const val = d.b[r.key];
                const showNote = r.note && d.purchases > 1;
                return (
                  <td key={d.name} style={{ ...tdS, textAlign: 'center', fontWeight: r.bold ? 800 : 600, color: r.bold ? d.color : APPLE_DARK, borderTop: r.bold ? `2px solid ${APPLE_DARK}` : 'none' }}>
                    {r.neg ? '−' : ''}{fmtK(Math.abs(val))}
                    {showNote && <div style={{ fontSize: 10, color: '#A1A1A6', fontWeight: 400 }}>({d.purchases}× {fmtK(d.price)})</div>}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      
      {/* Explanation box when multi-purchase occurs */}
      {hasMultiPurchase && (
        <div style={{ marginTop: 16, padding: '14px 18px', background: '#fff', borderRadius: 12, border: '1px solid #E5E5EA', fontSize: 13, color: '#636366', lineHeight: 1.6 }}>
          <span style={{ fontWeight: 700, color: APPLE_DARK }}>💡 Proč se některá zařízení kupují víckrát?</span>
          <br />
          {devices.filter(d => d.purchases > 1).map(d => (
            <span key={d.name} style={{ display: 'block', marginTop: 4 }}>
              <span style={{ color: d.color, fontWeight: 600 }}>{d.name}</span>: životnost {d.lifespan} roku – za {years} let nedokáže sloužit celou dobu, proto je potřeba zařízení po {d.lifespan} letech vyměnit ({d.purchases}× nákup za {fmtK(d.price)}).
            </span>
          ))}
          {devices.filter(d => d.purchases === 1 && d.lifespan >= years).map(d => (
            <span key={d.name} style={{ display: 'block', marginTop: 4 }}>
              <span style={{ color: d.color, fontWeight: 600 }}>{d.name}</span>: životnost {d.lifespan} let – vydrží celou plánovanou dobu {years} let bez výměny.
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

const thS = { padding: '8px 10px', fontSize: 12, fontWeight: 700, color: '#86868B', textAlign: 'center', textTransform: 'uppercase', letterSpacing: 0.5 };
const tdS = { padding: '10px 10px', fontSize: 14, color: APPLE_DARK, background: '#fff', borderRadius: 6 };

/* ═══════════════════════════════════════════
   DONUT
   ═══════════════════════════════════════════ */

function Donut({ pct, label, sublabel, color, size = 110 }) {
  const ref = useRef(null);
  const vis = useInView(ref);
  const r = (size - 12) / 2;
  const c = 2 * Math.PI * r;
  const off = c - (c * (vis ? pct : 0)) / 100;
  return (
    <div ref={ref} style={{ textAlign: 'center', flex: '1 1 130px', maxWidth: 160 }}>
      <svg width={size} height={size} style={{ transform: 'rotate(-90deg)' }}>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="#333" strokeWidth={9} />
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={color} strokeWidth={9} strokeLinecap="round" strokeDasharray={c} strokeDashoffset={off} style={{ transition: 'stroke-dashoffset 1.2s ease-out' }} />
      </svg>
      <div style={{ marginTop: -size / 2 - 12, marginBottom: size / 2 - 20, fontSize: 20, fontWeight: 800, color }}>{pct}%</div>
      <div style={{ fontSize: 13, color: '#fff', marginTop: 8, fontWeight: 600, lineHeight: 1.3 }}>{label}</div>
      {sublabel && <div style={{ fontSize: 11, color: '#86868B', marginTop: 4, lineHeight: 1.4 }}>{sublabel}</div>}
    </div>
  );
}

/* ═══════════════════════════════════════════
   SLIDER
   ═══════════════════════════════════════════ */

function Slider({ label, value, set, min, max, step = 1, unit = '', fmt }) {
  const pct = ((value - min) / (max - min)) * 100;
  return (
    <div style={{ marginBottom: 24 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 6 }}>
        <label style={{ fontSize: 15, fontWeight: 600 }}>{label}</label>
        <span style={{ fontSize: 15, fontWeight: 700, color: APPLE_BLUE }}>{fmt ? fmt(value) : `${value}${unit}`}</span>
      </div>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => set(Number(e.target.value))}
        style={{ width: '100%', height: 6, borderRadius: 3, appearance: 'none', outline: 'none', cursor: 'pointer',
          background: `linear-gradient(to right, ${APPLE_BLUE} ${pct}%, #E5E5EA ${pct}%)` }} />
      <style>{`input[type=range]::-webkit-slider-thumb{appearance:none;width:22px;height:22px;border-radius:50%;background:#fff;border:2px solid ${APPLE_BLUE};box-shadow:0 2px 6px rgba(0,0,0,.15);cursor:pointer}input[type=range]::-moz-range-thumb{width:22px;height:22px;border-radius:50%;background:#fff;border:2px solid ${APPLE_BLUE};box-shadow:0 2px 6px rgba(0,0,0,.15);cursor:pointer}`}</style>
    </div>
  );
}

/* ═══════════════════════════════════════════
   SAVINGS HERO CARD
   ═══════════════════════════════════════════ */

function SavingsCard({ icon, label, appleName, appleTotal, appleColor, competitors, count, years }) {
  const ref = useRef(null);
  const vis = useInView(ref);
  // pick the biggest savings
  const maxSavings = Math.max(...competitors.map(c => c.total - appleTotal));
  
  return (
    <div ref={ref} style={{
      background: 'linear-gradient(135deg, #1a1a2e 0%, #16213e 100%)',
      borderRadius: 24, padding: 'clamp(28px,5vw,44px)', marginBottom: 24,
      border: '1px solid rgba(255,255,255,0.08)',
      opacity: vis ? 1 : 0, transform: vis ? 'none' : 'translateY(30px)',
      transition: 'all 0.6s ease-out',
    }}>
      <div style={{ fontSize: 14, color: '#A1A1A6', marginBottom: 8 }}>{icon} {label} – {count} ks za {years} let</div>
      
      {/* Big savings number */}
      {maxSavings > 0 && (
        <div style={{ marginBottom: 24 }}>
          <div style={{ fontSize: 11, fontWeight: 700, color: APPLE_GREEN, letterSpacing: 2, textTransform: 'uppercase', marginBottom: 4 }}>
            Celková úspora s Apple
          </div>
          <div style={{ fontSize: 'clamp(36px,7vw,56px)', fontWeight: 800, color: APPLE_GREEN, lineHeight: 1.1 }}>
            <AnimNum value={maxSavings} suffix=" Kč" />
          </div>
          <div style={{ fontSize: 13, color: '#A1A1A6', marginTop: 4 }}>
            oproti nejdražší alternativě za {years} let při {count} zařízeních
          </div>
        </div>
      )}

      {/* Comparison boxes */}
      <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
        <div style={{ flex: '1 1 140px', background: 'rgba(0,113,227,0.12)', borderRadius: 14, padding: '16px 14px', textAlign: 'center', border: `1px solid ${appleColor}33` }}>
          <div style={{ fontSize: 11, color: appleColor, fontWeight: 700, marginBottom: 4 }}>{appleName}</div>
          <div style={{ fontSize: 'clamp(18px,3vw,24px)', fontWeight: 800, color: appleColor }}>
            <AnimNum value={appleTotal} suffix=" Kč" />
          </div>
        </div>
        {competitors.map((c) => (
          <div key={c.name} style={{ flex: '1 1 140px', background: 'rgba(255,255,255,0.04)', borderRadius: 14, padding: '16px 14px', textAlign: 'center', border: '1px solid rgba(255,255,255,0.08)' }}>
            <div style={{ fontSize: 11, color: c.color, fontWeight: 700, marginBottom: 4 }}>{c.name}</div>
            <div style={{ fontSize: 'clamp(18px,3vw,24px)', fontWeight: 800, color: c.color }}>
              <AnimNum value={c.total} suffix=" Kč" />
            </div>
            {c.total > appleTotal && (
              <div style={{ fontSize: 11, color: APPLE_GREEN, marginTop: 4, fontWeight: 600 }}>
                +{Math.round(c.total - appleTotal).toLocaleString('cs-CZ')} Kč dražší
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

/* ═══════════════════════════════════════════
   QUICK OVERVIEW - pre-calculated results
   Shows at-a-glance table before the calculator
   Uses default IT rate of 400 Kč/h, 1 device
   ═══════════════════════════════════════════ */

function QuickOverview() {
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState('notebook');
  const [expandedRow, setExpandedRow] = useState(null); // e.g. "nb-3" or "tb-5"
  const ref = useRef(null);
  const vis = useInView(ref);
  const defaultRate = 400;

  const nbData = useMemo(() => {
    return [3, 4, 5, 6, 7].map(y => ({
      years: y,
      mac: calcTCO(NOTEBOOKS.mac, 1, y, defaultRate),
      win15: calcTCO(NOTEBOOKS.win15, 1, y, defaultRate),
      win20: calcTCO(NOTEBOOKS.win20, 1, y, defaultRate),
    }));
  }, []);

  const tbData = useMemo(() => {
    return [3, 4, 5, 6, 7].map(y => ({
      years: y,
      ipad: calcTCO(TABLETS.ipad, 1, y, defaultRate),
      android: calcTCO(TABLETS.android, 1, y, defaultRate),
    }));
  }, []);

  // Detail breakdown mini-row
  const DetailRow = ({ items, colCount }) => (
    <tr>
      <td colSpan={colCount} style={{ padding: '0 0 8px 0' }}>
        <div style={{ background: '#F5F5F7', borderRadius: 12, padding: '16px 18px', margin: '4px 0 8px', textAlign: 'left' }}>
          <div style={{ fontSize: 11, fontWeight: 700, color: APPLE_DARK, marginBottom: 10, textTransform: 'uppercase', letterSpacing: 0.5 }}>
            📋 Rozpad nákladů – jak se k číslu došlo:
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: `repeat(${items.length}, 1fr)`, gap: 12 }}>
            {items.map(item => (
              <div key={item.name} style={{ background: '#fff', borderRadius: 10, padding: '12px 14px', border: `2px solid ${item.color}20` }}>
                <div style={{ fontSize: 11, fontWeight: 700, color: item.color, marginBottom: 8 }}>{item.name}</div>
                {item.lines.map((line, i) => (
                  <div key={i} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, color: line.bold ? APPLE_DARK : '#636366', fontWeight: line.bold ? 700 : 400, padding: '2px 0', borderTop: line.bold ? `1px solid #E5E5EA` : 'none', marginTop: line.bold ? 4 : 0 }}>
                    <span>{line.icon} {line.label}</span>
                    <span style={{ fontWeight: 600, color: line.neg ? APPLE_GREEN : (line.bold ? item.color : '#636366') }}>{line.neg ? '−' : ''}{fmtK(Math.abs(line.value))}</span>
                  </div>
                ))}
              </div>
            ))}
          </div>
          <div style={{ fontSize: 11, color: '#A1A1A6', marginTop: 10 }}>
            Klikněte na řádek znovu pro skrytí. IT podpora = tikety/rok × čas na tiket × sazba ICT × počet let.
          </div>
        </div>
      </td>
    </tr>
  );

  const makeLines = (r) => [
    { icon: '🛒', label: `Pořízení (${r.purchases}×)`, value: r.b.hw },
    { icon: '🔧', label: 'IT podpora', value: Math.round(r.b.it) },
    { icon: '🛡️', label: 'Software', value: Math.round(r.b.sw) },
    { icon: '🔌', label: 'Příslušenství', value: r.b.acc },
    { icon: '⚡', label: 'Energie', value: Math.round(r.b.nrg) },
    { icon: '♻️', label: 'Přeprodej', value: Math.round(r.b.resid), neg: true },
    { icon: '📊', label: 'CELKEM', value: r.perDevice, bold: true },
  ];

  return (
    <section ref={ref} style={{ background: '#fff', padding: '48px 20px', opacity: vis ? 1 : 0, transform: vis ? 'none' : 'translateY(20px)', transition: 'all 0.6s' }}>
      <div style={{ maxWidth: 860, margin: '0 auto', textAlign: 'center' }}>
        
        {!open ? (
          <div>
            <h2 style={{ ...secTitle, marginBottom: 12 }}>Vyplatí se Apple? Podívejte se sami.</h2>
            <p style={{ fontSize: 15, color: '#86868B', maxWidth: 560, margin: '0 auto 24px' }}>
              Předpočítali jsme TCO na 1 zařízení za 3–7 let. Čísla mluví jasně – čím déle zařízení používáte, tím víc s Apple ušetříte.
            </p>
            <button onClick={() => setOpen(true)} style={{
              padding: '14px 36px', borderRadius: 30, border: 'none',
              background: APPLE_DARK, color: '#fff', fontSize: 16, fontWeight: 700,
              cursor: 'pointer', fontFamily: 'inherit',
            }}>
              📊 Zobrazit přehled →
            </button>
          </div>
        ) : (
          <div>
            <h2 style={{ ...secTitle, marginBottom: 20 }}>TCO na 1 zařízení (sazba ICT: 400 Kč/h)</h2>
            
            <div style={{ display: 'flex', justifyContent: 'center', gap: 4, marginBottom: 24, background: APPLE_GRAY, borderRadius: 12, padding: 4, maxWidth: 320, margin: '0 auto 24px' }}>
              <button onClick={() => { setTab('notebook'); setExpandedRow(null); }} style={{
                flex: 1, padding: '10px 16px', borderRadius: 10, border: 'none',
                background: tab === 'notebook' ? '#fff' : 'transparent',
                boxShadow: tab === 'notebook' ? '0 1px 4px rgba(0,0,0,.1)' : 'none',
                color: tab === 'notebook' ? APPLE_DARK : '#86868B',
                fontSize: 14, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit',
              }}>
                💻 Notebooky
              </button>
              <button onClick={() => { setTab('tablet'); setExpandedRow(null); }} style={{
                flex: 1, padding: '10px 16px', borderRadius: 10, border: 'none',
                background: tab === 'tablet' ? '#fff' : 'transparent',
                boxShadow: tab === 'tablet' ? '0 1px 4px rgba(0,0,0,.1)' : 'none',
                color: tab === 'tablet' ? APPLE_DARK : '#86868B',
                fontSize: 14, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit',
              }}>
                📱 Tablety
              </button>
            </div>

            <p style={{ fontSize: 12, color: '#86868B', marginBottom: 16 }}>👆 Klikněte na řádek pro zobrazení rozpadu nákladů</p>

            {/* NOTEBOOK TABLE */}
            {tab === 'notebook' && (
              <div style={{ overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'separate', borderSpacing: '0 3px', minWidth: 520 }}>
                  <thead>
                    <tr>
                      <th style={{ ...thS, textAlign: 'left' }}>Doba použití</th>
                      <th style={{ ...thS, color: APPLE_BLUE }}>MacBook Air</th>
                      <th style={{ ...thS, color: APPLE_RED }}>Windows 15k</th>
                      <th style={{ ...thS, color: WIN_ORANGE }}>Windows 20k</th>
                      <th style={{ ...thS, color: APPLE_GREEN }}>Úspora s Mac</th>
                    </tr>
                  </thead>
                  <tbody>
                    {nbData.map((row) => {
                      const bestSaving = Math.max(row.win15.perDevice - row.mac.perDevice, row.win20.perDevice - row.mac.perDevice);
                      const savingPct = Math.round((bestSaving / Math.max(row.win15.perDevice, row.win20.perDevice)) * 100);
                      const rowKey = 'nb-' + row.years;
                      const isExpanded = expandedRow === rowKey;
                      return (
                        <React.Fragment key={row.years}>
                          <tr onClick={() => setExpandedRow(isExpanded ? null : rowKey)} style={{ cursor: 'pointer', transition: 'background 0.2s' }}
                              onMouseEnter={e => e.currentTarget.style.background = '#F5F5F7'}
                              onMouseLeave={e => e.currentTarget.style.background = 'transparent'}>
                            <td style={{ ...tdS, fontWeight: 700 }}>
                              {row.years} let
                              <span style={{ fontSize: 10, color: APPLE_BLUE, marginLeft: 6 }}>{isExpanded ? '▼' : '▶'}</span>
                            </td>
                            <td style={{ ...tdS, textAlign: 'center', color: APPLE_BLUE, fontWeight: 700 }}>
                              {fmtK(row.mac.perDevice)}
                              <div style={{ fontSize: 10, color: '#A1A1A6', fontWeight: 400 }}>{row.mac.purchases}× nákup</div>
                            </td>
                            <td style={{ ...tdS, textAlign: 'center', color: APPLE_RED, fontWeight: 600 }}>
                              {fmtK(row.win15.perDevice)}
                              <div style={{ fontSize: 10, color: '#A1A1A6', fontWeight: 400 }}>{row.win15.purchases}× nákup</div>
                            </td>
                            <td style={{ ...tdS, textAlign: 'center', color: WIN_ORANGE, fontWeight: 600 }}>
                              {fmtK(row.win20.perDevice)}
                              <div style={{ fontSize: 10, color: '#A1A1A6', fontWeight: 400 }}>{row.win20.purchases}× nákup</div>
                            </td>
                            <td style={{ ...tdS, textAlign: 'center', fontWeight: 800, color: APPLE_GREEN, background: 'rgba(52,199,89,0.08)' }}>
                              {fmtK(bestSaving)}
                              <div style={{ fontSize: 10, fontWeight: 600 }}>({savingPct} % levnější)</div>
                            </td>
                          </tr>
                          {isExpanded && (
                            <DetailRow colCount={5} items={[
                              { name: 'MacBook Air M4 (27 000 Kč)', color: APPLE_BLUE, lines: makeLines(row.mac) },
                              { name: 'Windows 15k', color: APPLE_RED, lines: makeLines(row.win15) },
                              { name: 'Windows 20k', color: WIN_ORANGE, lines: makeLines(row.win20) },
                            ]} />
                          )}
                        </React.Fragment>
                      );
                    })}
                  </tbody>
                </table>
                <p style={{ fontSize: 12, color: '#A1A1A6', marginTop: 12, textAlign: 'left' }}>
                  💡 Windows 15k (HP 255, Lenovo IdeaPad) má životnost ~3,5 roku – za 5+ let se kupuje 2×. Windows 20k (ThinkPad, ProBook) vydrží ~5 let. MacBook Air vydrží 6+ let.
                </p>
              </div>
            )}

            {/* TABLET TABLE */}
            {tab === 'tablet' && (
              <div style={{ overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'separate', borderSpacing: '0 3px', minWidth: 420 }}>
                  <thead>
                    <tr>
                      <th style={{ ...thS, textAlign: 'left' }}>Doba použití</th>
                      <th style={{ ...thS, color: APPLE_BLUE }}>iPad 11"</th>
                      <th style={{ ...thS, color: APPLE_RED }}>Android 5k</th>
                      <th style={{ ...thS, color: APPLE_GREEN }}>Úspora s iPad</th>
                    </tr>
                  </thead>
                  <tbody>
                    {tbData.map((row) => {
                      const saving = row.android.perDevice - row.ipad.perDevice;
                      const savingPct = saving > 0 ? Math.round((saving / row.android.perDevice) * 100) : 0;
                      const rowKey = 'tb-' + row.years;
                      const isExpanded = expandedRow === rowKey;
                      return (
                        <React.Fragment key={row.years}>
                          <tr onClick={() => setExpandedRow(isExpanded ? null : rowKey)} style={{ cursor: 'pointer', transition: 'background 0.2s' }}
                              onMouseEnter={e => e.currentTarget.style.background = '#F5F5F7'}
                              onMouseLeave={e => e.currentTarget.style.background = 'transparent'}>
                            <td style={{ ...tdS, fontWeight: 700 }}>
                              {row.years} let
                              <span style={{ fontSize: 10, color: APPLE_BLUE, marginLeft: 6 }}>{isExpanded ? '▼' : '▶'}</span>
                            </td>
                            <td style={{ ...tdS, textAlign: 'center', color: APPLE_BLUE, fontWeight: 700 }}>
                              {fmtK(row.ipad.perDevice)}
                              <div style={{ fontSize: 10, color: '#A1A1A6', fontWeight: 400 }}>{row.ipad.purchases}× nákup</div>
                            </td>
                            <td style={{ ...tdS, textAlign: 'center', color: APPLE_RED, fontWeight: 600 }}>
                              {fmtK(row.android.perDevice)}
                              <div style={{ fontSize: 10, color: '#A1A1A6', fontWeight: 400 }}>{row.android.purchases}× nákup</div>
                            </td>
                            <td style={{ ...tdS, textAlign: 'center', fontWeight: 800, color: saving > 0 ? APPLE_GREEN : '#86868B', background: saving > 0 ? 'rgba(52,199,89,0.08)' : 'transparent' }}>
                              {saving > 0 ? fmtK(saving) : '~ stejné'}
                              {saving > 0 && <div style={{ fontSize: 10, fontWeight: 600 }}>({savingPct} % levnější)</div>}
                            </td>
                          </tr>
                          {isExpanded && (
                            <DetailRow colCount={4} items={[
                              { name: 'iPad 11" (9 400 Kč)', color: APPLE_BLUE, lines: makeLines(row.ipad) },
                              { name: 'Android 5k (5 000 Kč)', color: APPLE_RED, lines: makeLines(row.android) },
                            ]} />
                          )}
                        </React.Fragment>
                      );
                    })}
                  </tbody>
                </table>
                <p style={{ fontSize: 12, color: '#A1A1A6', marginTop: 12, textAlign: 'left' }}>
                  💡 Android tablet za 5 000 Kč (Lenovo Tab M11, Samsung Tab A9) vydrží ~2,5 roku – za 4+ let se kupuje 2×. iPad vydrží 5,5+ let.
                </p>
              </div>
            )}

            <p style={{ fontSize: 12, color: '#A1A1A6', marginTop: 16, fontStyle: 'italic' }}>
              Hodnoty za 1 zařízení při sazbě ICT 400 Kč/h. Zahrnuje: pořízení, IT podporu, software, příslušenství, energii a odečet přeprodejní hodnoty.
            </p>

            <div style={{ marginTop: 24, display: 'flex', gap: 12, justifyContent: 'center', flexWrap: 'wrap' }}>
              <button onClick={() => setOpen(false)} style={{ ...btnSec, fontSize: 14, padding: '10px 24px' }}>Skrýt přehled</button>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}

/* ═══════════════════════════════════════════
   MAIN COMPONENT
   ═══════════════════════════════════════════ */

export default function TcoKalkulacka() {
  const [deviceType, setDeviceType] = useState(null);
  const [count, setCount] = useState(30);
  const [countNotebook, setCountNotebook] = useState(10);
  const [countTablet, setCountTablet] = useState(30);
  const [years, setYears] = useState(5);
  const [itRate, setItRate] = useState(400);
  const [step, setStep] = useState(0);
  const [showResults, setShowResults] = useState(false);
  const resultsRef = useRef(null);

  // Effective counts based on mode
  const effNb = deviceType === 'both' ? countNotebook : count;
  const effTb = deviceType === 'both' ? countTablet : count;

  const results = useMemo(() => {
    if (!deviceType) return null;
    const out = {};
    if (deviceType === 'notebook' || deviceType === 'both') {
      const nb = effNb;
      const mac = calcTCO(NOTEBOOKS.mac, nb, years, itRate);
      const w15 = calcTCO(NOTEBOOKS.win15, nb, years, itRate);
      const w20 = calcTCO(NOTEBOOKS.win20, nb, years, itRate);
      out.notebook = {
        count: nb,
        devices: [
          { ...NOTEBOOKS.mac, ...mac },
          { ...NOTEBOOKS.win15, ...w15 },
          { ...NOTEBOOKS.win20, ...w20 },
        ],
        cum: [
          { name: NOTEBOOKS.mac.shortName, color: NOTEBOOKS.mac.color, data: cumulative(NOTEBOOKS.mac, nb, years, itRate) },
          { name: NOTEBOOKS.win15.shortName, color: NOTEBOOKS.win15.color, data: cumulative(NOTEBOOKS.win15, nb, years, itRate) },
          { name: NOTEBOOKS.win20.shortName, color: NOTEBOOKS.win20.color, data: cumulative(NOTEBOOKS.win20, nb, years, itRate) },
        ],
        savingsVs15: w15.total - mac.total,
        savingsVs20: w20.total - mac.total,
      };
    }
    if (deviceType === 'tablet' || deviceType === 'both') {
      const tb = effTb;
      const ipad = calcTCO(TABLETS.ipad, tb, years, itRate);
      const andr = calcTCO(TABLETS.android, tb, years, itRate);
      out.tablet = {
        count: tb,
        devices: [
          { ...TABLETS.ipad, ...ipad },
          { ...TABLETS.android, ...andr },
        ],
        cum: [
          { name: TABLETS.ipad.shortName, color: TABLETS.ipad.color, data: cumulative(TABLETS.ipad, tb, years, itRate) },
          { name: TABLETS.android.shortName, color: TABLETS.android.color, data: cumulative(TABLETS.android, tb, years, itRate) },
        ],
        savings: andr.total - ipad.total,
      };
    }
    return out;
  }, [deviceType, count, countNotebook, countTablet, years, itRate, effNb, effTb]);

  const handleCalc = () => {
    setShowResults(true);
    setTimeout(() => resultsRef.current?.scrollIntoView({ behavior: 'smooth' }), 100);
  };

  return (
    <div style={{ fontFamily: "'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, sans-serif", color: APPLE_DARK, lineHeight: 1.5 }}>
      <link href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700;800&family=DM+Serif+Display&display=swap" rel="stylesheet" />

      {/* HERO */}
      <section style={{ background: `linear-gradient(135deg, ${APPLE_DARK} 0%, #2D2D30 100%)`, color: '#fff', padding: '80px 20px 60px', textAlign: 'center' }}>
        <div style={{ maxWidth: 800, margin: '0 auto' }}>
          <div style={{ fontSize: 13, fontWeight: 700, color: APPLE_BLUE, letterSpacing: 2, textTransform: 'uppercase', marginBottom: 16 }}>TCO Kalkulačka</div>
          <h1 style={{ fontFamily: "'DM Serif Display', serif", fontSize: 'clamp(28px,5vw,48px)', fontWeight: 400, lineHeight: 1.15, marginBottom: 20 }}>
            Kolik opravdu stojí<br />technologie ve vaší škole?
          </h1>
          <p style={{ fontSize: 'clamp(15px,2.5vw,18px)', color: '#A1A1A6', maxWidth: 620, margin: '0 auto' }}>
            Pořizovací cena je jen začátek. Spočítejte si celkové náklady na vlastnictví (TCO) za 3–7 let a zjistěte, která volba je skutečně výhodnější.
          </p>
        </div>
      </section>

      {/* QUICK OVERVIEW - pre-calculated results */}
      <QuickOverview />

      {/* CALCULATOR */}
      <section style={{ background: APPLE_GRAY, padding: '60px 20px' }}>
        <div style={{ maxWidth: 680, margin: '0 auto' }}>
          <div style={{ display: 'flex', justifyContent: 'center', gap: 8, marginBottom: 32 }}>
            {[0, 1, 2].map((i) => (
              <div key={i} style={{ width: 50, height: 4, borderRadius: 2, background: i <= step ? APPLE_BLUE : '#D1D1D6', transition: 'background 0.3s' }} />
            ))}
          </div>

          {step === 0 && (
            <div>
              <h2 style={stepH}>Co chcete porovnat?</h2>
              <div style={{ display: 'flex', gap: 16, justifyContent: 'center', flexWrap: 'wrap' }}>
                {[
                  { key: 'notebook', icon: '💻', title: 'Notebooky', sub: 'MacBook Air vs. Windows 15k a 20k' },
                  { key: 'tablet', icon: '📱', title: 'Tablety', sub: 'iPad vs. Android 5k' },
                  { key: 'both', icon: '💻📱', title: 'Obojí', sub: 'Kompletní porovnání' },
                ].map((o) => (
                  <button key={o.key} onClick={() => setDeviceType(o.key)} style={{
                    flex: '1 1 190px', maxWidth: 240, padding: '24px 16px',
                    border: deviceType === o.key ? `2px solid ${APPLE_BLUE}` : '2px solid #E5E5EA',
                    borderRadius: 16, background: deviceType === o.key ? '#0071E310' : '#fff',
                    cursor: 'pointer', textAlign: 'center', fontFamily: 'inherit', outline: 'none',
                  }}>
                    <div style={{ fontSize: 32, marginBottom: 6 }}>{o.icon}</div>
                    <div style={{ fontSize: 16, fontWeight: 700, color: APPLE_DARK }}>{o.title}</div>
                    <div style={{ fontSize: 12, color: '#86868B', marginTop: 2 }}>{o.sub}</div>
                  </button>
                ))}
              </div>
            </div>
          )}

          {step === 1 && (
            <div>
              <h2 style={stepH}>Základní parametry</h2>
              <div style={cardStyle}>
                {deviceType === 'both' ? (
                  <>
                    <Slider label="💻 Počet notebooků" value={countNotebook} set={setCountNotebook} min={1} max={100} unit=" ks" />
                    <Slider label="📱 Počet tabletů" value={countTablet} set={setCountTablet} min={1} max={200} unit=" ks" />
                  </>
                ) : (
                  <Slider label="Počet zařízení" value={count} set={setCount} min={1} max={200} unit=" ks" />
                )}
                <Slider label="Plánovaná doba použití" value={years} set={setYears} min={3} max={7} unit=" let" />
              </div>
            </div>
          )}

          {step === 2 && (
            <div>
              <h2 style={stepH}>Upřesnění (volitelné)</h2>
              <div style={cardStyle}>
                <Slider label="Hodinová sazba ICT správce" value={itRate} set={setItRate} min={200} max={800} step={50} fmt={(v) => `${v} Kč/h`} />
                <p style={{ fontSize: 13, color: '#86868B', marginTop: 8 }}>
                  Průměrná sazba ICT koordinátora v českých školách je 300–500 Kč/h. Ovlivňuje náklady na IT podporu v kalkulaci.
                </p>
              </div>
            </div>
          )}

          <div style={{ display: 'flex', justifyContent: 'center', gap: 12, marginTop: 32 }}>
            {step > 0 && <button onClick={() => { setStep(step - 1); setShowResults(false); }} style={btnSec}>← Zpět</button>}
            {step < 2
              ? <button onClick={() => deviceType && setStep(step + 1)} disabled={!deviceType && step === 0} style={{ ...btnPri, opacity: (step === 0 && !deviceType) ? 0.4 : 1 }}>Pokračovat →</button>
              : <button onClick={handleCalc} style={btnPri}>🧮 Spočítat TCO</button>
            }
          </div>
        </div>
      </section>

      {/* ═══════════════ RESULTS ═══════════════ */}
      {showResults && results && (
        <>
          {/* BIG SAVINGS HERO */}
          <section ref={resultsRef} style={{ background: `linear-gradient(135deg, ${APPLE_DARK} 0%, #0d1117 100%)`, color: '#fff', padding: '60px 20px' }}>
            <div style={{ maxWidth: 780, margin: '0 auto' }}>

              {results.notebook && (
                <SavingsCard
                  icon="💻" label="Notebooky"
                  appleName={NOTEBOOKS.mac.name} appleTotal={results.notebook.devices[0].total} appleColor={APPLE_BLUE}
                  competitors={[
                    { name: NOTEBOOKS.win15.shortName, total: results.notebook.devices[1].total, color: APPLE_RED },
                    { name: NOTEBOOKS.win20.shortName, total: results.notebook.devices[2].total, color: WIN_ORANGE },
                  ]}
                  count={results.notebook.count} years={years}
                />
              )}

              {results.tablet && (
                <SavingsCard
                  icon="📱" label="Tablety"
                  appleName={TABLETS.ipad.name} appleTotal={results.tablet.devices[0].total} appleColor={APPLE_BLUE}
                  competitors={[
                    { name: TABLETS.android.shortName, total: results.tablet.devices[1].total, color: APPLE_RED },
                  ]}
                  count={results.tablet.count} years={years}
                />
              )}
            </div>
          </section>

          {/* NOTEBOOK CHARTS & TABLE */}
          {results.notebook && (
            <>
              <section style={{ background: '#fff', padding: '60px 20px' }}>
                <div style={{ maxWidth: 780, margin: '0 auto' }}>
                  <Chart lines={results.notebook.cum} years={years} title="💻 Notebooky: Průběh nákladů" />
                  <div style={{ display: 'flex', gap: 12, justifyContent: 'center', flexWrap: 'wrap', marginTop: 36 }}>
                    {results.notebook.devices.map((d) => (
                      <div key={d.name} style={{ flex: '1 1 150px', maxWidth: 200, background: APPLE_GRAY, borderRadius: 14, padding: '18px 14px', textAlign: 'center' }}>
                        <div style={{ fontSize: 22, fontWeight: 800, color: d.color }}>{fmtK(d.perYear)}</div>
                        <div style={{ fontSize: 11, color: '#86868B', marginTop: 2 }}>Ročně / {d.shortName}</div>
                      </div>
                    ))}
                  </div>
                </div>
              </section>
              <section style={{ background: APPLE_GRAY, padding: '60px 20px' }}>
                <div style={{ maxWidth: 780, margin: '0 auto' }}>
                  <h3 style={{ ...secTitle, marginBottom: 24 }}>💻 Rozpad nákladů na 1 notebook za {years} let</h3>
                  <CompTable devices={results.notebook.devices.map((d) => ({ name: d.shortName, color: d.color, b: d.b, purchases: d.purchases, price: d.price, lifespan: d.lifespan }))} years={years} />
                </div>
              </section>
            </>
          )}

          {/* TABLET CHARTS & TABLE */}
          {results.tablet && (
            <>
              <section style={{ background: '#fff', padding: '60px 20px' }}>
                <div style={{ maxWidth: 780, margin: '0 auto' }}>
                  <Chart lines={results.tablet.cum} years={years} title="📱 Tablety: Průběh nákladů" />
                  <div style={{ display: 'flex', gap: 12, justifyContent: 'center', flexWrap: 'wrap', marginTop: 36 }}>
                    {results.tablet.devices.map((d) => (
                      <div key={d.name} style={{ flex: '1 1 150px', maxWidth: 200, background: APPLE_GRAY, borderRadius: 14, padding: '18px 14px', textAlign: 'center' }}>
                        <div style={{ fontSize: 22, fontWeight: 800, color: d.color }}>{fmtK(d.perYear)}</div>
                        <div style={{ fontSize: 11, color: '#86868B', marginTop: 2 }}>Ročně / {d.shortName}</div>
                      </div>
                    ))}
                  </div>
                </div>
              </section>
              <section style={{ background: APPLE_GRAY, padding: '60px 20px' }}>
                <div style={{ maxWidth: 780, margin: '0 auto' }}>
                  <h3 style={{ ...secTitle, marginBottom: 24 }}>📱 Rozpad nákladů na 1 tablet za {years} let</h3>
                  <CompTable devices={results.tablet.devices.map((d) => ({ name: d.shortName, color: d.color, b: d.b, purchases: d.purchases, price: d.price, lifespan: d.lifespan }))} years={years} />
                </div>
              </section>
            </>
          )}

          {/* WHY APPLE - dynamic based on device type */}
          <section style={{ background: APPLE_DARK, color: '#fff', padding: '60px 20px' }}>
            <div style={{ maxWidth: 820, margin: '0 auto', textAlign: 'center' }}>
              <h2 style={{ ...secTitle, color: '#fff', marginBottom: 12 }}>Proč se Apple vyplatí?</h2>
              <p style={{ fontSize: 14, color: '#A1A1A6', marginBottom: 36, maxWidth: 600, margin: '0 auto 36px' }}>
                Data z reálného nasazení ve firmách a školách
              </p>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(220px,1fr))', gap: 16 }}>
                {[
                  // Mac cards
                  ...(results.notebook ? [
                    { icon: '🔧', title: 'Méně práce pro ICT', text: 'Ve firmě IBM spravuje 200 000 Mac jen 7 techniků. Na stejný počet Windows PC jich potřebují 20.', source: 'IBM', tag: 'Mac' },
                    { icon: '📞', title: 'Méně volání o pomoc', text: 'Jen 3,5 % uživatelů Mac volá helpdesk měsíčně. U Windows je to 25 % – sedmkrát víc.', source: 'IBM', tag: 'Mac' },
                    { icon: '♻️', title: 'Vyšší přeprodejní hodnota', text: 'MacBook si po 4 letech drží 45 % ceny. Levný Windows notebook je prakticky neprodejný.', source: 'iStyle, Alza', tag: 'Mac' },
                    { icon: '🔋', title: 'Celý den bez nabíječky', text: 'MacBook Air vydrží 15–18 hodin. Učitel nenosí nabíječku a nehledá zásuvku mezi hodinami.', source: 'Anketa 24U', tag: 'Mac' },
                    { icon: '🛡️', title: 'Bez antiviru a údržby', text: 'Mac nepotřebuje antivir ani pravidelné čištění systému. Učitel zapne a pracuje, nic ho nezdržuje.', source: 'Apple', tag: 'Mac' },
                    { icon: '👩‍🏫', title: '95,6 % učitelů doporučuje', text: '272 českých učitelů testovalo MacBook Air půl roku. Spokojenost 9,34 z 10. 68 % nemělo předchozí zkušenost s Mac.', source: 'Anketa 24U', tag: 'Mac' },
                  ] : []),
                  // iPad cards
                  ...(results.tablet ? [
                    { icon: '🔋', title: 'Celý den bez nabíječky', text: 'iPad vydrží celý školní den. Žáci nepřerušují hodinu hledáním nabíječky, učitel neřeší zásuvky.', source: 'Apple', tag: 'iPad' },
                    { icon: '⏱️', title: 'Životnost 5–7 let', text: 'ZŠ Česká Kamenice používá iPady od roku 2011. ZŠ Chotýně má původní iPady z roku 2013 a stále fungují.', source: 'České školy', tag: 'iPad' },
                    { icon: '📱', title: 'Jeden nástroj místo deseti', text: 'iPad je sešit, skener, fotoaparát, diktafon, kamera i nástroj pro prezentace. Škola nemusí pořizovat další zařízení.', source: 'Praxe škol', tag: 'iPad' },
                    { icon: '🎓', title: '190 000+ vzdělávacích aplikací', text: 'Classroom, iMovie, GarageBand, Keynote – exkluzivní aplikace pro výuku, které na Androidu nenajdete.', source: 'App Store', tag: 'iPad' },
                    { icon: '🔒', title: 'Jednoduchá centrální správa', text: 'Přes Apple School Manager a Mosyle správce nastaví desítky iPadů za minuty. Bez dotýkání jednotlivých zařízení.', source: '24U', tag: 'iPad' },
                    { icon: '💪', title: 'Ověřeno českými školami', text: 'ZŠ Dolní Rožínka (80+ iPadů): „Apple je zárukou kvality. Ušetřil mi spoustu času i nervů." Škola zkoušela i jiné platformy a vrátila se.', source: 'ZŠ Dolní Rožínka', tag: 'iPad' },
                  ] : []),
                ].map((item) => (
                  <div key={item.title} style={{ background: 'rgba(255,255,255,0.05)', borderRadius: 16, padding: '24px 20px', textAlign: 'left', border: '1px solid rgba(255,255,255,0.08)', position: 'relative' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 10 }}>
                      <div style={{ fontSize: 28 }}>{item.icon}</div>
                      {results.notebook && results.tablet && (
                        <div style={{ fontSize: 10, fontWeight: 700, color: item.tag === 'Mac' ? APPLE_BLUE : APPLE_GREEN, background: item.tag === 'Mac' ? 'rgba(0,113,227,0.15)' : 'rgba(52,199,89,0.15)', padding: '2px 8px', borderRadius: 6 }}>
                          {item.tag}
                        </div>
                      )}
                    </div>
                    <div style={{ fontSize: 15, fontWeight: 700, color: '#fff', marginBottom: 8 }}>{item.title}</div>
                    <div style={{ fontSize: 13, color: '#A1A1A6', lineHeight: 1.6 }}>{item.text}</div>
                    <div style={{ fontSize: 11, color: '#636366', marginTop: 8 }}>Zdroj: {item.source}</div>
                  </div>
                ))}
              </div>
            </div>
          </section>

          {/* SOURCES */}
          <section style={{ background: '#fff', padding: '60px 20px' }}>
            <div style={{ maxWidth: 780, margin: '0 auto' }}>
              <h2 style={secTitle}>Zdroje a studie</h2>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(280px,1fr))', gap: 14, marginTop: 24 }}>
                {[
                  { src: 'IBM Mac@IBM', yr: '2015–2019', stat: 'Úspora $273–$543 / Mac / 4 roky', detail: '200 000+ zařízení. 7 inženýrů spravuje 200k Mac vs. 20 inženýrů na 200k Windows. Jen 3,5 % uživatelů Mac volá helpdesk měsíčně (vs. 25 % u Windows).', url: 'https://www.jamf.com/blog/debate-over-ibm-confirms-that-macs-are-535-less-expensive-than-pcs/', urlLabel: 'Jamf – IBM Mac@IBM' },
                  { src: 'Forrester TEI', yr: '2024', stat: 'ROI nasazení Mac: 186 %', detail: 'Studie pro Apple. 60 % méně tiketů, tikety o 20 % levnější na vyřešení. Mac spotřebuje o 56 % méně energie. Snížení rizika data breach až o 90 %.', url: 'https://tei.forrester.com/go/apple/tei/?lang=en-us', urlLabel: 'Forrester – interaktivní kalkulačka' },
                  { src: 'Forrester TEI', yr: '2021 (PDF)', stat: '$843 úspora / Mac / 3 roky', detail: 'Původní studie M1. ROI 336 %. Organizace s 15 000+ zaměstnanci. Snížení nákladů na IT podporu, vyšší produktivita zaměstnanců.', url: 'https://tools.totaleconomicimpact.com/go/apple/TEI/docs/TEI-of-Mac-in-Enterprise.pdf', urlLabel: 'Stáhnout PDF studie' },
                  { src: 'Jamf + Diamond Assets', yr: '2024', stat: 'iPad TCO levnější než Chromebook', detail: '3letý TCO iPad: $194 vs. Chromebook: $244. iPad po 2 letech: trade-in $145, Chromebook: jen $10. Chromebooky mají 4× více poškození.', url: 'https://www.jamf.com/resources/white-papers/total-cost-of-ownership-ipad-vs-chromebook/', urlLabel: 'Jamf – iPad vs. Chromebook' },
                  { src: 'Anketa 24U', yr: '2024', stat: '272 českých učitelů testovalo Mac', detail: 'Spokojenost 9,34/10. Doporučuje 95,6 %. 68 % nemělo předchozí zkušenost. 63,6 % nemělo žádné problémy s kompatibilitou.', url: 'https://anketa-vysledky.vercel.app', urlLabel: 'Výsledky ankety online' },
                ].map((s) => (
                  <div key={s.src + s.yr} style={{ background: APPLE_GRAY, borderRadius: 14, padding: '20px 18px', borderLeft: `4px solid ${APPLE_BLUE}` }}>
                    <div style={{ fontSize: 12, color: APPLE_BLUE, fontWeight: 700 }}>{s.src} ({s.yr})</div>
                    <div style={{ fontSize: 16, fontWeight: 800, margin: '6px 0 8px' }}>{s.stat}</div>
                    <div style={{ fontSize: 13, color: '#86868B', lineHeight: 1.6 }}>{s.detail}</div>
                    <a href={s.url} target="_blank" rel="noopener noreferrer" style={{ display: 'inline-block', marginTop: 10, fontSize: 12, color: APPLE_BLUE, fontWeight: 600, textDecoration: 'none' }}>
                      {s.urlLabel} →
                    </a>
                  </div>
                ))}
              </div>
            </div>
          </section>

          {/* METHODOLOGY + DISCLAIMER */}
          <section style={{ background: APPLE_GRAY, padding: '48px 20px' }}>
            <div style={{ maxWidth: 780, margin: '0 auto' }}>
              
              {/* Disclaimer box */}
              <div style={{ background: '#fff', borderRadius: 16, padding: '24px 28px', marginBottom: 24, border: '1px solid #E5E5EA' }}>
                <h3 style={{ fontSize: 16, fontWeight: 800, marginBottom: 12, color: APPLE_DARK }}>⚠️ Důležité upozornění</h3>
                <div style={{ fontSize: 13, color: '#636366', lineHeight: 1.8 }}>
                  <p style={{ marginBottom: 8 }}>
                    Tato kalkulačka poskytuje <strong style={{ color: APPLE_DARK }}>orientační odhad</strong> celkových nákladů na vlastnictví. Slouží jako výchozí bod pro rozhodování, nikoliv jako závazná cenová nabídka.
                  </p>
                  <p style={{ marginBottom: 8 }}>
                    <strong style={{ color: APPLE_DARK }}>Reálné náklady vaší školy se budou lišit</strong> v závislosti na konkrétním modelu zařízení, způsobu využití, kvalitě Wi-Fi infrastruktury, zkušenostech ICT správce a dalších faktorech specifických pro vaše prostředí.
                  </p>
                  <p style={{ marginBottom: 8 }}>
                    Kalkulačka záměrně <strong style={{ color: APPLE_DARK }}>nezahrnuje</strong>: náklady na školení učitelů, cenu MDM licence (Mosyle, Jamf), náklady na síťovou infrastrukturu, případné opravy mimo záruku a náklady na přechod z jiné platformy.
                  </p>
                  <p>
                    Kalkulačku vytvořila společnost <strong style={{ color: APPLE_DARK }}>24U s.r.o.</strong>, Apple Premium Education Partner. Jsme transparentní ohledně toho, že propagujeme Apple řešení – zároveň používáme veřejně ověřitelné zdroje a konzervativní odhady. Veškeré zdroje dat jsou uvedeny výše.
                  </p>
                </div>
              </div>

              {/* Methodology */}
              <h3 style={{ fontSize: 15, fontWeight: 700, marginBottom: 10 }}>📋 Jak kalkulačka počítá</h3>
              <div style={{ fontSize: 13, color: '#86868B', lineHeight: 1.8 }}>
                <p style={{ marginBottom: 8 }}>
                  <strong style={{ color: APPLE_DARK }}>Pořizovací cena:</strong> Pokud zařízení nevydrží celou plánovanou dobu, kupuje se znovu. Výměna se počítá jen pokud po konci životnosti zbývá více než 1 rok – kratší období zařízení „dotáhne".
                </p>
                <p style={{ marginBottom: 8 }}>
                  <strong style={{ color: APPLE_DARK }}>IT podpora:</strong> Počet tiketů za rok × průměrný čas na vyřešení × hodinová sazba ICT. Hodnoty vychází z Forrester TEI studie (Mac: 2,4 tiketu/rok, kvalitní Windows: 4,5, levný Windows: 6). U tabletů jsme použili konzervativní odhad (iPad: 1,5, Android: 3 tikety/rok).
                </p>
                <p style={{ marginBottom: 8 }}>
                  <strong style={{ color: APPLE_DARK }}>Energie:</strong> Příkon zařízení × 6 hodin denně × 220 pracovních dní × 6 Kč/kWh. MacBook Air: 6 W, Windows 15k: 22 W, Windows 20k: 18 W.
                </p>
                <p style={{ marginBottom: 8 }}>
                  <strong style={{ color: APPLE_DARK }}>Přeprodejní hodnota:</strong> Odečítá se od nákladů. Vychází z průměrných českých výkupních cen (iStyle, Alza, Bazoš.cz). MacBook si po 3 letech drží ~55 % ceny, levný Windows notebook ~12 %.
                </p>
                <p style={{ marginBottom: 8 }}>
                  <strong style={{ color: APPLE_DARK }}>Životnosti:</strong> MacBook Air 6 let, Windows 15k (HP 255, IdeaPad) 3,5 roku, Windows 20k (ThinkPad, ProBook) 5 let, iPad 5,5 roku, Android 5k (Lenovo Tab, Samsung Tab) 2,5 roku.
                </p>
                <p style={{ fontStyle: 'italic' }}>
                  Ceny odpovídají českému trhu 2026. Pro přesnou kalkulaci zohledňující specifika vaší školy doporučujeme osobní konzultaci.
                </p>
              </div>

              {/* Fair play note */}
              <div style={{ marginTop: 20, padding: '16px 20px', background: '#fff', borderRadius: 12, border: '1px solid #E5E5EA' }}>
                <h4 style={{ fontSize: 13, fontWeight: 700, color: APPLE_DARK, marginBottom: 6 }}>🤝 Férové srovnání</h4>
                <div style={{ fontSize: 12, color: '#636366', lineHeight: 1.7 }}>
                  <p style={{ marginBottom: 4 }}>
                    Srovnáváme MacBook Air s Windows notebooky ve <strong>dvou cenových kategoriích</strong> – aby si každá škola našla relevantní porovnání. Windows za 20 000 Kč (ThinkPad, ProBook) je férový konkurent s životností 5 let.
                  </p>
                  <p style={{ marginBottom: 4 }}>
                    U tabletů porovnáváme iPad s Android tabletem za 5 000 Kč, protože to je cenová kategorie, kterou české školy reálně zvažují jako alternativu.
                  </p>
                  <p>
                    Pokud vaše škola používá kvalitní Windows notebooky a je s nimi spokojená, <strong>netvrdíme, že musíte přejít</strong>. Kalkulačka ukazuje rozdíly v TCO – rozhodnutí je vždy na vás.
                  </p>
                </div>
              </div>
            </div>
          </section>

          {/* CTA */}
          <section style={{ background: `linear-gradient(135deg, ${APPLE_BLUE} 0%, #005BBB 100%)`, color: '#fff', padding: '60px 20px', textAlign: 'center' }}>
            <div style={{ maxWidth: 560, margin: '0 auto' }}>
              <h2 style={{ fontFamily: "'DM Serif Display', serif", fontSize: 'clamp(24px,4vw,36px)', fontWeight: 400, marginBottom: 16 }}>
                Chcete přesnou kalkulaci pro vaši školu?
              </h2>
              <p style={{ fontSize: 16, opacity: 0.85, marginBottom: 28 }}>
                Připravíme vám detailní porovnání na míru, včetně doporučení konfigurace a informací o dostupných dotacích.
              </p>
              <a href="https://tally.so/r/nppYpZ#kontakt" target="_blank" rel="noopener noreferrer"
                style={{ display: 'inline-block', padding: '16px 40px', borderRadius: 30, background: '#fff', color: APPLE_BLUE, fontSize: 16, fontWeight: 700, textDecoration: 'none' }}>
                Domluvit konzultaci zdarma →
              </a>
              <div style={{ marginTop: 20 }}>
                <a href="https://anketa-vysledky.vercel.app" target="_blank" rel="noopener noreferrer"
                  style={{ color: '#fff', opacity: 0.8, fontSize: 14, textDecoration: 'underline' }}>
                  Výsledky ankety 272 učitelů →
                </a>
              </div>
            </div>
          </section>
        </>
      )}

      <footer style={{ background: APPLE_DARK, color: '#86868B', padding: '28px 20px', textAlign: 'center', fontSize: 13 }}>
        <div>© 2026 <a href="https://modernivyuka.digital" target="_blank" rel="noopener noreferrer" style={{ color: APPLE_BLUE, textDecoration: 'none' }}>modernivyuka.digital</a> | 24U s.r.o. – Apple Premium Education Partner</div>
        <div style={{ marginTop: 6, fontSize: 11 }}>Data: Forrester TEI (2021), IBM Mac@IBM, Jamf/Diamond Assets (2024), Anketa 24U (2024)</div>
      </footer>
    </div>
  );
}

const stepH = { fontFamily: "'DM Serif Display', serif", fontSize: 24, fontWeight: 400, textAlign: 'center', marginBottom: 24, color: APPLE_DARK };
const secTitle = { fontFamily: "'DM Serif Display', serif", fontSize: 'clamp(20px,3.5vw,30px)', fontWeight: 400, textAlign: 'center', color: APPLE_DARK };
const cardStyle = { background: '#fff', borderRadius: 20, padding: '28px 24px', boxShadow: '0 2px 12px rgba(0,0,0,.06)' };
const btnPri = { padding: '14px 32px', borderRadius: 30, border: 'none', background: APPLE_BLUE, color: '#fff', fontSize: 16, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit' };
const btnSec = { padding: '14px 32px', borderRadius: 30, border: '2px solid #E5E5EA', background: '#fff', color: APPLE_DARK, fontSize: 16, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit' };
