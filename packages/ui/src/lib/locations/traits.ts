import { isSameUpstream, locationOf, type WorkLocation } from './location';

interface LocationTraits {
  ownServer: boolean;
  foreignDisk: boolean;
  catalog: 'host' | 'host-project' | 'own';
  isolated: boolean;
  liveness: 'always' | 'space-list' | 'nodes-mark';
  windowedChildren: boolean;
  hostStatusSeed: boolean;
  preview: 'direct' | 'tunnel-isolated' | 'tunnel';
  warming: boolean;
}

const LOCAL: LocationTraits = Object.freeze({
  ownServer: false,
  foreignDisk: false,
  catalog: 'host',
  isolated: false,
  liveness: 'always',
  windowedChildren: true,
  hostStatusSeed: true,
  preview: 'direct',
  warming: true,
});

const SPACE: LocationTraits = Object.freeze({
  ownServer: true,
  foreignDisk: true,
  catalog: 'host-project',
  isolated: true,
  liveness: 'space-list',
  windowedChildren: false,
  hostStatusSeed: false,
  preview: 'tunnel-isolated',
  warming: false,
});

const NODE: LocationTraits = Object.freeze({
  ownServer: true,
  foreignDisk: true,
  catalog: 'own',
  isolated: false,
  liveness: 'nodes-mark',
  windowedChildren: false,
  hostStatusSeed: false,
  preview: 'tunnel',
  warming: true,
});

const traitsOfLocation = (location: WorkLocation): LocationTraits => {
  switch (location.kind) {
    case 'local': return LOCAL;
    case 'space': return SPACE;
    case 'node': return NODE;
  }
};

export const traitsOf = (directory: string | null | undefined): LocationTraits => traitsOfLocation(locationOf(directory));

export const sharesModelCatalog = (a: string | null | undefined, b: string | null | undefined): boolean => (
  isSameUpstream(a, b) || (traitsOf(a).catalog !== 'own' && traitsOf(b).catalog !== 'own')
);
