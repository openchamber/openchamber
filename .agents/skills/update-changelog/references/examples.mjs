// Coordinates in the approved 220 × 112 header. The preview renders the app's own grid and edge fade.
const cube = (x, y, scale, tone) => {
  const transform = `translate(${x} ${y}) scale(${scale})`;
  return [
    { d: 'M0 -48L41.568 -24V24L0 48L-41.568 24V-24Z', stroke: tone, width: 2.2, fill: 'paper', transform },
    { d: 'M-41.568 -24V24L0 0L41.568 24V-24L0 -48Z', stroke: tone, width: 2.2, fill: tone, opacity: .15, transform },
    { d: 'M-41.568 -24L0 0L41.568 -24M0 0V48', stroke: tone, width: 2.2, transform },
    { d: 'M0 -43.2L33.254 -24L0 -4.8L-33.254 -24Z', stroke: 'none', fill: tone, opacity: .22, transform },
    { d: 'M0 -37.92L24.109 -24L0 -10.08L-24.109 -24Z', stroke: 'none', fill: tone, opacity: .27, transform },
    { d: 'M0 -32.64L14.964 -24L0 -15.36L-14.964 -24Z', stroke: 'none', fill: tone, opacity: .85, transform },
  ];
};

const squads = {
  icons: ['team', 'terminal', 'group'],
  paths: [
    { d: 'M0 72L56 40L112 72L168 40L224 72M70 96L112 72L154 96', width: 1, opacity: .86, dashed: true },
    ...cube(112, 46, .62, 'accent'),
    ...[[56, 36], [168, 36], [70, 85], [154, 85]].flatMap(([x, y]) => cube(x, y, .24, 'muted')),
  ],
};

const voice = {
  icons: ['mic', 'chat-3', 'cpu'],
  paths: [
    ...[-1, 1].flatMap((side) => [3, 7, 14, 9, 4, 7, 3, 1].map((h, i) => ({
      d: `M${112 + side * (29 + i * 6)} ${50 - h}v${2 * h}`, stroke: 'muted', width: 1.5, opacity: .84 - i * .06,
    }))),
    { d: 'M100 32a12 12 0 0 1 24 0v19a12 12 0 0 1-24 0Z', fill: 'tint', width: 1.55 },
    { d: 'M92 48v3a20 20 0 0 0 40 0v-3M112 71v12M102 83h20', width: 1.65 },
    { d: 'M101 34h6m-6 6h6m-6 6h6', width: 1.2, opacity: .8 },
  ],
};

const board = 'translate(112 52) skewY(-10)';
const card = 'M-22 -26H22a5 5 0 0 1 5 5V21a5 5 0 0 1-5 5H-22a5 5 0 0 1-5-5V-21a5 5 0 0 1 5-5Z';
const overview = {
  icons: ['group', 'history', 'image'],
  paths: [
    ...[-1, 1].flatMap((s) => {
      const transform = `${board} translate(${s * 39} ${s * 4})`;
      return [
        { d: 'M-19 -19H19a4 4 0 0 1 4 4V15a4 4 0 0 1-4 4H-19a4 4 0 0 1-4-4V-15a4 4 0 0 1 4-4Z', stroke: 'muted', width: .9, fill: 'paper', transform },
        { d: 'M-15 -8h30m-30 7h21', stroke: 'muted', width: 1, opacity: .65, transform },
      ];
    }),
    { d: card, fill: 'paper', transform: board },
    { d: 'M-22 -25H22a4 4 0 0 1 4 4V21a4 4 0 0 1-4 4H-22a4 4 0 0 1-4-4V-21a4 4 0 0 1 4-4Z', fill: 'accent', stroke: 'none', opacity: .09, transform: board },
    ...[-12, 0, 12].flatMap((y, i) => {
      const transform = `${board} translate(-16 ${y})`;
      return [
        i < 2 ? { d: 'M-2 0l2 2 4-5', width: 1.35, transform } : { d: 'M-1.4 0a2.4 2.4 0 1 0 4.8 0a2.4 2.4 0 1 0-4.8 0', width: 1.1, transform },
        { d: `M10 0h${[23, 16, 20][i]}`, width: 1.6, opacity: .7, transform },
      ];
    }),
  ],
};

const transform = 'translate(115 70) rotate(-45)';
const pencil = 'M0 0L10 -6H50Q53 -6 53 -3V3Q53 6 50 6H10Z';
const edit = {
  icons: ['edit', 'computer', 'chat-3'],
  paths: [
    { d: 'M85 30H135Q141 30 141 36V65Q141 71 135 71H100L86 82V71H85Q79 71 79 65V36Q79 30 85 30Z', stroke: 'muted', width: 1.1, fill: 'paper' },
    { d: 'M90 43h34M90 51h23', stroke: 'muted', width: 1.25, opacity: .76 },
    { d: pencil, stroke: 'paper', width: 6, fill: 'paper', transform },
    { d: pencil, fill: 'tint', transform },
    { d: 'M10 -6V6M43 -6V6M0 0L4 -2V2Z', width: 1.15, fill: 'accent', transform },
  ],
};

export const examples = { '2.11.1': squads, '2.11.0': voice, '2.10.2': overview, '2.10.1': edit };
