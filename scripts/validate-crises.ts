/**
 * `npm run validate`: checks that every crisis is fair to diagnose (see
 * src/crisis/validate.ts). Exits non-zero on any problem, so it can gate commits.
 */
import { SUSPECT_POOL } from '../src/data/crew';
import { THREATS } from '../src/crisis/threats';
import { validateAll } from '../src/crisis/validate';
import { STANDOFF_SITES, standoffSoftLocks } from '../src/data/standoffSites';

const count = Number(process.argv[2] ?? 1000);
const report = validateAll(count, SUSPECT_POOL);

console.log(`Checked ${report.runs} seeded runs (${count} seeds × natural + every forced variant).`);
console.log('Variant spread (incl. forced):', report.variants);
console.log('Planted clue spread:', report.planted);
console.log(`Threats: ${THREATS.length} types, ${THREATS.reduce((n, t) => n + t.tells.length, 0)} tells (every type in every crisis).`);
const softLocks = standoffSoftLocks();
console.log(`Standoff sites: ${Object.keys(STANDOFF_SITES).length}, soft-lock walks ${softLocks.length ? 'FAIL' : 'pass'}.`);
for (const p of softLocks) report.problems.push({ rule: 'standoff-softlock', detail: p });
if (report.problems.length) {
  const byRule = new Map<string, number>();
  for (const p of report.problems) byRule.set(p.rule, (byRule.get(p.rule) ?? 0) + 1);
  console.error(`\n${report.problems.length} problem(s):`, Object.fromEntries(byRule));
  for (const p of report.problems.slice(0, 20)) console.error(`  [${p.rule}]${p.seed !== undefined ? ` seed ${p.seed}` : ''}: ${p.detail}`);
  process.exit(1);
}
console.log('\nAll crisis fairness rules pass.');
