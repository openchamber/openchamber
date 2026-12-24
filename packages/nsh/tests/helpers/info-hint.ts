/**
 * React's fixtures name the Settings info button `X-info` and its popup `X-info-tooltip` or `X-info-content`.
 * NSH's shared hint names them `X-info-trigger` and `X-info-popup`. Other ids pass through.
 */
export function infoHintID(reactID: string) {
  return reactID.replace(/-info$/, "-info-trigger").replace(/-info-(tooltip|content)$/, "-info-popup");
}
