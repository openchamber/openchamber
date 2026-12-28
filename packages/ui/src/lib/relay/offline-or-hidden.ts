import { isAppInBackground } from '../appActivity';

export const isOffline = (): boolean => typeof navigator !== 'undefined' && navigator.onLine === false;

export const isOfflineOrHidden = (): boolean => isOffline() || isAppInBackground();
