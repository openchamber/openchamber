const MOVES = ['pointermove', 'pointerdown', 'wheel', 'touchstart', 'keydown'] as const;

let lastInputAt = 0;
let withoutPointer = false;

if (typeof window !== 'undefined') {
    const options = { capture: true, passive: true };
    for (const type of MOVES) window.addEventListener(type, () => { lastInputAt = performance.now(); }, options);
    window.addEventListener('pointerdown', () => { withoutPointer = false; }, options);
    window.addEventListener('click', (event) => { withoutPointer = event.detail === 0; }, options);
}

export const msSinceInput = (): number => performance.now() - lastInputAt;

export const pressedWithoutPointer = (): boolean => withoutPointer;
