import type { SeasonFinish } from '../../../lib/teamSuccess';
import {
  CHANNELS,
  CHANNEL_LABEL,
  FINISH_LABEL,
  type BuildingSeason,
  type Channel,
} from '../../../lib/rosterBuilding';

type SeasonSummary = Omit<BuildingSeason, 'players'>;

const W = 640;
const H = 240;
const PAD = { l: 36, r: 12, t: 12, b: 26 };
/** Extra room under the snap chart for the playoff-finish row. */
const FINISH_ROW = 18;
const plotW = W - PAD.l - PAD.r;
const plotH = H - PAD.t - PAD.b;

const pct = (v: number) => `${Math.round(v * 100)}%`;

export function ChannelLegend({ dead = false }: { dead?: boolean }) {
  return (
    <ul className="building-legend">
      {CHANNELS.map((c) => (
        <li key={c}>
          <span className={`building-swatch building-swatch--${c}`} />
          {CHANNEL_LABEL[c]}
        </li>
      ))}
      {dead && (
        <li>
          <span className="building-swatch building-swatch--dead" />
          Dead money (≈ estimate)
        </li>
      )}
    </ul>
  );
}

/**
 * Stacked area: each season's scrimmage snaps split by acquisition channel,
 * with the regular-season win rate drawn over it on the same 0–100% scale.
 */
export function SnapAreaChart({
  seasons,
  winPct,
  finish,
}: {
  seasons: SeasonSummary[];
  winPct: Map<number, number>;
  finish: Map<number, SeasonFinish>;
}) {
  if (seasons.length < 2) return null;
  const x = (i: number) => PAD.l + (i / (seasons.length - 1)) * plotW;
  const y = (v: number) => PAD.t + (1 - v) * plotH;
  const bands: Array<{ c: Channel; points: string }> = [];
  const base = seasons.map(() => 0);
  for (const c of CHANNELS) {
    const top = seasons.map((s, i) => base[i] + s.snapsByChannel[c]);
    const upper = top.map((v, i) => `${x(i)},${y(v)}`);
    const lower = base.map((v, i) => `${x(i)},${y(v)}`).reverse();
    bands.push({ c, points: [...upper, ...lower].join(' ') });
    top.forEach((v, i) => (base[i] = v));
  }
  const winPoints = seasons
    .map((s, i) =>
      winPct.has(s.year) ? `${x(i)},${y(winPct.get(s.year)!)}` : null,
    )
    .filter(Boolean)
    .join(' ');

  return (
    <svg
      className="building-chart"
      viewBox={`0 0 ${W} ${H + FINISH_ROW}`}
      role="img"
      aria-label="Share of snaps by how players were acquired, per season, with win rate and playoff finish"
    >
      {[0, 0.5, 1].map((v) => (
        <g key={v}>
          <line
            className="building-chart__grid"
            x1={PAD.l}
            x2={W - PAD.r}
            y1={y(v)}
            y2={y(v)}
          />
          <text className="building-chart__tick" x={PAD.l - 6} y={y(v) + 3}>
            {pct(v)}
          </text>
        </g>
      ))}
      {bands.map((b) => (
        <polygon
          key={b.c}
          className={`building-fill--${b.c}`}
          points={b.points}
        />
      ))}
      <polyline className="building-chart__win" points={winPoints} />
      {seasons.map((s, i) => (
        <g key={s.year}>
          {winPct.has(s.year) && (
            <circle
              className="building-chart__win-dot"
              cx={x(i)}
              cy={y(winPct.get(s.year)!)}
              r={3}
            >
              <title>
                {s.year}: {pct(winPct.get(s.year)!)} wins
              </title>
            </circle>
          )}
          <text
            className="building-chart__tick building-chart__tick--x"
            x={x(i)}
            y={H - 8}
          >
            {`'${String(s.year).slice(2)}`}
          </text>
          <FinishMark x={x(i)} year={s.year} finish={finish.get(s.year)} />
        </g>
      ))}
    </svg>
  );
}

function FinishMark({
  x,
  year,
  finish,
}: {
  x: number;
  year: number;
  finish: SeasonFinish | undefined;
}) {
  if (!finish) return null;
  return (
    <text
      className={`building-chart__finish building-chart__finish--${finish}`}
      x={x}
      y={H + FINISH_ROW - 6}
    >
      {FINISH_LABEL[finish].short}
      <title>
        {year}: {FINISH_LABEL[finish].long}
      </title>
    </text>
  );
}

/**
 * Per channel: share of the cap spent (grey) against share of the snaps played
 * (colour). A colour bar longer than its grey bar is cheap production.
 */
export function ValueBars({
  snaps,
  cap,
}: {
  snaps: Record<Channel, number>;
  cap: Record<Channel, number>;
}) {
  const max = Math.max(...CHANNELS.flatMap((c) => [snaps[c], cap[c]]), 0.01);
  return (
    <div className="building-bars">
      {CHANNELS.map((c) => (
        <div className="building-bars__row" key={c}>
          <div className="building-bars__label">{CHANNEL_LABEL[c]}</div>
          <div className="building-bars__tracks">
            <div className="building-bars__track">
              <span
                className="building-bars__bar building-bars__bar--cap"
                style={{ width: `${(cap[c] / max) * 100}%` }}
              />
              <span className="building-bars__value mono">
                {pct(cap[c])} of cap
              </span>
            </div>
            <div className="building-bars__track">
              <span
                className={`building-bars__bar building-fill--${c}`}
                style={{ width: `${(snaps[c] / max) * 100}%` }}
              />
              <span className="building-bars__value mono">
                {pct(snaps[c])} of snaps
              </span>
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}

/** Per season: cap spent by channel, plus estimated dead money on top. */
export function CapStackChart({ seasons }: { seasons: SeasonSummary[] }) {
  if (seasons.length === 0) return null;
  const maxTotal = Math.max(
    1,
    ...seasons.map(
      (s) => CHANNELS.reduce((a, c) => a + s.capByChannel[c], 0) + s.deadCapPct,
    ),
  );
  const slot = plotW / seasons.length;
  const barW = Math.min(28, slot * 0.7);
  const y = (v: number) => PAD.t + (1 - v / maxTotal) * plotH;
  return (
    <svg
      className="building-chart"
      viewBox={`0 0 ${W} ${H}`}
      role="img"
      aria-label="Salary cap spent per season by how players were acquired, with estimated dead money"
    >
      {[0, 0.5, 1].map((v) => (
        <g key={v}>
          <line
            className="building-chart__grid"
            x1={PAD.l}
            x2={W - PAD.r}
            y1={y(v)}
            y2={y(v)}
          />
          <text className="building-chart__tick" x={PAD.l - 6} y={y(v) + 3}>
            {pct(v)}
          </text>
        </g>
      ))}
      {seasons.map((s, i) => {
        const cx = PAD.l + slot * i + slot / 2;
        let acc = 0;
        const segs = [
          ...CHANNELS.map((c) => ({ key: c, v: s.capByChannel[c] })),
          { key: 'dead', v: s.deadCapPct },
        ];
        return (
          <g key={s.year}>
            {segs.map(({ key, v }) => {
              const y0 = y(acc);
              acc += v;
              return (
                <rect
                  key={key}
                  className={`building-fill--${key}`}
                  x={cx - barW / 2}
                  y={y(acc)}
                  width={barW}
                  height={Math.max(0, y0 - y(acc))}
                >
                  <title>
                    {s.year} ·{' '}
                    {key === 'dead'
                      ? 'Dead money ≈'
                      : CHANNEL_LABEL[key as Channel]}{' '}
                    {pct(v)}
                  </title>
                </rect>
              );
            })}
            <text
              className="building-chart__tick building-chart__tick--x"
              x={cx}
              y={H - 8}
            >
              {`'${String(s.year).slice(2)}`}
            </text>
          </g>
        );
      })}
    </svg>
  );
}
