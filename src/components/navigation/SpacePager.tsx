import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import type { SpaceIndex } from '@/types/database';
import './SpacePager.css';

interface SpacePagerProps {
  activeIndex: SpaceIndex;
  isLocked: boolean;
  onChangeIndex: (next: SpaceIndex) => void;
  renderSpace: (index: SpaceIndex) => ReactNode;
  leftRailOverlay?: ReactNode;
}

const SPACES: SpaceIndex[] = [1, 2, 3, 4, 5];

function wrapSpaceIndex(index: number): SpaceIndex {
  if (index < 1) return 5;
  if (index > 5) return 1;
  return index as SpaceIndex;
}

export function SpacePager({
  activeIndex,
  isLocked,
  onChangeIndex,
  renderSpace,
  leftRailOverlay,
}: SpacePagerProps) {
  const [dragY, setDragY] = useState(0);
  const [isDragging, setIsDragging] = useState(false);

  const startYRef = useRef<number | null>(null);
  const startTimeRef = useRef<number>(0);
  const capturedRef = useRef<boolean>(false);

  const goNext = useCallback(() => {
    onChangeIndex(wrapSpaceIndex(activeIndex + 1));
  }, [activeIndex, onChangeIndex]);

  const goPrev = useCallback(() => {
    onChangeIndex(wrapSpaceIndex(activeIndex - 1));
  }, [activeIndex, onChangeIndex]);

  // Keyboard navigation on desktop
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (isLocked) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;

      if (e.key === 'ArrowDown' || e.key === 'PageDown') {
        e.preventDefault();
        goNext();
      } else if (e.key === 'ArrowUp' || e.key === 'PageUp') {
        e.preventDefault();
        goPrev();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isLocked, goNext, goPrev]);

  const handleRailPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (isLocked) return;
    startYRef.current = e.clientY;
    startTimeRef.current = Date.now();
    capturedRef.current = false;
    setIsDragging(true);
    setDragY(0);
  };

  const handleRailPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDragging || startYRef.current === null || isLocked) return;
    const dy = e.clientY - startYRef.current;
    if (!capturedRef.current && Math.abs(dy) > 6) {
      capturedRef.current = true;
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // Ignore if pointer already released
      }
    }
    if (capturedRef.current) {
      setDragY(dy * 0.65);
    }
  };

  const handleRailPointerUp = () => {
    if (!isDragging || startYRef.current === null) return;
    const elapsed = Math.max(1, Date.now() - startTimeRef.current);
    const velocity = Math.abs(dragY) / elapsed;

    if (capturedRef.current && (Math.abs(dragY) > 42 || (Math.abs(dragY) > 18 && velocity > 0.3))) {
      if (dragY < 0) goNext();
      else goPrev();
    }

    startYRef.current = null;
    capturedRef.current = false;
    setIsDragging(false);
    setDragY(0);
  };

  // All 5 spaces stay mounted (keep-alive) for instant, zero-lag switching
  const offsetPercent = -(activeIndex - 1) * 20;

  return (
    <div className="space-pager">
      {!isLocked && (
        <div
          className="space-left-rail"
          onPointerDown={handleRailPointerDown}
          onPointerMove={handleRailPointerMove}
          onPointerUp={handleRailPointerUp}
          onPointerCancel={handleRailPointerUp}
        >
          {leftRailOverlay}
        </div>
      )}

      <div
        className="space-pager-track"
        style={{
          transform: `translate3d(0, calc(${offsetPercent}% + ${dragY}px), 0)`,
          transition: isDragging
            ? 'none'
            : 'transform 380ms cubic-bezier(0.22, 1, 0.36, 1)',
        }}
      >
        {SPACES.map((idx) => (
          <section key={idx} className="space-pager-slide">
            {renderSpace(idx)}
          </section>
        ))}
      </div>
    </div>
  );
}
