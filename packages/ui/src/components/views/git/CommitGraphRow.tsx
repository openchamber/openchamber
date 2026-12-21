import { trackColor, type GraphRow } from './commitGraph';

export function CommitGraphRow({ row, spacing, width, selected }: {
  row: GraphRow; spacing: number; width: number; selected: boolean;
}) {
  const x = (column: number) => 10 + column * spacing;
  const cx = x(row.column);
  const color = trackColor(row.track);
  const radius = Math.min(4, spacing * 0.38);
  const stroke = Math.min(2, spacing * 0.35);
  return (
    <svg aria-hidden="true" width={width} className="absolute inset-s-1 -top-px h-[calc(100%+2px)] overflow-visible rtl:scale-x-[-1]">
      <svg width="100%" height="100%" viewBox={`0 0 ${width} 60`} preserveAspectRatio="none" color="transparent">
        {row.segments.map(({ track, from, to, half }) => {
          const start = half === 'bottom' ? 30 : 0;
          const end = half === 'top' ? 30 : 60;
          const d = from === to ? `M${x(from)} ${start}V${end}`
            : `M${x(from)} ${start}C${x(from)} ${start + 17} ${x(to)} ${end - 17} ${x(to)} ${end}`;
          return (
            <g key={`${track}-${half}`} data-track={track} pointerEvents="stroke" className="transition-opacity duration-100" opacity={`var(--track-${track},var(--track-rest,1))`}>
              <path d={d} stroke={trackColor(track)} strokeWidth={`calc(${stroke}px * (1 + 0.5 * var(--track-${track}, 0)))`} vectorEffect="non-scaling-stroke" />
              <path d={d} stroke="transparent" strokeWidth={Math.min(9, spacing)} vectorEffect="non-scaling-stroke" />
            </g>
          );
        })}
      </svg>
      <g className="transition-opacity duration-100" opacity={`var(--track-${row.track},var(--track-rest,1))`}>
        {selected && <ellipse cx={cx} cy="50%" rx={radius + 3} ry={radius + 3} fill={color} fillOpacity=".2" stroke={color} />}
        <ellipse cx={cx} cy="50%" rx={radius} ry={radius} fill={row.merge ? 'var(--surface-background)' : color}
          stroke={row.merge ? color : 'var(--surface-background)'} strokeWidth={stroke * (row.merge ? 1 : 0.65)} />
      </g>
    </svg>
  );
}
