import { z } from 'zod';

/**
 * Wohin eine Push-Nachricht geht, so wie der Browser es mit `PushSubscription.toJSON()` angibt.
 * Mit den beiden Schlüsseln verschlüsselt der Server, lesen kann es nur dieser Browser.
 */
export const pushTargetSchema = z.object({
  endpoint: z.url({ protocol: /^https$/ }).max(1000),
  keys: z.object({
    p256dh: z.string().regex(/^[\w-]{87}$/),
    auth: z.string().regex(/^[\w-]{22}$/),
  }),
});

export type PushTarget = z.infer<typeof pushTargetSchema>;

/** Was der Browser im Hintergrund bekommt und anzeigt */
export interface PushMessage {
  title: string;
  body: string;
  /** Eine neue Nachricht ersetzt die letzte mit derselben Kennung. */
  tag: string;
}
