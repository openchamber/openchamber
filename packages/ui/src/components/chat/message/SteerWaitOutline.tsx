import { useRoundedBox } from '@/hooks/useRoundedBox';
import { steerOutlinePath, STEER_OUTLINE_DASHARRAY, STEER_OUTLINE_STROKE } from './steerOutlinePath';

export const SteerWaitOutline = () => {
  const [ref, box] = useRoundedBox<HTMLSpanElement>();
  const outline = box && box.width > 0 && box.height > 0 ? steerOutlinePath(box) : null;
  return (
    <span ref={ref} aria-hidden="true" className="pointer-events-none absolute -inset-px rounded-[inherit] text-foreground">
      {outline ? (
        <svg className="absolute inset-0 overflow-visible" width={box?.width} height={box?.height}>
          <path
            d={outline.d}
            pathLength={outline.pathLength}
            fill="none"
            strokeWidth={STEER_OUTLINE_STROKE}
            stroke="currentColor"
            strokeOpacity={0.28}
            strokeDasharray={STEER_OUTLINE_DASHARRAY}
          />
        </svg>
      ) : null}
    </span>
  );
};
