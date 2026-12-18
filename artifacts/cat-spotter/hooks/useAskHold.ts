import { useEffect, useState } from 'react';
import { MAP_START_WAIT_MS } from '@/lib/mapStart';
import type { AskFrom } from '@/lib/locationAsk';

/**
 * SYC-871: whether the hold for a running ask from the card, or the automatic
 * one, is over. Each ask may hold the map back for at most MAP_START_WAIT_MS
 * (lib/locationAsk.ts effectiveLocationAsk). `askSeq` counts asks, so two asks
 * in a row from the same place each get their own time.
 */
export function useAskHold(askFrom: AskFrom, askSeq: number): boolean {
  const [overFor, setOverFor] = useState<number | null>(null);
  const holds = askFrom === 'card' || askFrom === 'auto';
  useEffect(() => {
    if (!holds) return;
    const timer = setTimeout(() => setOverFor(askSeq), MAP_START_WAIT_MS);
    return () => clearTimeout(timer);
  }, [holds, askSeq]);
  return holds && overFor === askSeq;
}
