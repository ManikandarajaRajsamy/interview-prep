// One-command Supabase setup: create (or reuse) a project, run the schema + seed,
// configure auth redirect URLs, save GitHub secrets and redeploy.
// Usage:  npm run setup:supabase
// Needs: a Supabase personal access token (https://supabase.com/dashboard/account/tokens),
//        and the GitHub CLI logged in (gh auth status).
// The token is typed into this terminal only; it is never written to disk.
const fs = require('fs'), path = require('path'), crypto = require('crypto'), readline = require('readline');
const { execFileSync } = require('child_process');
const API = 'https://api.supabase.com/v1';
const ROOT = path.join(__dirname, '..');
const SITE_URL = 'https://manikandarajarajsamy.github.io/interview-prep/';
const PROJECT_NAME = 'interview-prep';

function ask(q, hidden) {
  return new Promise(res => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    if (hidden) rl._writeToOutput = s => { if (s.includes(q)) process.stdout.write(s); };
    rl.question(q, a => { rl.close(); if (hidden) process.stdout.write('\n'); res(a.trim()); });
  });
}
const sleep = ms => new Promise(r => setTimeout(r, ms));

(async () => {
  const token = process.env.SUPABASE_ACCESS_TOKEN || await ask('Paste your Supabase access token (input hidden): ', true);
  if (!token || token.length < 20) throw new Error('No access token entered.');
  const api = async (method, p, body) => {
    const r = await fetch(API + p, { method, headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
    const t = await r.text(); let j; try { j = t ? JSON.parse(t) : null; } catch { j = t; }
    if (!r.ok) throw new Error(method + ' ' + p + ' -> ' + r.status + ' ' + (j && j.message || t));
    return j;
  };

  // 1. project
  let projects = await api('GET', '/projects');
  let proj = projects.find(p => p.name === PROJECT_NAME);
  if (proj) console.log('Using existing project', proj.id);
  else {
    const orgs = await api('GET', '/organizations');
    if (!orgs.length) throw new Error('No Supabase organization found. Open the dashboard once to create one.');
    const region = process.env.SUPABASE_REGION || 'ap-south-1';
    console.log('Creating project "' + PROJECT_NAME + '" in ' + region + ' (org ' + orgs[0].name + ')...');
    proj = await api('POST', '/projects', { name: PROJECT_NAME, organization_id: orgs[0].id, region, db_pass: crypto.randomBytes(24).toString('base64url') });
  }
  const ref = proj.id;
  process.stdout.write('Waiting for the database to be ready');
  for (let i = 0; i < 90; i++) {
    const p = await api('GET', '/projects/' + ref);
    if (p.status === 'ACTIVE_HEALTHY') break;
    if (i === 89) throw new Error('Project did not become ready in time; re-run this command in a few minutes.');
    process.stdout.write('.'); await sleep(10000);
  }
  console.log(' ready.');

  // 2. schema + seed (both idempotent)
  // every migration in order (001, seed, 002, 003, ...); all are idempotent
  const later = fs.readdirSync(path.join(ROOT, 'supabase/migrations')).filter(f => /^\d{3}_.*\.sql$/.test(f) && !f.startsWith('001_')).sort().map(f => 'supabase/migrations/' + f);
  for (const f of ['supabase/migrations/001_schema.sql', 'supabase/seed.sql'].concat(later)) {
    process.stdout.write('Running ' + f + '... ');
    for (let i = 0; ; i++) {
      try { await api('POST', '/projects/' + ref + '/database/query', { query: fs.readFileSync(path.join(ROOT, f), 'utf8') }); break; }
      catch (e) { if (i >= 5) throw e; await sleep(10000); }
    }
    console.log('done');
  }
  const check = await api('POST', '/projects/' + ref + '/database/query', { query: 'select topic_id, count(*)::int as n from public.questions group by 1 order by 1' });
  console.log('Questions in database:', check.map(r => r.topic_id + '=' + r.n).join(', '));

  // 3. auth URLs
  await api('PATCH', '/projects/' + ref + '/config/auth', { site_url: SITE_URL, uri_allow_list: [SITE_URL, 'http://localhost:8080/'].join(',') });
  console.log('Auth redirect URLs set.');

  // 4. keys -> GitHub secrets (anon key only)
  const keys = await api('GET', '/projects/' + ref + '/api-keys');
  const anon = (keys.find(k => k.name === 'anon') || {}).api_key;
  if (!anon) throw new Error('Could not read the anon key.');
  const url = 'https://' + ref + '.supabase.co';
  const gh = (args, input) => execFileSync('gh', args, { cwd: ROOT, input, stdio: [input ? 'pipe' : 'ignore', 'pipe', 'pipe'] }).toString();
  gh(['secret', 'set', 'SUPABASE_URL'], url);
  gh(['secret', 'set', 'SUPABASE_ANON_KEY'], anon);
  console.log('GitHub secrets SUPABASE_URL and SUPABASE_ANON_KEY saved.');

  // 5. redeploy
  gh(['workflow', 'run', 'deploy.yml', '--ref', 'main']);
  console.log('\nDone. Deployment started; in ~2 minutes open ' + SITE_URL + ' and create your account.');
  console.log('Google sign-in is optional: enable it under Authentication -> Providers in the Supabase dashboard.');
})().catch(e => { console.error('\nSetup failed: ' + e.message); process.exit(1); });
