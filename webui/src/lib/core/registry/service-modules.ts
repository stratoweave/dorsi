import { module as ipFabricLink } from '$lib/modules/ip-fabric-link/manifest';
import { module as ipFabricServer } from '$lib/modules/ip-fabric-server/manifest';
import { module as ipFabricSwitch } from '$lib/modules/ip-fabric-switch/manifest';

import type { AnyServiceModule, ServiceModuleMeta } from '$lib/core/registry/types';

// In the order of the left menu: the switches first, then what joins them
export const serviceModules = {
  'ip-fabric-switch': ipFabricSwitch,
  'ip-fabric-link': ipFabricLink,
  'ip-fabric-server': ipFabricServer
} satisfies Record<string, AnyServiceModule>;

export function listServiceModules(): AnyServiceModule[] {
  return Object.values(serviceModules);
}

export function listServiceModuleMeta(): ServiceModuleMeta[] {
  return listServiceModules().map(({ id, title, collectionLabel, description, navLabel, navIcon }) => ({
    id,
    title,
    collectionLabel,
    description,
    navLabel: navLabel ?? title,
    navIcon: navIcon ?? 'services'
  }));
}

export function getServiceModule(moduleId: string): AnyServiceModule | null {
  return serviceModules[moduleId as keyof typeof serviceModules] ?? null;
}

export function getServiceModuleOrThrow(moduleId: string): AnyServiceModule {
  const module = getServiceModule(moduleId);
  if (!module) {
    throw new Error(`Unknown service module: ${moduleId}`);
  }
  return module;
}
