// Operator commands for the APEX cloud server. Uses the same APEX_DB as the server.
//   node server/admin.ts reset-code <email>   one-time password-reset code (valid 30 minutes), for the operator to
//                                              give to the account owner after confirming who they are.
//   node server/admin.ts backup <file>        consistent copy of the database while the server runs (SQLite backup API).
//   node server/admin.ts verify-audit         recompute the audit log's hash chain; exit 1 if it was altered.
import { issueResetCode } from './auth.ts';
import { backupDatabase, openDb, verifyAudit } from './db.ts';

const [cmd, arg] = process.argv.slice(2);
const db = () => openDb(process.env.APEX_DB ?? 'server/data/apex-cloud.db');
if (cmd === 'reset-code' && arg) {
  const code = issueResetCode(db(), arg);
  if (!code) { console.error('No account with that email.'); process.exit(1); }
  console.log(code);
} else if (cmd === 'backup' && arg) {
  const pages = await backupDatabase(db(), arg);
  console.log(`Copied ${pages} pages to ${arg}. To restore: stop the server and replace the database file with this copy.`);
} else if (cmd === 'verify-audit') {
  const r = verifyAudit(db());
  console.log(r.ok ? `Audit log intact (${r.entries} entries).` : `Audit log altered at entry ${r.firstBad} (${r.entries} entries).`);
  if (!r.ok) process.exit(1);
} else {
  console.error('Usage: node server/admin.ts reset-code <email> | backup <file> | verify-audit');
  process.exit(2);
}
