'use client';

import { useEffect, useState } from 'react';
import { User } from 'lucide-react';

type AvatarSize = 'xs' | 'sm' | 'md' | 'lg' | 'xl';

const SIZE_CLASSES: Record<AvatarSize, string> = {
  xs: 'h-6 w-6 text-xs rounded-full',
  sm: 'h-7 w-7 text-xs rounded-full',
  md: 'h-10 w-10 text-sm rounded-2xl',
  lg: 'h-12 w-12 text-lg rounded-2xl',
  xl: 'h-16 w-16 text-xl rounded-2xl',
};

export function UserAvatar({
  src,
  name,
  size = 'sm',
  showGuestIcon = false,
  className = '',
}: {
  src?: string | null;
  name?: string | null;
  size?: AvatarSize;
  showGuestIcon?: boolean;
  className?: string;
}) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  const initial = name?.trim().charAt(0).toUpperCase() || '';
  const sizeClass = SIZE_CLASSES[size];

  if (src && !failed) {
    return (
      <span
        className={`relative inline-flex shrink-0 overflow-hidden bg-brand-100 ring-1 ring-surface-border ${sizeClass} ${className}`}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={src}
          alt={name ? `${name} profile picture` : 'Profile picture'}
          onError={() => setFailed(true)}
          className="h-full w-full object-cover"
        />
      </span>
    );
  }

  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center bg-brand-100 font-bold text-brand-700 ${sizeClass} ${className}`}
    >
      {initial || (showGuestIcon ? <User className="h-3.5 w-3.5" /> : '?')}
    </span>
  );
}
