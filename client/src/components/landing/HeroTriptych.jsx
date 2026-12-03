import { useEffect, useRef, useState } from 'react';
import { GitBranchIcon, LifebuoyIcon, PulseIcon, SparkleIcon } from '@phosphor-icons/react';
import s from './landing.module.css';

// Sample timeline for the illustration (events per 15 minutes; the active bar is "now").
const BARS = [18, 31, 46, 57, 49, 44, 37, 29, 52, 54, 61, 55, 100, 91, 77, 66, 63, 67, 58, 71, 73, 86, 82, 76];
const ACTIVE = 12;

/** DPR-aware canvas setup; returns a 2d context sized to the element in CSS pixels. */
function setup(canvas) {
  const dpr = window.devicePixelRatio || 1;
  const r = canvas.getBoundingClientRect();
  const w = Math.max(1, r.width);
  const h = Math.max(1, r.height);
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  return { ctx, w, h };
}

// Five ribbons (failures) converge from the left into one resolved node on the right.
const BANDS = [
  { s: [0.08, 0.26], t: [0.29, 0.32], c: 'rgba(255,189,144,.60)' },
  { s: [0.23, 0.42], t: [0.3, 0.335], c: 'rgba(255,149,80,.70)' },
  { s: [0.5, 0.75], t: [0.32, 0.355], c: 'rgba(255,136,64,.82)' },
  { s: [0.69, 0.98], t: [0.33, 0.365], c: 'rgba(255,181,128,.54)' },
  { s: [0.39, 0.51], t: [0.31, 0.345], c: 'rgba(255,105,0,.96)' },
];
const THREADS = [
  { s: 0.05, t: 0.3, a: 0.68 },
  { s: 0.2, t: 0.315, a: 0.6 },
  { s: 0.62, t: 0.342, a: 0.84 },
  { s: 0.82, t: 0.352, a: 0.74 },
  { s: 0.97, t: 0.36, a: 0.64 },
];
const HOLD = 0.38;
const APPROACH = 0.74;

function drawFlow(canvas) {
  const { ctx, w, h } = setup(canvas);
  BANDS.forEach((b) => {
    ctx.beginPath();
    ctx.moveTo(0, h * b.s[0]);
    ctx.bezierCurveTo(w * HOLD, h * b.s[0], w * APPROACH, h * b.t[0], w, h * b.t[0]);
    ctx.lineTo(w, h * b.t[1]);
    ctx.bezierCurveTo(w * APPROACH, h * b.t[1], w * HOLD, h * b.s[1], 0, h * b.s[1]);
    ctx.closePath();
    ctx.fillStyle = b.c;
    ctx.fill();
  });
  THREADS.forEach((t) => {
    ctx.beginPath();
    ctx.moveTo(0, h * t.s);
    ctx.bezierCurveTo(w * HOLD, h * t.s, w * APPROACH, h * t.t, w, h * t.t);
    ctx.lineWidth = Math.max(0.72, w * 0.00135);
    ctx.strokeStyle = `rgba(255,255,255,${t.a})`;
    ctx.stroke();
  });
}

const SPARKLES = [
  { x: 0.01, y: 0.01, size: 0.5 },
  { x: 0.28, y: 0.26, size: 0.72 },
];
const STAR = [
  [0.5, 0.06],
  [0.59, 0.41],
  [0.94, 0.5],
  [0.59, 0.59],
  [0.5, 0.94],
  [0.41, 0.59],
  [0.06, 0.5],
  [0.41, 0.41],
];

function roundedPolygon(ctx, p, k) {
  const n = p.length;
  const pre = [];
  const post = [];
  for (let i = 0; i < n; i += 1) {
    const a = p[(i + n - 1) % n];
    const b = p[i];
    const c = p[(i + 1) % n];
    pre.push([b[0] + (a[0] - b[0]) * k, b[1] + (a[1] - b[1]) * k]);
    post.push([b[0] + (c[0] - b[0]) * k, b[1] + (c[1] - b[1]) * k]);
  }
  ctx.beginPath();
  ctx.moveTo(post[0][0], post[0][1]);
  for (let j = 1; j <= n; j += 1) {
    const i = j % n;
    ctx.lineTo(pre[i][0], pre[i][1]);
    ctx.quadraticCurveTo(p[i][0], p[i][1], post[i][0], post[i][1]);
  }
  ctx.closePath();
}

function drawSparkle(canvas) {
  const { ctx, w, h } = setup(canvas);
  const m = Math.min(w, h);
  SPARKLES.forEach((sp) => {
    const size = m * sp.size;
    const pts = STAR.map(([x, y]) => [w * sp.x + x * size, h * sp.y + y * size]);
    roundedPolygon(ctx, pts, 0.34);
    ctx.fillStyle = 'rgba(255,220,202,.55)';
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = Math.max(1.1, size * 0.15);
    ctx.lineJoin = 'round';
    ctx.shadowColor = 'rgba(255,255,255,.78)';
    ctx.shadowBlur = size * 0.06;
    ctx.fill();
    ctx.stroke();
    ctx.shadowBlur = 0;
  });
}

function useCanvas(draw) {
  const ref = useRef(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return undefined;
    draw(canvas);
    if (!('ResizeObserver' in window)) return undefined;
    const ro = new ResizeObserver(() => draw(canvas));
    ro.observe(canvas);
    return () => ro.disconnect();
  }, [draw]);
  return ref;
}

/**
 * Centre-out entrance (Autonomous Ops choreography, simplified): the product card leads,
 * the side cards follow with a slight inward drift. Skipped under reduced motion.
 */
function useEntrance(rootRef) {
  const [pending, setPending] = useState(true);
  useEffect(() => {
    const root = rootRef.current;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!root || reduce || !Element.prototype.animate) {
      setPending(false);
      return undefined;
    }
    const cards = [...root.querySelectorAll('[data-card]')];
    const single = window.innerWidth >= 1024;
    const ease = 'cubic-bezier(0.22, 1, 0.36, 1)';
    const anims = [];
    const fallback = setTimeout(() => setPending(false), 3000);
    requestAnimationFrame(() => {
      setPending(false);
      cards.forEach((el) => {
        const index = Number(el.dataset.card);
        const primary = index === 1;
        const order = primary ? 0 : index === 0 ? 1 : 2;
        const delay = single ? (primary ? 60 : 245 + (order - 1) * 85) : 70 + order * 115;
        const drift = single && !primary ? (index === 0 ? 7 : -7) : 0;
        anims.push(
          el.animate(
            [
              { opacity: 0, transform: `translate3d(${drift}px, 16px, 0) scale(0.985)` },
              { opacity: 1, transform: 'none' },
            ],
            { duration: primary ? 960 : 900, delay, easing: ease, fill: 'both' }
          )
        );
      });
    });
    return () => {
      clearTimeout(fallback);
      anims.forEach((a) => a.cancel());
    };
  }, [rootRef]);
  return pending;
}

export default function HeroTriptych() {
  const rootRef = useRef(null);
  const flowRef = useCanvas(drawFlow);
  const sparkleRef = useCanvas(drawSparkle);
  const pending = useEntrance(rootRef);

  return (
    <section ref={rootRef} className={`${s.cards} ${pending ? s.pending : ''}`} aria-label="What Agentflow does">
      {/* Live run timeline */}
      <article className={s.card} data-card="0">
        <div className={s.panel} role="img" aria-label="Bar chart of agent events over the day, peaking at 12 PM">
          <div className={s.timeline} aria-hidden="true">
            <span>09:00</span>
            <i />
            <span>12:00</span>
            <i />
            <span>15:00</span>
          </div>
          <div className={s.bars} aria-hidden="true">
            {BARS.map((h, i) => (
              <i key={i} className={`${s.bar} ${i === ACTIVE ? s.barActive : ''}`} style={{ '--h': `${h}%` }} />
            ))}
          </div>
          <div className={s.chip} aria-hidden="true">
            1,284 events
          </div>
          <div className={s.axis} aria-hidden="true">
            <span>PLAN</span>
            <span>RUN</span>
            <span>CHECK</span>
            <span>DONE</span>
          </div>
        </div>
        <div className={s.copy}>
          <h3>See every run</h3>
          <p>Each agent step streams to a live timeline.</p>
          <span className={s.cornerIcon} aria-hidden="true">
            <PulseIcon className="h-4 w-4" />
          </span>
        </div>
      </article>

      {/* Prompt to workflow (product anchor) */}
      <article className={`${s.card} ${s.primary}`} data-card="1">
        <div className={s.panel}>
          <div className={s.assistant}>
            <span className={s.badge} aria-hidden="true">
              <SparkleIcon className="h-4 w-4" />
            </span>
            Agentflow
          </div>
          <p className={s.question}>What should we automate?</p>
          <div className={s.prompt}>
            When an <b>invoice email</b> arrives, extract the amount, add a row to the <b>Invoices sheet</b> and post a
            summary to <b>#finance</b>.<span className={s.caret} aria-hidden="true" />
          </div>
          <div className={s.automate} aria-hidden="true">
            Automate
            <canvas ref={sparkleRef} className={s.sparkle} />
          </div>
          <i className={s.cursor} aria-hidden="true" />
        </div>
        <div className={s.copy}>
          <h3>Describe it once</h3>
          <p>Plain English becomes a workflow you can edit.</p>
          <span className={s.cornerIcon} aria-hidden="true">
            <GitBranchIcon className="h-4 w-4" />
          </span>
        </div>
      </article>

      {/* Self healing */}
      <article className={s.card} data-card="2">
        <div className={`${s.panel} ${s.panelWarm}`}>
          <div className={s.metric}>
            <div className={s.metricLabel}>Recovered without you</div>
            <div className={s.metricRow}>
              <strong>37 of 41</strong>
              <span>failed steps</span>
            </div>
          </div>
          <canvas ref={flowRef} className={s.flow} aria-label="Several failures converging into one resolved path" role="img" />
          <div className={`${s.tag} ${s.tagA}`} aria-hidden="true">
            retry 2 of 3
          </div>
          <div className={`${s.tag} ${s.tagB}`} aria-hidden="true">
            confidence 92%
          </div>
          <div className={`${s.tag} ${s.tagC}`} aria-hidden="true">
            escalated: AUTH_EXPIRED
          </div>
        </div>
        <div className={s.copy}>
          <h3>Recovers on its own</h3>
          <p>Retries what is temporary, escalates what is not.</p>
          <span className={s.cornerIcon} aria-hidden="true">
            <LifebuoyIcon className="h-4 w-4" />
          </span>
        </div>
      </article>
    </section>
  );
}
