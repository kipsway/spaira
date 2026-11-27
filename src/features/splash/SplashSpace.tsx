import { SplashCanvas } from '@/features/splash/SplashCanvas';
import type { Space } from '@/types/database';

interface SplashSpaceProps {
  space: Space;
  isActive: boolean;
}

export function SplashSpace({ space, isActive }: SplashSpaceProps) {
  const showTitle =
    space.splash_animation_type === 'none' ||
    Boolean((space.splash_config as { showTitle?: boolean } | undefined)?.showTitle ?? true);

  return (
    <div
      style={{
        position: 'relative',
        width: '100%',
        height: '100%',
        backgroundColor: '#000000',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        overflow: 'hidden',
      }}
    >
      <SplashCanvas preset={space.splash_animation_type} isActive={isActive} />

      {showTitle && (
        <div
          style={{
            position: 'relative',
            zIndex: 2,
            pointerEvents: 'none',
            fontSize: '1.375rem',
            fontWeight: 600,
            letterSpacing: '0.26em',
            color: '#ffffff',
            textShadow: '0 0 28px rgba(168, 85, 247, 0.75)',
            textAlign: 'center',
            padding: '0 32px',
          }}
        >
          {space.title}
        </div>
      )}
    </div>
  );
}
