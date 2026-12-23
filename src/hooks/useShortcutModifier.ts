'use client';

import { useEffect, useState } from 'react';

function detectMacPlatform() {
  if (typeof navigator === 'undefined') {
    return false;
  }

  const nav = navigator as Navigator & { userAgentData?: { platform?: string } };
  const platform = nav.userAgentData?.platform || navigator.platform || navigator.userAgent || '';
  return /mac|iphone|ipad|ipod/i.test(platform);
}

export function useShortcutModifier() {
  // Keep SSR and initial client render identical to avoid hydration mismatch.
  const [modifier, setModifier] = useState<'⌘' | 'Ctrl'>('Ctrl');

  useEffect(() => {
    if (detectMacPlatform()) {
      setModifier('⌘');
    }
  }, []);

  return modifier;
}
