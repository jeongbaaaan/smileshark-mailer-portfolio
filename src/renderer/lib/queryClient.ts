import { QueryClient } from '@tanstack/react-query';

/**
 * TanStack Query 클라이언트 — 캐시 + invalidate 흐름의 단일 소스.
 *
 * 단독 사용자/데스크톱 앱이므로 stale time을 짧게 유지해 일관성 우선.
 */
export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 5_000,
      refetchOnWindowFocus: false,
      retry: 1,
    },
    mutations: {
      retry: 0,
    },
  },
});
