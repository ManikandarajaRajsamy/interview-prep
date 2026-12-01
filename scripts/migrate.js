// Apply the database updates (migrations 002+) to the existing Supabase project. Safe to run more than once:
// the migrations only add tables/columns and replace the save function; existing data is not changed.
// Usage:  npm run migrate
// Needs a Supabase personal access token (https://supabase.com/dashboard/account/tokens). It is typed here
// (hidden) and used only for this run; it is never written to disk.
const fs = require('fs'), path = require('path'), readline = require('readline');
const API = 'https://api.supabase.com/v1';
const ROOT = path.join(__dirname, '..');
const PROJECT_NAME = process.env.SUPABASE_PROJECT || 'interview-prep';

function ask(q, hidden) {
  return new Promise(res => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    if (hidden) rl._writeToOutput = s => { if (s.includes(q)) process.stdout.write(s); };
    rl.question(q, a => { rl.close(); if (hidden) process.stdout.write('\n'); res(a.trim()); });
  });
}

(async () => {
  const token = process.env.SUPABASE_ACCESS_TOKEN || await ask('Paste your Supabase access token (input hidden): ', true);
  if (!token || token.length < 20) throw new Error('No access token entered.');
  const api = async (method, p, body) => {
    const r = await fetch(API + p, { method, headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
    const t = await r.text(); let j; try { j = t ? JSON.parse(t) : null; } catch { j = t; }
    if (!r.ok) throw new Error(method + ' ' + p + ' -> ' + r.status + ' ' + (j && j.message || t));
    return j;
  };
  const projects = await api('GET', '/projects');
  const proj = projects.find(p => p.name === PROJECT_NAME) || (projects.length === 1 ? projects[0] : null);
  if (!proj) throw new Error('Project "' + PROJECT_NAME + '" not found. Set SUPABASE_PROJECT to its name. Projects: ' + projects.map(p => p.name).join(', '));
  console.log('Project:', proj.name, '(' + proj.id + ')');
  const sql = q => api('POST', '/projects/' + proj.id + '/database/query', { query: q });

  const before = await sql("select (select count(*)::int from public.practice_history) as history, (select count(*)::int from public.question_progress) as progress, (select count(*)::int from public.revision_schedule) as revisions, (select count(*)::int from public.questions) as questions");
  console.log('Before:', JSON.stringify(before[0]));

  const files = fs.readdirSync(path.join(ROOT, 'supabase/migrations')).filter(f => /^\d{3}_.*\.sql$/.test(f) && !f.startsWith('001_')).sort();
  for (const f of files) {
    process.stdout.write('Running ' + f + '... ');
    await sql(fs.readFileSync(path.join(ROOT, 'supabase/migrations', f), 'utf8'));
    console.log('done');
  }

  const after = await sql("select (select count(*)::int from public.practice_history) as history, (select count(*)::int from public.question_progress) as progress, (select count(*)::int from public.revision_schedule) as revisions, (select count(*)::int from public.questions) as questions");
  console.log('After: ', JSON.stringify(after[0]));
  const tables = await sql("select string_agg(table_name, ', ' order by table_name) as t from information_schema.tables where table_schema = 'public' and table_name in ('learning_activity','xp_transactions','random_challenges','random_challenge_questions','user_achievements','user_gamification')");
  console.log('New tables:', tables[0].t);
  const fn = await sql("select pg_get_function_identity_arguments(oid) as args from pg_proc where proname = 'record_practice'");
  console.log('record_practice:', fn.map(r => /p_schedule_next/.test(r.args) ? 'updated (003)' : 'old').join(', '));
  const same = ['history', 'progress', 'revisions', 'questions'].every(k => after[0][k] === before[0][k]);
  console.log(same ? '\nDone. Existing records unchanged. Reload the site.' : '\nDone, but record counts changed. Please check.');
})().catch(e => { console.error('\nMigration failed:', e.message); process.exit(1); });
