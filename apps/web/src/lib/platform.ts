/** Was das Gerät kann. Vor allem iPhones brauchen an ein paar Stellen einen anderen Weg. */

export function isIos(): boolean {
  // iPads geben sich als Mac aus, haben aber einen Touchscreen.
  const pretendsToBeMac = navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1;
  return /iPhone|iPad|iPod/.test(navigator.userAgent) || pretendsToBeMac;
}

/** true, wenn die App vom Home-Bildschirm gestartet wurde */
export function isInstalled(): boolean {
  const { standalone } = navigator as { standalone?: boolean };
  return standalone === true || window.matchMedia('(display-mode: standalone)').matches;
}

/** In der installierten App hält iOS das Display erst ab Version 18.4 wach. */
export function canKeepAwake(): boolean {
  if (!('wakeLock' in navigator)) return false;
  const version = /OS (\d+)_(\d+)/.exec(navigator.userAgent);
  if (!version || !isIos() || !isInstalled()) return true;
  const [major, minor] = [Number(version[1]), Number(version[2])];
  return major > 18 || (major === 18 && minor >= 4);
}
