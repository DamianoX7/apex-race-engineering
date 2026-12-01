// Data provenance: one status vocabulary for datasets and results, with the exact criteria (also in
// docs/DATA-PROVENANCE.md). A format check alone never makes data VERIFIED.

export type ProvStatus = 'VERIFIED' | 'VALIDATED USER DATA' | 'PARTIALLY VALIDATED' | 'UNVERIFIED' | 'ESTIMATED' | 'SIMULATED' | 'DATA NOT AVAILABLE' | 'INSUFFICIENT DATA' | 'SOURCE REQUEST FAILED';

export const PROVENANCE_CRITERIA: Record<ProvStatus, string> = {
  VERIFIED: 'Passed APEX validation with no errors and was confirmed by an independent second source with no disagreement beyond tolerance (source comparison).',
  'VALIDATED USER DATA': 'A file you imported that passed APEX validation with no errors and no warnings. Its origin is not verified by APEX.',
  'PARTIALLY VALIDATED': 'Validation passed with warnings, part of the data could not be checked, or a source comparison found disagreements.',
  UNVERIFIED: 'Public source data used as received: it passed APEX format and range checks, but no independent source confirmed it.',
  ESTIMATED: 'Derived by a documented estimation from other measurements (for example braking points from the speed trace).',
  SIMULATED: 'Output of a simulation model from entered or derived parameters; never a measurement or a result.',
  'DATA NOT AVAILABLE': 'The source does not provide this data.',
  'INSUFFICIENT DATA': 'The data exists but has too few observations for the calculation.',
  'SOURCE REQUEST FAILED': 'The request to the source failed; nothing is known about the data.',
};

/** Status of a stored dataset from its kind, validation result, recorded warnings and any cross-check. */
export function datasetStatus(kind: 'api-snapshot' | 'imported-file', validation: 'VALID' | 'VALID WITH WARNINGS' | 'INVALID' | null | undefined, warnings: number, crossCheck: 'match' | 'diff' | null = null): ProvStatus {
  if (validation === 'INVALID') return 'PARTIALLY VALIDATED';
  if (crossCheck === 'match' && validation !== 'VALID WITH WARNINGS' && !warnings) return 'VERIFIED';
  if (crossCheck === 'diff' || validation === 'VALID WITH WARNINGS' || warnings > 0) return 'PARTIALLY VALIDATED';
  return kind === 'imported-file' ? 'VALIDATED USER DATA' : 'UNVERIFIED';
}

export type ProvenanceEntry = { id: string; label: string; source: string; kind: 'api-snapshot' | 'imported-file'; retrievedAt: string; status: ProvStatus; validation: string | null };
