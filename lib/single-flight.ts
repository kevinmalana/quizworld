/**
 * Drops repeat calls for the same key while the first is still running, so a
 * double tap on Create / Join / Accept cannot write twice. Keys are released
 * when the work settles, including on error.
 */
export function createSingleFlight() {
  const inFlight = new Set<string>();
  return {
    isBusy(key: string) {
      return inFlight.has(key);
    },
    async run<T>(key: string, work: () => Promise<T>): Promise<T | undefined> {
      if (inFlight.has(key)) return undefined;
      inFlight.add(key);
      try {
        return await work();
      } finally {
        inFlight.delete(key);
      }
    },
  };
}
