// Prints the Screen Console's latest results, so your coding agent can see what the
// console sees. The console runs the checks in Chrome and saves them to console/state.json.
//   npm run status            show the latest results
//   npm run status -- --wait  wait (up to 30 seconds) for the console to rerun after your last change

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const STATE = path.join(ROOT, 'console', 'state.json');
const wait = process.argv.includes('--wait');

function newestChange(dir) {
  let newest = 0;
  const stack = [dir];
  while (stack.length) {
    const d = stack.pop();
    let entries = [];
    try { entries = fs.readdirSync(d, { withFileTypes: true }); } catch (e) { continue; }
    for (const e of entries) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) stack.push(p);
      else { try { newest = Math.max(newest, fs.statSync(p).mtimeMs); } catch (err) {} }
    }
  }
  return newest;
}

function lastEdit() {
  let t = newestChange(path.join(ROOT, 'site'));
  try { t = Math.max(t, fs.statSync(path.join(ROOT, 'design.json')).mtimeMs); } catch (e) {}
  return t;
}

function readState() {
  try { return JSON.parse(fs.readFileSync(STATE, 'utf8')); } catch (e) { return null; }
}

function print(state) {
  if (!state || !state.lastRun) {
    console.log('The Screen Console has not run yet. Start it with `npm start` and open it in Chrome.');
    return;
  }
  const run = state.lastRun;
  console.log(`Screen Console results from ${new Date(run.at).toLocaleTimeString()}`);
  console.log(`Responsive checks: ${run.score} of ${run.total} pass`);
  for (const c of run.checks) {
    console.log(`  ${c.pass ? 'PASS' : 'FAIL'}  ${c.name}`);
    if (!c.pass) for (const item of c.items.slice(0, 8)) console.log(`        - ${item}`);
    if (!c.pass && c.items.length > 8) console.log(`        - and ${c.items.length - 8} more`);
  }
  const d = run.design;
  const siteChanged = newestChange(path.join(ROOT, 'site'));
  const pending = d && d.status !== 'match' && d.status !== 'unset' && state.designSavedAt && siteChanged < state.designSavedAt;
  if (!d || d.status === 'unset') {
    console.log('Your design: not decided yet. The learner makes these decisions in the console\'s Your design tab (saved to design.json).');
    if (d && d.missing && d.missing.length) console.log('  Still to decide: ' + d.missing.join('; '));
  } else if (pending) {
    console.log('Your design: saved in design.json but not built yet. Build exactly what design.json says.');
  } else {
    console.log(`Your design: ${d.status === 'match' ? 'the site matches it' : 'the site does not match it yet'}`);
    for (const item of d.items) console.log(`  ${item.pass ? 'PASS' : 'FAIL'}  ${item.text}`);
  }
  const cr = state.changeRequest || {};
  if (cr.openedAt && !cr.readAt) console.log("Rosa's change request: she has sent a new message that the learner hasn't opened yet. Tell them to open the Rosa tab in the console and decide where it goes. Don't build it before they have.");
  else if (cr.openedAt) console.log(`Rosa's change request (Gift Cards): ${cr.doneAt ? 'done' : 'open, and the learner has read it'}`);
  console.log(`DevTools diagnosis: ${state.diagnosis ? 'done' : 'not done yet (the learner does this one themselves)'}`);
}

if (!wait) {
  print(readState());
} else {
  const edit = lastEdit();
  const start = Date.now();
  const timer = setInterval(() => {
    const state = readState();
    const fresh = state && state.lastRun && (state.lastRun.startedAt || 0) >= edit - 50;
    if (fresh || Date.now() - start > 30000) {
      clearInterval(timer);
      if (!fresh) console.log('The console has not rerun since the last change. Make sure the Screen Console is open in Chrome (npm start prints the link).\n');
      print(state);
    }
  }, 500);
}
