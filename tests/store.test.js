// Deploy safety: the Supabase backend works before migration 003 is applied.
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), path = require('path'), vm = require('vm');
const ctx = { window: {}, console }; ctx.window = ctx; vm.createContext(ctx);
for (const f of ['planner.js', 'store.js']) vm.runInContext(fs.readFileSync(path.join(__dirname, '../js', f), 'utf8'), ctx);
function client(has003) {
  const calls = [];
  return { calls,
    rpc: (name, args) => { calls.push(['rpc', Object.keys(args).includes('p_schedule_next')]); return Promise.resolve(!has003 && 'p_schedule_next' in args ? { error: { code: 'PGRST202', message: 'Could not find the function public.record_practice(... p_schedule_next ...)' } } : { data: null }); },
    from: t => ({ update: patch => ({ eq: (k, v) => { calls.push(['update', t, patch.revision_status, v]); return Promise.resolve({ data: [] }); } }) }) };
}
const P = { question_id: 'js-1', confidence: 4, type: 'revision', status: 'PRACTISED', today: '2026-12-01', intervals: {}, history_id: 'h1', revision_id: 'r1' };
test('with migration 003: one call', async () => {
  const c = client(true); await new ctx.Store.SupabaseBackend(c, 'u').recordPractice(Object.assign({ schedule_next: false }, P));
  assert.deepStrictEqual(c.calls, [['rpc', true]]);
});
test('without 003: falls back to the old function and cancels the extra revision', async () => {
  const c = client(false); await new ctx.Store.SupabaseBackend(c, 'u').recordPractice(Object.assign({ schedule_next: false }, P));
  assert.deepStrictEqual(c.calls, [['rpc', true], ['rpc', false], ['update', 'revision_schedule', 'cancelled', 'r1']]);
});
test('without 003, new question: falls back, keeps its revision', async () => {
  const c = client(false); await new ctx.Store.SupabaseBackend(c, 'u').recordPractice(Object.assign({}, P, { type: 'new', schedule_next: true }));
  assert.deepStrictEqual(c.calls, [['rpc', true], ['rpc', false]]);
});
