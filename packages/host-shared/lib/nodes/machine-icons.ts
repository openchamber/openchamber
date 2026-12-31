import { z } from 'zod';

export const machineIcon = z.enum([
  'laptop', 'monitor', 'tower', 'mini', 'server', 'cloud', 'cpu', 'terminal', 'container', 'globe',
  'apple', 'windows', 'linux', 'raspberry-pi', 'docker',
]);
