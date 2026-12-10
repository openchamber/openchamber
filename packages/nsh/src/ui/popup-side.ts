export type PopupSide = "top" | "bottom";

const MIN_ROOM = 240;

export function choosePopupSide(
  preferred: PopupSide,
  trigger: { top: number; bottom: number },
  bounds: { top: number; bottom: number },
): PopupSide {
  const room = { top: trigger.top - bounds.top, bottom: bounds.bottom - trigger.bottom };
  const other = preferred === "top" ? "bottom" : "top";
  return room[preferred] < MIN_ROOM && room[other] > room[preferred] ? other : preferred;
}
