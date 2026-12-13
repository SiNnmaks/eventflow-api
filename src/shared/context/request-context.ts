import { AsyncLocalStorage } from 'node:async_hooks';

export interface RequestContext {
  businessProcessId: string;
  userId?: string;
}

export const requestContext = new AsyncLocalStorage<RequestContext>();

export function currentRequestContext(): RequestContext {
  return requestContext.getStore() ?? { businessProcessId: 'system' };
}
