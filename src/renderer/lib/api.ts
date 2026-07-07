import type { ApiClient } from '@shared/api-contract';
import { HttpApiClient } from './HttpApiClient';

/**
 * 환경 감지 후 ApiClient 주입.
 *
 * 현재(Slice 0): 항상 HttpApiClient.
 * 향후(Slice 8): `window.api`가 존재하면 IpcApiClient 사용.
 */
function pickApiClient(): ApiClient {
  // Slice 8에서 다음 분기를 추가:
  // if (typeof window !== 'undefined' && (window as any).api) {
  //   return new IpcApiClient((window as any).api);
  // }
  return new HttpApiClient();
}

export const api: ApiClient = pickApiClient();
