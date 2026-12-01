// What the app needs about OpenWEC when the integration is not built in: the build switch, the attribution OpenWEC asks
// for, the adapter version and the check for sessions stored by an older adapter. No client and no endpoints: those are
// in openwec.ts and OpenWec.tsx, which only builds made with VITE_OPENWEC=1 include.

/** True only in a Vite build or dev server started with VITE_OPENWEC=1 (vite.config.ts); false in scripts and unit tests. */
export const OPENWEC_ENABLED: boolean = typeof __APEX_OPENWEC__ !== 'undefined' && __APEX_OPENWEC__;
/** OpenWEC asks for exactly this wherever its data, or results computed from it, appear (2026-12-01): shown as is, never translated. */
export const OPENWEC_ATTRIBUTION = 'Timing data via the OpenWEC API (openwec.com). Source data: Al Kamel Systems public timing exports.';
export const OPENWEC_TRANSFORM = 'openwec-adapter@1.1.0';
/** The attribution a stored session needs: OpenWEC's if its adapter processed it, otherwise none. */
export const sessionCredit = (meta: { processedBy?: string | null }) => (meta.processedBy?.startsWith('openwec-adapter@') ? OPENWEC_ATTRIBUTION : undefined);

/**
 * Why a stored OpenWEC session does not reflect the current adapter, or null. Processed copies are stored and never
 * rebuilt silently, so a session loaded before 0.9 keeps 1.0.0's copy, which counted laps OpenWEC sends twice.
 */
export function staleAdapterNote(meta: { processedBy?: string | null; validation?: { duplicateRecords?: number } | null }): { severe: boolean; text: string } | null {
  if (!meta.processedBy?.startsWith('openwec-adapter@') || meta.processedBy === OPENWEC_TRANSFORM) return null;
  const dup = meta.validation?.duplicateRecords ?? 0;
  return dup > 0
    ? { severe: true, text: `Processed by ${meta.processedBy}, which counted ${dup} lap rows that OpenWEC sends twice: laps, stints and driving times of the affected cars are wrong. Load the session from OpenWEC again to process it with ${OPENWEC_TRANSFORM}.` }
    : { severe: false, text: `Processed by ${meta.processedBy}; the current adapter is ${OPENWEC_TRANSFORM}, which also writes driver names that differ only in case as one driver. Load the session again to process it with the current version.` };
}
