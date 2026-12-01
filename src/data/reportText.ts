// Reports are written in canonical form, independent of the viewer's settings: English text (translated when the
// report is displayed, see rt in i18n) and canonical units (converted on display).
import { withLanguage } from '../i18n/index.ts';
import { withCanonicalUnits } from '../lib/units.ts';

export const canonicalReport = <T,>(fn: () => T): T => withLanguage('en', () => withCanonicalUnits(fn));
