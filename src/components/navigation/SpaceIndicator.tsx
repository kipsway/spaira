import type { SpaceIndex } from '@/types/database';
import './SpaceIndicator.css';

interface SpaceIndicatorProps {
  activeIndex: SpaceIndex;
  onSelect?: (index: SpaceIndex) => void;
}

const SPACES: SpaceIndex[] = [1, 2, 3, 4, 5];

export function SpaceIndicator({ activeIndex, onSelect }: SpaceIndicatorProps) {
  return (
    <nav className="space-indicator" aria-label="Навигация по пространствам">
      {SPACES.map((idx) => {
        const isActive = idx === activeIndex;
        return (
          <button
            key={idx}
            type="button"
            className={`space-indicator-dot ${isActive ? 'space-indicator-dot--active' : ''}`}
            onClick={() => onSelect?.(idx)}
            aria-label={`Пространство ${idx}`}
            aria-current={isActive ? 'page' : undefined}
          />
        );
      })}
    </nav>
  );
}
