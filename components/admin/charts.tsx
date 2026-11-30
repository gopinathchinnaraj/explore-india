"use client";

// Minimal single-series charts for the admin (no chart library). Each series uses the
// brand colour; identity is carried by the chart title, values by text tokens.

import { useMemo, useRef, useState } from "react";

export interface Point {
  label: string;
  value: number;
}

/** Line/area chart with a hover crosshair + tooltip. One series only. */
export function LineChart({ data, height = 200, valueLabel = "", ariaLabel }: { data: Point[]; height?: number; valueLabel?: string; ariaLabel: string }) {
  const W = 640;
  const H = height;
  const pad = { l: 40, r: 12, t: 12, b: 26 };
  const [hover, setHover] = useState<number | null>(null);
  const ref = useRef<SVGSVGElement>(null);
  const max = Math.max(1, ...data.map((d) => d.value));
  const niceMax = useMemo(() => {
    const p = Math.pow(10, Math.floor(Math.log10(max)));
    return Math.ceil(max / p) * p;
  }, [max]);
  const x = (i: number) => pad.l + (data.length <= 1 ? 0 : (i / (data.length - 1)) * (W - pad.l - pad.r));
  const y = (v: number) => pad.t + (1 - v / niceMax) * (H - pad.t - pad.b);
  const path = data.map((d, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(d.value).toFixed(1)}`).join("");
  const area = data.length ? `${path}L${x(data.length - 1)},${y(0)}L${x(0)},${y(0)}Z` : "";
  const ticks = [0, niceMax / 2, niceMax];
  const labelEvery = Math.max(1, Math.ceil(data.length / 6));

  function onMove(e: React.PointerEvent) {
    const svg = ref.current;
    if (!svg || data.length === 0) return;
    const r = svg.getBoundingClientRect();
    const px = ((e.clientX - r.left) / r.width) * W;
    const i = Math.round(((px - pad.l) / (W - pad.l - pad.r)) * (data.length - 1));
    setHover(Math.max(0, Math.min(data.length - 1, i)));
  }

  return (
    <div style={{ position: "relative" }}>
      <svg ref={ref} viewBox={`0 0 ${W} ${H}`} className="adm-chart" role="img" aria-label={ariaLabel} onPointerMove={onMove} onPointerLeave={() => setHover(null)}>
        {ticks.map((t) => (
          <g key={t}>
            <line className="grid" x1={pad.l} x2={W - pad.r} y1={y(t)} y2={y(t)} />
            <text className="axis" x={pad.l - 6} y={y(t) + 4} textAnchor="end">
              {t >= 1000 ? `${Math.round(t / 100) / 10}k` : Math.round(t)}
            </text>
          </g>
        ))}
        {data.map((d, i) =>
          i % labelEvery === 0 || i === data.length - 1 ? (
            <text key={d.label} className="axis" x={x(i)} y={H - 6} textAnchor={i === 0 ? "start" : i === data.length - 1 ? "end" : "middle"}>
              {d.label}
            </text>
          ) : null
        )}
        <path className="area" d={area} />
        <path className="line" d={path} />
        {hover !== null && data[hover] && (
          <g>
            <line className="grid" x1={x(hover)} x2={x(hover)} y1={pad.t} y2={H - pad.b} style={{ stroke: "var(--border-strong)" }} />
            <circle className="dot" cx={x(hover)} cy={y(data[hover].value)} r={4.5} />
          </g>
        )}
      </svg>
      {hover !== null && data[hover] && (
        <div className="adm-chart-tip" style={{ left: `${(x(hover) / W) * 100}%`, top: `${(y(data[hover].value) / H) * 100}%` }}>
          <strong>{data[hover].value.toLocaleString()}</strong> {valueLabel} · {data[hover].label}
        </div>
      )}
    </div>
  );
}

/** Horizontal bar list — magnitude by category, direct-labelled. */
export function BarList({ data, max: maxIn, format = (n) => n.toLocaleString() }: { data: Array<Point & { href?: string }>; max?: number; format?: (n: number) => string }) {
  const max = maxIn ?? Math.max(1, ...data.map((d) => d.value));
  return (
    <div className="adm-bars">
      {data.map((d) => (
        <div key={d.label} className="adm-bar-row" title={`${d.label}: ${format(d.value)}`}>
          <span>{d.href ? <a href={d.href}>{d.label}</a> : d.label}</span>
          <div className="adm-bar-track">
            <div className="adm-bar-fill" style={{ width: `${(d.value / max) * 100}%` }} />
          </div>
          <span>{format(d.value)}</span>
        </div>
      ))}
    </div>
  );
}

/** Collapsible table view of chart data, for screen readers and exact numbers. */
export function DataTable({ data, labelHeader, valueHeader }: { data: Point[]; labelHeader: string; valueHeader: string }) {
  return (
    <details style={{ marginTop: 8 }}>
      <summary className="adm-row-sub" style={{ cursor: "pointer" }}>
        Show as table
      </summary>
      <table className="adm-table" style={{ marginTop: 6 }}>
        <thead>
          <tr>
            <th>{labelHeader}</th>
            <th className="num">{valueHeader}</th>
          </tr>
        </thead>
        <tbody>
          {data.map((d) => (
            <tr key={d.label}>
              <td>{d.label}</td>
              <td className="num">{d.value.toLocaleString()}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </details>
  );
}
