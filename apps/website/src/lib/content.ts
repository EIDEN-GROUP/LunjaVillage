import { useCallback, useRef } from 'react';
import type { PublicProperty, PublicRatePlan, PublicUnitType } from '@lunja/contracts';
import { api } from './api';
import { useApi, type ApiResult } from './useApi';

interface Resource<T> {
  get(force?: boolean): Promise<T>;
  clear(): void;
}

/** Tiny in-memory cache with in-flight request de-duplication. */
function createResource<T>(loader: () => Promise<T>): Resource<T> {
  let cache: T | null = null;
  let inflight: Promise<T> | null = null;

  return {
    get(force = false): Promise<T> {
      if (cache !== null && !force) return Promise.resolve(cache);
      if (inflight && !force) return inflight;
      const request = loader().then(
        (value) => {
          cache = value;
          inflight = null;
          return value;
        },
        (error: unknown) => {
          inflight = null;
          throw error;
        },
      );
      inflight = request;
      return request;
    },
    clear() {
      cache = null;
      inflight = null;
    },
  };
}

const propertyResource = createResource<PublicProperty>(() => api<PublicProperty>('/public/property'));
const unitTypesResource = createResource<PublicUnitType[]>(() => api<PublicUnitType[]>('/public/unit-types'));
const ratePlansResource = createResource<PublicRatePlan[]>(() => api<PublicRatePlan[]>('/public/rate-plans'));

function useResource<T>(resource: Resource<T>): ApiResult<T> {
  const forceRef = useRef(false);
  const result = useApi<T>(() => {
    const force = forceRef.current;
    forceRef.current = false;
    return resource.get(force);
  }, []);
  const reload = useCallback(() => {
    forceRef.current = true;
    result.reload();
  }, [result.reload]);
  return { ...result, reload };
}

/** Property + public settings (check-in times, legal texts, deposit %, …). */
export function useProperty(): ApiResult<PublicProperty> {
  return useResource(propertyResource);
}

/** Active unit types ordered by the API. */
export function useUnitTypes(): ApiResult<PublicUnitType[]> {
  return useResource(unitTypesResource);
}

/** Active public rate plans ordered by the API. */
export function useRatePlans(): ApiResult<PublicRatePlan[]> {
  return useResource(ratePlansResource);
}

/** Reset cached public content (used when a hard refresh is needed). */
export function clearContentCache(): void {
  propertyResource.clear();
  unitTypesResource.clear();
  ratePlansResource.clear();
}
