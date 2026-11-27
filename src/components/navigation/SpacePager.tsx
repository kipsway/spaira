import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import type { SpaceIndex } from '@/types/database';
import './SpacePager.css';

interface SpacePagerProps {
  activeIndex: SpaceIndex;
  isLocked: boolean;
  onChangeIndex: (next: SpaceIndex) => void;
  renderSpace: (index: SpaceIndex) => ReactNode;
}

function wrapSpaceIndex(index: number): SpaceIndex {
  if (index < 1) return 5;
  if (index > 5) return 1;
  return index as SpaceIndex;
}

function findScrollContainer(target: EventTarget | null): HTMLElement | null {
  let el = target instanceof HTMLElement ? target : null;
  while (el) {
    if (el.dataset.scrollContainer === 'true') {
      return el;
    }
    el = el.parentElement;
  }
  return null;
}

export function SpacePager({
  activeIndex,
  isLocked,
  onChangeIndex,
  renderSpace,
}: SpacePagerProps) {
  const [dragY, setDragY] = useState(0);
  const [animatingTo, setAnimatingTo] = useState<'next' | 'prev' | 'reset' | null>(null);

  const touchStartY = useRef<number | null>(null);
  const touchStartX = useRef<number | null>(null);
  const touchStartTime = useRef<number>(0);
  const scrollContainerRef = useRef<HTMLElement | null>(null);
  const canSwipeRef = useRef<boolean>(false);
  const wheelLockRef = useRef<number>(0);

  const prevIndex = wrapSpaceIndex(activeIndex - 1);
  const nextIndex = wrapSpaceIndex(activeIndex + 1);

  const commitTransition = useCallback(
    (direction: 'next' | 'prev') => {
      if (animatingTo) return;
      setAnimatingTo(direction);
      setDragY(0);
      window.setTimeout(() => {
        onChangeIndex(direction === 'next' ? nextIndex : prevIndex);
        setAnimatingTo(null);
      }, 310);
    },
    [animatingTo, nextIndex, onChangeIndex, prevIndex]
  );

  // Keyboard navigation for desktop
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (isLocked || animatingTo) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;

      if (e.key === 'ArrowDown' || e.key === 'PageDown') {
        e.preventDefault();
        commitTransition('next');
      } else if (e.key === 'ArrowUp' || e.key === 'PageUp') {
        e.preventDefault();
        commitTransition('prev');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isLocked, animatingTo, commitTransition]);

  const handleTouchStart = (e: React.TouchEvent) => {
    if (isLocked || animatingTo || e.touches.length !== 1) return;
    touchStartY.current = e.touches[0].clientY;
    touchStartX.current = e.touches[0].clientX;
    touchStartTime.current = Date.now();
    scrollContainerRef.current = findScrollContainer(e.target);
    canSwipeRef.current = false;
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    if (
      isLocked ||
      animatingTo ||
      touchStartY.current === null ||
      touchStartX.current === null ||
      e.touches.length !== 1
    ) {
      return;
    }

    const dy = e.touches[0].clientY - touchStartY.current;
    const dx = e.touches[0].clientX - touchStartX.current;

    // Ignore predominantly horizontal gestures
    if (!canSwipeRef.current && Math.abs(dx) > Math.abs(dy) && Math.abs(dx) > 10) {
      touchStartY.current = null;
      return;
    }

    const scroller = scrollContainerRef.current;
    if (scroller && !canSwipeRef.current) {
      const atTop = scroller.scrollTop <= 1;
      const atBottom = scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 2;
      const swipingUp = dy < -6; // Wants next space
      const swipingDown = dy > 6; // Wants prev space

      if ((swipingUp && !atBottom) || (swipingDown && !atTop)) {
        // Let inner container scroll normally
        return;
      }
    }

    if (Math.abs(dy) > 8) {
      canSwipeRef.current = true;
      setDragY(dy * 0.82);
    }
  };

  const handleTouchEnd = () => {
    if (isLocked || animatingTo || touchStartY.current === null) {
      touchStartY.current = null;
      return;
    }

    const elapsed = Math.max(1, Date.now() - touchStartTime.current);
    const velocity = Math.abs(dragY) / elapsed;
    const thresholdReached = Math.abs(dragY) > 64 || (Math.abs(dragY) > 24 && velocity > 0.35);

    if (canSwipeRef.current && thresholdReached) {
      commitTransition(dragY < 0 ? 'next' : 'prev');
    } else if (dragY !== 0) {
      setAnimatingTo('reset');
      setDragY(0);
      window.setTimeout(() => setAnimatingTo(null), 260);
    }

    touchStartY.current = null;
    touchStartX.current = null;
    canSwipeRef.current = false;
  };

  const handleWheel = (e: React.WheelEvent) => {
    if (isLocked || animatingTo) return;
    const now = Date.now();
    if (now - wheelLockRef.current < 480) return;

    const scroller = findScrollContainer(e.target);
    if (scroller) {
      const atTop = scroller.scrollTop <= 1;
      const atBottom = scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 2;
      if ((e.deltaY > 0 && !atBottom) || (e.deltaY < 0 && !atTop)) {
        return;
      }
    }

    if (Math.abs(e.deltaY) > 36) {
      wheelLockRef.current = now;
      commitTransition(e.deltaY > 0 ? 'next' : 'prev');
    }
  };

  // Track position:
  // -33.3333% = middle slot (activeIndex)
  //  0%        = top slot (prevIndex)
  // -66.6666% = bottom slot (nextIndex)
  let basePercent = -33.333333;
  if (animatingTo === 'next') basePercent = -66.666667;
  if (animatingTo === 'prev') basePercent = 0;

  const isTransitioning = animatingTo !== null;

  return (
    <div
      className="space-pager"
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
      onTouchCancel={handleTouchEnd}
      onWheel={handleWheel}
    >
      <div
        className="space-pager-track"
        style={{
          transform: `translate3d(0, calc(${basePercent}% + ${dragY}px), 0)`,
          transition: isTransitioning ? 'transform 310ms var(--ease-spring)' : 'none',
        }}
      >
        <section className="space-pager-slide" aria-hidden="true">
          {renderSpace(prevIndex)}
        </section>
        <section className="space-pager-slide">{renderSpace(activeIndex)}</section>
        <section className="space-pager-slide" aria-hidden="true">
          {renderSpace(nextIndex)}
        </section>
      </div>
    </div>
  );
}
