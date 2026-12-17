import { useEffect, useState } from 'react';
import { MAP_START_WAIT_MS } from '@/lib/mapStart';
import type { AskFrom } from '@/lib/locationAsk';

/**
 * SYC-871: whether the hold for a running ask from the card, or the automatic
 * one, is over. Each ask may hold the map back for at most MAP_START_WAIT_MS
 * (lib/locationAsk.ts effectiveLocationAsk).
 */
export function useAskHold(askFrom: AskFrom): boolean {
  const [over, setOver] = useState<{ from: AskFrom } | null>(null);
  const holds = askFrom === 'card' || askFrom === 'auto';
  useEffect(() => {
    setOver(null);
    if (!holds) return;
    const timer = setTimeout(() => setOver({ from: askFrom }), MAP_START_WAIT_MS);
    return () => clearTimeout(timer);
  }, [askFrom, holds]);
  return holds && over !== null && over.from === askFrom;
}
