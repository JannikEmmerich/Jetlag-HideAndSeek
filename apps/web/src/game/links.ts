import type { AppInfo } from '@app/spiel';

/** Adressen, die andere Handys öffnen können */

function origin({ lanOrigin }: AppInfo): string {
  return lanOrigin ?? window.location.origin;
}

export function joinLink(info: AppInfo, code: string): string {
  return `${origin(info)}/b/${code}`;
}

/** Wer diese Adresse öffnet, spielt als diese Person weiter. */
export function personalLink(info: AppInfo, key: string): string {
  return `${origin(info)}/start/${key}`;
}

/** „localhost“ meint auf jedem Gerät das Gerät selbst, damit kommt niemand anderes ins Spiel. */
export function isReachable(link: string): boolean {
  return !['localhost', '127.0.0.1', '[::1]'].includes(new URL(link).hostname);
}
