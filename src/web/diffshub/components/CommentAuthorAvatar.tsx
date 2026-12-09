// Adapted from pierrecomputer/pierre apps/diffshub/components/CommentAuthorAvatar.tsx (Apache-2.0).
// diffshub renders random stock avatars for fake reviewers; locally the author
// is real, so we render an initial in a tinted circle with the same frame.
import { cn } from '../lib/cn';

interface CommentAuthorAvatarProps {
  seed: string;
  className?: string;
}

function hue(seed: string) {
  let hash = 5381;
  for (let i = 0; i < seed.length; i++) hash = ((hash << 5) + hash + seed.charCodeAt(i)) >>> 0;
  return hash % 360;
}

export function CommentAuthorAvatar({ seed, className }: CommentAuthorAvatarProps) {
  const initial = (seed.trim()[0] ?? '?').toUpperCase();
  return (
    <div className="relative shrink-0 self-start after:absolute after:inset-0 after:z-10 after:block after:rounded-full after:border after:border-[rgb(0_0_0_/_0.1)] after:content-[''] dark:after:border-[rgb(255_255_255_/_0.1)]">
      <div
        aria-label={seed}
        className={cn(
          'flex size-8 items-center justify-center rounded-full text-[13px] font-semibold text-white',
          className
        )}
        style={{ background: `oklch(0.62 0.13 ${hue(seed)})` }}
      >
        {initial}
      </div>
    </div>
  );
}
