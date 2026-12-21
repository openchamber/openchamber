export const GUEST_EXTENSION_ID = /^[a-z][a-z0-9-]*$/;

export const isGuestExtensionId = (value: string): boolean => GUEST_EXTENSION_ID.test(value);
