import { iconSpriteData } from '@/components/icon/sprite';
import type { IconName } from '@/components/icon/icons';

const path = (name: IconName) => /\bd="([^"]+)"/.exec(iconSpriteData[name])?.[1] ?? '';
const withoutPart = (name: IconName, part: RegExp) => [path(name), path(name).replace(part, '')] as const;

const QUESTION = path('question');
const dot = (x: number, y: number, r: number) => `M${x - r} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0Z`;
const box = (x: number, y: number, width: number, height: number) => `M${x} ${y}h${width}v${height}h${-width}Z`;

export const GLYPH_PATHS = {
  circle: path('circle'),
  flowChart: path('flow-chart'),
  pullRequest: path('git-pull-request'),
  pulse: path('pulse'),
  shield: path('shield'),
  questionMark: QUESTION.slice(QUESTION.indexOf('M11 15H13')),
  shieldFill: 'M5 4.6V13.8Q5 16 6.8 17.1L12 20.6 17.2 17.1Q19 16 19 13.8V4.6L12 3Z',
  pulseDot: dot(12, 12, 5.6),
  nodes: [box(3, 3, 6, 6), 'M18 1.76L22.24 6 18 10.24 13.76 6Z', box(15, 15, 6, 6), dot(6, 18, 3.5)],
  eyes: dot(9, 13, 1.5) + dot(15, 13, 1.5),
  cursor: box(11, 19, 10, 2),
  sun: dot(8, 9, 2),
  branchTip: dot(18, 18, 3.5),
  hand: box(11, 8, 2, 6),
};

export const GLYPH_CUTS = {
  subagent: withoutPart('robot-2', /M9 14\.5.*$/),
  shell: withoutPart('terminal', /M10\.9999 19H.*$/),
  image: withoutPart('image', /M8 11C.*$/),
  extensionWait: withoutPart('timer', /M11 8H13V14H11V8Z/),
};
