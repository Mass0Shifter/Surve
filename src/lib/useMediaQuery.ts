import { useEffect, useState } from 'react';

/** Reactive CSS media query. */
export function useMediaQuery(query: string): boolean {
  const get = () => (typeof window !== 'undefined' && window.matchMedia ? window.matchMedia(query).matches : false);
  const [matches, setMatches] = useState<boolean>(get);
  useEffect(() => {
    const mql = window.matchMedia(query);
    const onChange = () => setMatches(mql.matches);
    onChange();
    mql.addEventListener('change', onChange);
    return () => mql.removeEventListener('change', onChange);
  }, [query]);
  return matches;
}

/** Phone-sized screens: the workspace switches to a single-pane layout with a bottom tab bar. */
export const PHONE_QUERY = '(max-width: 767px)';
/** Tablets / small laptops: sidebars start narrower and the inspector starts collapsed. */
export const COMPACT_QUERY = '(max-width: 1100px)';
