// Modules that open connections at import (e.g. lib/etl/queue) register a closer here,
// so shutdown closes only what was actually loaded, without importing anything itself.
type Closer = () => Promise<unknown>;
const closers = new Set<Closer>();

export function registerCloser(close: Closer): void {
  closers.add(close);
}

export async function runClosers(): Promise<void> {
  await Promise.allSettled(Array.from(closers).map((close) => close()));
  closers.clear();
}
