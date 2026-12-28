export const terminalLineHeight = (fontSize: number, ratio: number) => Math.round(Math.round(fontSize * 1.35) * ratio) / ratio;

export const roomBelowRows = (room: number, lineHeight: number) => Math.max(0, room - Math.floor(room / lineHeight + 0.01) * lineHeight);
