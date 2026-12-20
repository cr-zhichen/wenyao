import type { YaoResult } from '@/domain/liuyao';

interface HexagramGlyphProps {
  /** 从初爻(0)到上爻(5)的阴阳序列 */
  bits: readonly boolean[];
  /** 动爻信息（可选，仅本卦展示 ○ / ×） */
  changingMap?: ReadonlyMap<number, 'old_yang' | 'old_yin'>;
  width?: number;
}

export function HexagramGlyph({ bits, changingMap, width = 84 }: HexagramGlyphProps) {
  const rowHeight = 11;
  const barHeight = 5.5;
  const height = 6 * rowHeight;
  const gap = 14;
  const half = (width - gap) / 2;
  // 左右对称留白：保证六条爻线始终与上下文字严格中轴对齐，动爻标记落在右侧留白区
  const sideGutter = 18;
  const totalWidth = width + sideGutter * 2;

  return (
    <svg
      width={totalWidth}
      height={height}
      viewBox={`0 0 ${totalWidth} ${height}`}
      style={{ display: 'block' }}
      aria-hidden="true"
    >
      {[5, 4, 3, 2, 1, 0].map((yaoIdx, visualRow) => {
        const isYang = bits[yaoIdx];
        const y = visualRow * rowHeight + (rowHeight - barHeight) / 2;
        const changingKind = changingMap?.get(yaoIdx);
        const fill = changingKind ? '#b91c1c' : '#262420';
        const x0 = sideGutter;

        return (
          <g key={yaoIdx}>
            {isYang ? (
              <rect x={x0} y={y} width={width} height={barHeight} rx={1.5} fill={fill} />
            ) : (
              <>
                <rect x={x0} y={y} width={half} height={barHeight} rx={1.5} fill={fill} />
                <rect x={x0 + half + gap} y={y} width={half} height={barHeight} rx={1.5} fill={fill} />
              </>
            )}
            {changingKind === 'old_yang' && (
              <circle
                cx={x0 + width + 10}
                cy={y + barHeight / 2}
                r={3.2}
                fill="none"
                stroke="#b91c1c"
                strokeWidth={1.5}
              />
            )}
            {changingKind === 'old_yin' && (
              <g stroke="#b91c1c" strokeWidth={1.5} strokeLinecap="round">
                <line
                  x1={x0 + width + 7.2}
                  y1={y + 0.5}
                  x2={x0 + width + 12.8}
                  y2={y + barHeight - 0.5}
                />
                <line
                  x1={x0 + width + 12.8}
                  y1={y + 0.5}
                  x2={x0 + width + 7.2}
                  y2={y + barHeight - 0.5}
                />
              </g>
            )}
          </g>
        );
      })}
    </svg>
  );
}

export function SingleYaoBar({ yao }: { yao: YaoResult }) {
  const width = 76;
  const barHeight = 7;
  const gap = 14;
  const half = (width - gap) / 2;
  const sideGutter = 14;
  const totalWidth = width + sideGutter * 2;
  const fill = yao.isChanging ? '#b91c1c' : '#262420';
  const x0 = sideGutter;

  return (
    <svg
      width={totalWidth}
      height={14}
      viewBox={`0 0 ${totalWidth} 14`}
      style={{ display: 'block' }}
      aria-hidden="true"
    >
      {yao.isYang ? (
        <rect x={x0} y={3.5} width={width} height={barHeight} rx={1.5} fill={fill} />
      ) : (
        <>
          <rect x={x0} y={3.5} width={half} height={barHeight} rx={1.5} fill={fill} />
          <rect x={x0 + half + gap} y={3.5} width={half} height={barHeight} rx={1.5} fill={fill} />
        </>
      )}
      {yao.kind === 'old_yang' && (
        <circle cx={x0 + width + 10} cy={7} r={3.6} fill="none" stroke="#b91c1c" strokeWidth={1.6} />
      )}
      {yao.kind === 'old_yin' && (
        <g stroke="#b91c1c" strokeWidth={1.6} strokeLinecap="round">
          <line x1={x0 + width + 7} y1={4} x2={x0 + width + 13} y2={10} />
          <line x1={x0 + width + 13} y1={4} x2={x0 + width + 7} y2={10} />
        </g>
      )}
    </svg>
  );
}
