import type { Notice, PushMessage } from '@app/spiel';
import { HttpError } from '../http-error.ts';
import { isPushService, type PushSender, type Recipient } from '../push.ts';
import type { GameStore } from './store.ts';

const TEST_MESSAGE: PushMessage = {
  title: 'Es klappt',
  body: 'So meldet sich die App, wenn sie zu ist.',
  tag: 'probe',
};

/** Merkt sich, welche Geräte Push-Nachrichten wollen, und verschickt sie. */
export class Notifier {
  private readonly store: GameStore;
  private readonly push: PushSender;
  private readonly onError: (message: string) => void;

  constructor(store: GameStore, push: PushSender, onError: (message: string) => void) {
    this.store = store;
    this.push = push;
    this.onError = onError;
  }

  subscribe(game: string, player: string, recipient: Recipient): void {
    if (!isPushService(recipient.endpoint)) {
      throw new HttpError(400, 'Den Push-Dienst dieses Browsers kennt der Server nicht.');
    }
    this.store.addRecipient(game, player, recipient);
  }

  unsubscribe(game: string, player: string, endpoint: string): void {
    if (this.deviceOf(game, player, endpoint)) this.store.removeRecipient(endpoint);
    this.store.tidyUp();
  }

  /** Verschickt eine Nachricht, ohne auf die Dienste zu warten. */
  notify(game: string, { to, ...message }: Notice): void {
    for (const player of to) {
      for (const recipient of this.store.recipients(game, player)) {
        void this.deliver(recipient, message);
      }
    }
  }

  /** Schickt eine Probe an ein Gerät. Das Ergebnis ist null oder eine Meldung für die Person. */
  async test(game: string, player: string, endpoint: string): Promise<string | null> {
    const recipient = this.deviceOf(game, player, endpoint);
    const sent = recipient !== undefined && (await this.deliver(recipient, TEST_MESSAGE));
    return sent ? null : 'Die Probe ging nicht raus. Schalte die Benachrichtigungen aus und wieder ein.';
  }

  private deviceOf(game: string, player: string, endpoint: string): Recipient | undefined {
    return this.store.recipients(game, player).find((r) => r.endpoint === endpoint);
  }

  private async deliver(recipient: Recipient, message: PushMessage): Promise<boolean> {
    const delivery = await this.push.send(recipient, message);
    // Der Server fährt gerade herunter, die Datenbank ist vielleicht schon zu.
    if (this.push.isClosed) return false;
    if (delivery === 'gone') {
      this.store.removeRecipient(recipient.endpoint);
      this.store.tidyUp();
    } else if (delivery !== 'sent') {
      this.onError(`Eine Push-Nachricht ging nicht raus. ${delivery.failed}`);
    }
    return delivery === 'sent';
  }
}
