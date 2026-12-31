/**
 * Große Daten aus der Datenbank, solange sie noch ein Handy lädt. Alle bekommen dieselben,
 * sonst läge für jede Verbindung, die langsam oder gar nicht liest, eine Kopie im Speicher.
 */
export class SharedData {
  private readonly loading = new Map<string, WeakRef<Buffer>>();

  get(id: string, read: () => Buffer | null): Buffer | null {
    const known = this.loading.get(id)?.deref();
    if (known) return known;
    for (const [old, data] of this.loading) if (!data.deref()) this.loading.delete(old);
    const data = read();
    if (data) this.loading.set(id, new WeakRef(data));
    return data;
  }

  forget(id: string): void {
    this.loading.delete(id);
  }
}
