// Run the REAL portal code against the REAL production grant rows.
//
// This exists because 13 synthetic unit checks passed and the change still broke
// nine clients' portals on 2026-12-03. Every synthetic row was a row the opener
// would have created. Production held 27 hand-made quarter rows with no intake,
// which getTransitGrant returned as the active quarter and profile.js redirected
// to a blank form. The gap was not the logic. It was never running the logic
// against the data that already existed.
//
// Run this before ANY push that changes how the portal reads grants.
// Rows come from a read-only dump; emails are shown truncated.
const fs = require('fs');
const PORTAL = '/Users/richardvanderveren/AOOA/clients/Cato/portal';
const rows = JSON.parse(fs.readFileSync(process.argv[2] || 'prod_transit_grants.json', 'utf8'));

let PAYLOAD = null, OK = true;
global.API_BASE = 'x';
global._authHeaders = () => ({});
global.fetch = async () => ({ ok: true, json: async () => PAYLOAD });

// the real functions, lifted from the real files
const dbsrc = fs.readFileSync(PORTAL + '/db.js', 'utf8');
const s = dbsrc.indexOf('const TRANSIT_QUARTERS');
const e = dbsrc.indexOf('async function getNumerologyGrant');
if (s < 0) {
  console.log('getTransitGrant has no TRANSIT_QUARTERS block: the portal is on the');
  console.log('single-product version, so there is nothing for this check to verify.');
  process.exit(2);
}
eval(dbsrc.slice(s, e));
const dash = fs.readFileSync(PORTAL + '/dashboard.js', 'utf8');
eval(dash.slice(dash.indexOf('function blueprintState'), dash.indexOf('function cosmicProfileState')));

function check(label, cond, detail) {
  console.log((cond ? '  [PASS] ' : '  [FAIL] ') + label + (detail ? ' -- ' + detail : ''));
  if (!cond) OK = false;
}

// group the dump by client
const byClient = {};
for (const r of rows) (byClient[r.email] = byClient[r.email] || []).push(r);

(async () => {
  console.log('1. no quarter row may exist that quarter_opener.py did not create');
  // The opener always writes stripe_session_id = transit12m_<email>_<product>.
  // A quarter row without one was inserted by hand, and a hand-made row with no
  // intake is what the portal mistakes for "she needs to fill this in".
  const handmade = rows.filter(r => r.product !== 'transit_reading' && !r.stripe_session_id);
  check('every quarter row is opener-made', handmade.length === 0,
        handmade.length ? handmade.length + ' hand-made: '
          + handmade.slice(0, 3).map(r => r.email.slice(0, 12) + '/' + r.product).join(', ')
        : '0 hand-made rows');

  console.log('\n2. what the live portal would show each real client');
  const tally = {}, examples = {};
  const sentToForm = [];
  for (const [email, mine] of Object.entries(byClient)) {
    PAYLOAD = { data: mine };
    const g = await getTransitGrant();
    const state = g ? blueprintState(g, null) : 'locked';
    const key = state + ' (' + (g ? g.product : 'none') + ')';
    tally[key] = (tally[key] || 0) + 1;
    if (!examples[key]) examples[key] = email.slice(0, 14) + '...';
    // the exact failure of 2026-12-03: sent to a form while holding a reading
    const delivered = mine.filter(r => r.available_at);
    if (state === 'intake' && delivered.length) {
      sentToForm.push(email.slice(0, 14) + ' has ' + delivered.map(r => r.product).join('+')
                      + ' delivered but would be shown the ' + g.product + ' form');
    }
  }
  for (const [k, n] of Object.entries(tally).sort((a, b) => b[1] - a[1])) {
    console.log('    ' + String(n).padStart(3) + '  ' + k.padEnd(34) + ' e.g. ' + examples[k]);
  }

  console.log('\n3. nobody with a delivered reading is sent to a form by a NON-opener row');
  const bad = sentToForm.filter(l => handmade.some(h => l.startsWith(h.email.slice(0, 14))));
  check('no client loses their reading to a stale form', bad.length === 0,
        bad.length ? bad.slice(0, 5).join(' | ') : 'none');
  if (sentToForm.length) {
    console.log('    for information, ' + sentToForm.length + ' client(s) would see a form '
                + 'while holding a delivered quarter. That is CORRECT once the opener '
                + 'has opened their next quarter.');
    sentToForm.slice(0, 5).forEach(l => console.log('      ' + l));
  }

  console.log('\n' + (OK ? 'RESULT: ALL CHECKS PASSED' : 'RESULT: FAILURES ABOVE, DO NOT PUSH'));
  process.exit(OK ? 0 : 1);
})();
