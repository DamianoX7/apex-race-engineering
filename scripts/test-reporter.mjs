// node:test reporter used by scripts/record-validation.ts: one JSON array of top-level test results per run.
export default async function* reporter(source) {
  const out = [];
  for await (const e of source) {
    if ((e.type !== 'test:pass' && e.type !== 'test:fail') || e.data.nesting !== 0) continue;
    const err = e.data.details?.error;
    out.push({
      file: e.data.file ?? null, name: e.data.name,
      status: e.type === 'test:fail' ? 'failed' : e.data.skip !== undefined ? 'skipped' : e.data.todo !== undefined ? 'todo' : 'passed',
      ...(e.type === 'test:fail' ? { error: String(err?.cause?.message ?? err?.message ?? 'failed').slice(0, 300) } : {}),
    });
  }
  yield `${JSON.stringify(out)}\n`;
}
