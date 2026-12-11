const BOOT_DEBOUNCE_MS = 1500

let bootingRoot = false
let bootedAt = 0

export function setBootingRoot(booting: boolean) {
  bootingRoot = booting
}

export function markBooted(at: number) {
  bootedAt = at
}

export function isRecentBoot() {
  return bootingRoot || Date.now() - bootedAt < BOOT_DEBOUNCE_MS
}
