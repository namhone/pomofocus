import React, { createContext, useContext, useEffect, useState, useMemo } from 'react';
import { useLayoutStore } from '../stores/useLayoutStore';

export interface RouteMatch {
  pathname: string;
  path: string;
  params: Record<string, string>;
  search: string;
  searchParams: URLSearchParams;
}

export interface RouterContextType {
  currentPath: string;
  routeMatch: RouteMatch;
  currentRoute: RouteMatch;
  navigate: (to: string, options?: { replace?: boolean }) => void;
}

const RouterContext = createContext<RouterContextType | null>(null);

export function normalizePath(pathname: string): string {
  if (!pathname || pathname === '/') return '/';
  const clean = pathname.length > 1 && pathname.endsWith('/') ? pathname.slice(0, -1) : pathname;
  return clean || '/';
}

function parsePath(pathname: string): { normalized: string; params: Record<string, string> } {
  // Chuẩn hóa đường dẫn: bỏ trailing slash nếu không phải '/'
  const clean = normalizePath(pathname);

  // Khớp pattern /rooms/:roomId
  const roomMatch = clean.match(/^\/rooms\/([^/]+)/);
  if (roomMatch) {
    return {
      normalized: '/rooms/:roomId',
      params: { roomId: decodeURIComponent(roomMatch[1]) }
    };
  }

  return {
    normalized: clean || '/',
    params: {}
  };
}

export const RouterProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [currentPath, setCurrentPath] = useState<string>(() => {
    if (typeof window !== 'undefined') {
      return normalizePath(window.location.pathname || '/');
    }
    return '/';
  });

  const [search, setSearch] = useState<string>(() => {
    if (typeof window !== 'undefined') {
      return window.location.search || '';
    }
    return '';
  });

  useEffect(() => {
    const handlePopState = () => {
      setCurrentPath(normalizePath(window.location.pathname || '/'));
      setSearch(window.location.search || '');
    };

    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const navigate = (to: string, options?: { replace?: boolean }) => {
    if (typeof window === 'undefined') return;

    const [newPath, newSearch = ''] = to.split('?');
    const normalized = normalizePath(newPath || '/');
    const formattedSearch = newSearch ? `?${newSearch}` : '';

    if (options?.replace) {
      window.history.replaceState({}, '', `${normalized}${formattedSearch}`);
    } else {
      window.history.pushState({}, '', `${normalized}${formattedSearch}`);
    }

    const isReducedMotionEnabled = () => {
      if (typeof window.matchMedia !== 'function') return false;
      const reduceQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
      if (!reduceQuery?.matches) return false;
      const noPrefQuery = window.matchMedia('(prefers-reduced-motion: no-preference)');
      if (noPrefQuery?.matches === true) return false;
      return true;
    };
    const prefersReducedMotion = isReducedMotionEnabled();
    const scrollBehavior: ScrollBehavior = prefersReducedMotion ? 'auto' : 'smooth';
    const isEcoMode = useLayoutStore.getState().isEcoMode;

    const commitNavigation = () => {
      setCurrentPath(normalized);
      setSearch(formattedSearch);
    };

    if (
      typeof document !== 'undefined' &&
      typeof (document as any).startViewTransition === 'function' &&
      !prefersReducedMotion &&
      !isEcoMode
    ) {
      (document as any).startViewTransition(commitNavigation);
    } else {
      commitNavigation();
    }

    if (typeof document !== 'undefined') {
      const rootEl = document.getElementById('root');
      if (rootEl && typeof rootEl.scrollTo === 'function') {
        rootEl.scrollTo({ top: 0, behavior: scrollBehavior });
      }
    }
    if (typeof window.scrollTo === 'function') {
      window.scrollTo({ top: 0, behavior: scrollBehavior });
    }
  };

  const routeMatch = useMemo<RouteMatch>(() => {
    const { params } = parsePath(currentPath);
    return {
      pathname: currentPath,
      path: currentPath,
      params,
      search,
      searchParams: new URLSearchParams(search)
    };
  }, [currentPath, search]);

  return (
    <RouterContext.Provider value={{ currentPath, routeMatch, currentRoute: routeMatch, navigate }}>
      {children}
    </RouterContext.Provider>
  );
};

export function useRouter(): RouterContextType {
  const context = useContext(RouterContext);
  if (!context) {
    const rawPath = typeof window !== 'undefined' ? window.location.pathname : '/';
    const normPath = normalizePath(rawPath);
    const fallbackMatch: RouteMatch = {
      pathname: normPath,
      path: normPath,
      params: {},
      search: typeof window !== 'undefined' ? window.location.search : '',
      searchParams: new URLSearchParams()
    };
    return {
      currentPath: normPath,
      routeMatch: fallbackMatch,
      currentRoute: fallbackMatch,
      navigate: (to: string) => {
        if (typeof window !== 'undefined') {
          window.history.pushState({}, '', to);
          window.dispatchEvent(new PopStateEvent('popstate'));
        }
      }
    };
  }
  return context;
}

export const Link: React.FC<{
  href: string;
  className?: string;
  children: React.ReactNode;
  title?: string;
  onClick?: () => void;
}> = ({ href, className, children, title, onClick }) => {
  const { navigate } = useRouter();

  const handleClick = (e: React.MouseEvent<HTMLAnchorElement>) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) {
      return; // Cho phép mở tab mới bình thường
    }
    e.preventDefault();
    if (onClick) onClick();
    navigate(href);
  };

  return (
    <a href={href} onClick={handleClick} className={className} title={title}>
      {children}
    </a>
  );
};
