import { Component, type ReactNode } from 'react';
import { Button, Notice } from './controls.tsx';
import { Page } from './page.tsx';

/**
 * Zeigt nach einem Fehler in der Oberfläche einen Ausweg statt einer leeren Seite. Das passiert
 * auch, wenn ein Teil der App nicht ankommt und load-part.ts sich nicht zu helfen weiß.
 */
export class CrashGuard extends Component<{ children: ReactNode }, { crashed: boolean }> {
  override state = { crashed: false };

  static getDerivedStateFromError() {
    return { crashed: true };
  }

  override render() {
    if (!this.state.crashed) return this.props.children;
    return (
      <Page>
        <Notice kind="error">
          Da ist etwas schiefgegangen. Ein laufendes Spiel geht dabei nicht verloren.
          <Button variant="main" onClick={() => window.location.reload()}>
            Neu laden
          </Button>
        </Notice>
      </Page>
    );
  }
}
