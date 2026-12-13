// Tests for site-admin.gs, run in a browser page (see run_tests.py). Loaded after ../../hesed/test/fakes.js,
// the real gmail-to-github.gs (its doPost, getFile_, putFile_, sendReport_) and the real site-admin.gs.
// GitHub, Meta and the live site are in-memory. "The Action" is the real weekly script: applyBySheetScript
// is scripts/update_shabbat.py, called through the test runner. Every name and number here is made up.
(function () {
  const ADMIN_A = '972501110001', ADMIN_B = '972501110005', MEMBER = '972501110009';
  const REPO = 'https://api.github.com/repos/hakipabs/hakipabs-site/';
  const enc = t => btoa(String.fromCharCode(...new TextEncoder().encode(t)));

  const st = window.__adm = { repo: {}, commits: [], live: null, mail: [], triggers: [], githubDown: false, uuid: 0 };
  const P = PropertiesService.getScriptProperties();
  window.__admReset = function () {
    st.repo = { 'data/shabbat.json': { text: JSON.stringify(sampleSheet()), sha: 's1' } };
    st.commits = []; st.mail = []; st.triggers = []; st.githubDown = false; st.live = sampleSheet();
    __sent.length = 0; Object.keys(__cache).forEach(k => delete __cache[k]);
    P.setProperty('ADMIN_KEY', 'ak1'); P.setProperty('ADMIN_PHONES', '050-111-0001, 972501110005'); P.setProperty('GITHUB_TOKEN', 'gh');
    P.setProperty('ADMIN_JOBS', '[]'); P.setProperty('ADMIN_COUNT', ''); P.setProperty('ADMIN_BLOCKED', ''); P.setProperty('RUN_KEY', 'rk');
  };
  function sampleSheet() {
    return {
      source_pdf: 'sheet-a.pdf', parasha: 'פרשת בדיקה', candles: '16:16', havdala: '17:18', rabbeinu_tam: '17:50',
      note: 'במוצאי שבת מתחילים לבקש "ותן טל ומטר"', weekday_mincha: '16:30', kids_tefila: '10:15',
      friday: [['מנחה גדולה (שישי)', '13:30'], ['מנחה וקב"ש בהיכל', '16:21'], ['מנחה וקב"ש בביהמ"ד', '16:26'], ["שחרית א' בביהמ\"ד", '7:00'], ["שחרית ב' (הודו) בהיכל", '8:00']],
      shabbat: [["מנחה א'", '12:30'], ["מנחה ב'", '13:00'], ["מנחה ד'", '16:00'], ["ערבית א'", '17:18'], ["ערבית ב'", '17:38']],
      weekday_shacharit: [{ name: "מניין א'", time: '5:30' }, { name: "מניין ג'", time: '6:30' }],
      weekday_arvit: [{ name: "מניין א'", time: '17:00' }, { name: "מניין ב'", time: '18:45' }],
    };
  }

  // ---- Apps Script services the publisher project uses, on top of the hesed fakes ----
  LockService.getUserLock = () => ({ waitLock() {}, releaseLock() {} });
  Utilities.getUuid = () => 'id' + (++st.uuid) + '-0000-1111-2222';
  Utilities.Charset = { UTF_8: 'UTF-8' };
  Utilities.base64Encode = x => (typeof x === 'string' ? enc(x) : btoa(String.fromCharCode(...x)));
  Utilities.base64Decode = s => Array.from(atob(s), c => c.charCodeAt(0));
  Utilities.newBlob = bytes => ({ getDataAsString: () => new TextDecoder().decode(new Uint8Array(bytes)) });
  Utilities.formatDate = (d, tz) => new Intl.DateTimeFormat('sv-SE', { timeZone: tz }).format(d);
  window.MailApp = { sendEmail: m => st.mail.push(m) };
  window.ScriptApp = {
    getProjectTriggers: () => st.triggers.slice(),
    deleteTrigger: t => { st.triggers = st.triggers.filter(x => x !== t); },
    newTrigger: fn => ({ timeBased: () => ({ after: ms => ({ create: () => { st.triggers.push({ getHandlerFunction: () => fn, ms }); } }) }) }),
  };
  const reply = (code, body) => ({ getResponseCode: () => code, getContentText: () => (typeof body === 'string' ? body : JSON.stringify(body)) });
  const graph = UrlFetchApp.fetch;   // the hesed fake: records the message in __sent
  UrlFetchApp.fetch = function (url, params) {
    url = String(url); params = params || {};
    if (url.startsWith('https://graph.facebook.com/')) return graph(url, params);
    if (url.startsWith(REPO + 'contents/')) {
      const path = decodeURIComponent(url.slice((REPO + 'contents/').length).split('?')[0]);
      if (st.githubDown) return reply(500, 'down');
      if ((params.method || 'get') === 'get') return st.repo[path] ? reply(200, { content: enc(st.repo[path].text), sha: st.repo[path].sha }) : reply(404, {});
      const body = JSON.parse(params.payload), had = st.repo[path];
      if ((had && body.sha !== had.sha) || (!had && body.sha)) return reply(409, 'sha mismatch');
      st.repo[path] = { text: new TextDecoder().decode(new Uint8Array(Utilities.base64Decode(body.content))), sha: 's' + (st.commits.length + 2) };
      st.commits.push({ path, message: body.message, branch: body.branch });
      return reply(200, {});
    }
    if (url.startsWith(REPO + 'actions/')) return reply(200, { workflow_runs: [{ status: 'completed', conclusion: 'failure', html_url: 'https://github.example/run/7' }] });
    if (url.startsWith('https://hakipabs.org/data/shabbat.json')) return st.live ? reply(200, st.live) : reply(404, {});
    return reply(404, {});
  };

  window.runAdminTests = async function () {
    const results = [];
    const check = (name, cond, info) => results.push({ name, ok: !!cond, info: cond ? '' : JSON.stringify(info === undefined ? null : info).slice(0, 700) });
    let mid = 0;
    const post = (from, msg, key) => doPost({ parameter: {}, postData: { contents: JSON.stringify({ k: key === undefined ? 'ak1' : key,
      payload: { entry: [{ changes: [{ value: { contacts: [{ wa_id: from }], messages: [Object.assign({ id: 'm' + (++mid), from }, msg)] } }] }] } }) } }).text;
    const say = (from, body) => post(from, { type: 'text', text: { body } });
    const tap = (from, id) => post(from, { type: 'interactive', interactive: { type: 'button_reply', button_reply: { id, title: 'x' } } });
    const txt = m => (!m ? '' : m.type === 'text' ? m.text.body : m.interactive.body.text);
    const last = () => __sent[__sent.length - 1];
    const btn = (m, i) => m.interactive.action.buttons[i].reply.id;
    const overrides = () => (st.repo['data/overrides.json'] ? JSON.parse(st.repo['data/overrides.json'].text) : null);
    const jobs = () => JSON.parse(P.getProperty('ADMIN_JOBS') || '[]');
    // The Action: the real weekly script re-applies the corrections, and Pages serves the result
    const action = async () => {
      const out = await applyBySheetScript(JSON.parse(st.repo['data/shabbat.json'].text), overrides() || []);
      st.repo['data/shabbat.json'] = { text: JSON.stringify(out), sha: 'a' + (++mid) }; st.live = out;
    };
    const publish = (from, cmd) => { say(from, cmd); return tap(from, btn(last(), 0)); };

    // 1. The door: one doPost for the mail forwarder and for the admin
    __admReset();
    check('wrong admin key is refused', post(ADMIN_A, { type: 'text', text: { body: 'אתר' } }, 'nope') === 'forbidden' && __sent.length === 0, __sent);
    check('the old door still needs its own key', doPost({ parameter: {}, postData: { contents: '{"kind":"whatsapp","text":"x"}' } }).text === 'forbidden');
    check('the old door still forwards a question to the vaad', doPost({ parameter: { key: 'rk' }, postData: { contents: '{"kind":"whatsapp","text":"שאלה","from":"972501110009"}' } }).text === 'ok' && st.mail.length === 1, st.mail);
    check('garbage is not json', doPost({ parameter: { key: 'rk' }, postData: { contents: 'zzz' } }).text === 'bad json');

    // 2. Who may
    __admReset();
    check('a member writing "אתר ..." is not ours', say(MEMBER, 'אתר מנחה 16:25') === 'skip' && __sent.length === 0 && st.commits.length === 0, __sent);
    check('a member tapping an admin button is not ours', tap(MEMBER, 'a:ok:whatever') === 'skip' && __sent.length === 0);
    check('an admin asking a normal question is not ours', say(ADMIN_A, 'מתי מנחה') === 'skip' && say(ADMIN_A, 'האתר לא עובד') === 'skip' && __sent.length === 0, __sent);
    check('an admin photo is not ours yet', post(ADMIN_A, { type: 'image', image: { id: 'x' } }) === 'skip');

    // 3. Status and help
    check('"אתר" shows the status', say(ADMIN_A, 'אתר') === 'handled' && /פרשת בדיקה/.test(txt(last())) && /אין שינויים פעילים/.test(txt(last())) && /אתר מנחה 16:25/.test(txt(last())), txt(last()));
    check('an unknown command explains itself', say(ADMIN_A, 'אתר שלום לכולם') === 'handled' && /לא הבנתי/.test(txt(last())) && st.commits.length === 0, txt(last()));

    // 4. A time change: confirm first, nothing written before the tap
    __admReset();
    check('a change asks first', say(ADMIN_A, 'אתר מנחה 16:25') === 'handled' && last().type === 'interactive' && /מנחה בימי חול/.test(txt(last()))
      && /עכשיו באתר: 16:30/.test(txt(last())) && /אחרי השינוי: 16:25/.test(txt(last())) && st.commits.length === 0, last());
    const ask1 = last();
    check('the buttons are admin buttons', btn(ask1, 0).startsWith('a:ok:') && btn(ask1, 1).startsWith('a:no:') && ask1.interactive.action.buttons[0].reply.title === 'פרסם');
    check('"בטל" writes nothing', tap(ADMIN_A, btn(ask1, 1)) === 'handled' && /לא שיניתי כלום/.test(txt(last())) && st.commits.length === 0, txt(last()));
    check('a cancelled request cannot be published', tap(ADMIN_A, btn(ask1, 0)) === 'handled' && /לא בתוקף/.test(txt(last())) && st.commits.length === 0, txt(last()));

    say(ADMIN_A, 'אתר: מנחה 16.25');
    const ask2 = last();
    check('another admin cannot publish my request', tap(ADMIN_B, btn(ask2, 0)) === 'handled' && last() === ask2 && st.commits.length === 0, last());
    check('"פרסם" commits', tap(ADMIN_A, btn(ask2, 0)) === 'handled' && st.commits.length === 1 && /מעלה לאתר/.test(txt(last())), [st.commits, txt(last())]);
    check('only the overrides file, on main', st.commits[0].path === 'data/overrides.json' && st.commits[0].branch === 'main' && st.commits[0].message === 'Site change from WhatsApp: weekday_mincha', st.commits[0]);
    const o1 = overrides();
    check('the entry is made for this sheet', o1.length === 1 && o1[0].field === 'weekday_mincha' && o1[0].value === '16:25' && o1[0].sheet === 'sheet-a.pdf' && /^\d{4}-\d\d-\d\dT/.test(o1[0].at), o1);
    check('the vaad gets a mail, without the full number', st.mail.length === 1 && /מנחה בימי חול: 16:25/.test(st.mail[0].subject) && /0001/.test(st.mail[0].body) && !st.mail[0].body.includes(ADMIN_A), st.mail);
    check('a second tap does not publish twice', tap(ADMIN_A, btn(ask2, 0)) === 'handled' && st.commits.length === 1 && /לא בתוקף/.test(txt(last())));
    check('a check of the live site is scheduled', st.triggers.length === 1 && st.triggers[0].getHandlerFunction() === 'adminVerify' && jobs().length === 1, [st.triggers.length, jobs()]);

    // 5. The live check: waits for the Action, then says so
    __sent.length = 0; adminVerify();
    check('not on the site yet: says nothing and tries again', __sent.length === 0 && st.triggers.length === 1 && jobs()[0].tries === 1, [__sent, jobs()]);
    await action();
    check('the weekly script applied it', st.live.weekday_mincha === '16:25' && st.live.overridden.weekday_mincha === '16:30', st.live);
    adminVerify();
    check('on the site: tells the admin, and stops', __sent.length === 1 && /✅ מופיע באתר: מנחה בימי חול 16:25/.test(txt(last())) && last().to === ADMIN_A && st.triggers.length === 0 && jobs().length === 0, [__sent, st.triggers.length]);
    say(ADMIN_A, 'אתר');
    check('the status lists the change and the sheet value', /1\. מנחה בימי חול: 16:25 \(בדף: 16:30\)/.test(txt(last())), txt(last()));
    check('same value again: nothing to do', say(ADMIN_A, 'אתר מנחה 16:25') === 'handled' && /כבר מוצג 16:25/.test(txt(last())) && last().type === 'text', txt(last()));

    // 6. A second change of the same time replaces the first; the sheet value is not lost
    publish(ADMIN_A, 'אתר מנחה 16:20'); await action();
    check('one entry per field', overrides().length === 1 && overrides()[0].value === '16:20' && st.live.weekday_mincha === '16:20' && st.live.overridden.weekday_mincha === '16:30', [overrides(), st.live.overridden]);

    // 7. Which time: weekday minyanim and Shabbat rows
    say(ADMIN_B, 'אתר ערבית ב 18:50');
    check('a weekday minyan (second admin)', /ערבית בימי חול, מניין ב'/.test(txt(last())) && /עכשיו באתר: 18:45/.test(txt(last())), txt(last()));
    tap(ADMIN_B, btn(last(), 0));
    check('its field names the row', overrides().some(o => o.field === "weekday_arvit|מניין ב'" && o.value === '18:50') && overrides().length === 2, overrides());
    say(ADMIN_A, 'אתר שבת ערבית א 17:20');
    check('a Shabbat row', /שבת: ערבית א'/.test(txt(last())) && /עכשיו באתר: 17:18/.test(txt(last())), txt(last()));
    tap(ADMIN_A, btn(last(), 0)); await action();
    check('the three corrections are live together', st.live.shabbat[3][1] === '17:20' && st.live.weekday_arvit[1].time === '18:50' && st.live.weekday_mincha === '16:20' && st.live.weekday_arvit[0].time === '17:00', st.live);
    say(ADMIN_A, 'אתר שבת מנחה היכל 16:25');
    check('a row found by its words', /שבת: מנחה וקב"ש בהיכל/.test(txt(last())) && /עכשיו באתר: 16:21/.test(txt(last())), txt(last()));
    say(ADMIN_A, 'אתר שבת מנחה גדולה 13:15');
    check('brackets in a row name do not matter', /מנחה גדולה \(שישי\)/.test(txt(last())) && last().type === 'interactive', txt(last()));
    say(ADMIN_A, 'אתר שבת נרות 16:17');
    check('candle lighting', /הדלקת נרות/.test(txt(last())) && /עכשיו באתר: 16:16/.test(txt(last())), txt(last()));
    say(ADMIN_A, 'אתר שבת צאת השבת 17:19');
    check('end of Shabbat', /צאת השבת/.test(txt(last())) && /עכשיו באתר: 17:18/.test(txt(last())), txt(last()));
    const before = __sent.length, commitsBefore = st.commits.length;
    say(ADMIN_A, 'אתר שבת מנחה 13:00');
    check('an unclear row lists the candidates and asks nothing', last().type === 'text' && /כמה שורות מתאימות/.test(txt(last())) && /• מנחה ד'/.test(txt(last())) && !/ערבית/.test(txt(last())), txt(last()));
    say(ADMIN_A, 'אתר שבת קידוש 11:00');
    check('an unknown row lists the sheet rows', last().type === 'text' && /לא מצאתי שורה כזו/.test(txt(last())) && /• ערבית ב'/.test(txt(last())), txt(last()));
    say(ADMIN_A, 'אתר שחרית 6:40');
    check('a weekday minyan without a letter asks which', last().type === 'text' && /איזה מניין/.test(txt(last())) && /א, ג/.test(txt(last())), txt(last()));
    say(ADMIN_A, 'אתר שחרית ט 6:40');
    check('a minyan that does not exist', last().type === 'text' && /אין שחרית ט/.test(txt(last())), txt(last()));
    say(ADMIN_A, 'אתר מנחה 25:00');
    check('a time that is not a time', last().type === 'text' && /לא שעה תקינה/.test(txt(last())), txt(last()));
    say(ADMIN_A, 'אתר מנחה 16:75');
    check('minutes over 59', last().type === 'text' && /לא שעה תקינה/.test(txt(last())), txt(last()));
    check('none of these wrote anything', __sent.length === before + 6 && st.commits.length === commitsBefore, [__sent.length - before, st.commits.length - commitsBefore]);
    say(ADMIN_A, 'אתר מנחה 19:30');
    check('a big jump is flagged in the question', last().type === 'interactive' && /⚠️ שינוי של 190 דקות/.test(txt(last())), txt(last()));
    say(ADMIN_A, 'אתר מנחה 16:35');
    check('a small one is not', last().type === 'interactive' && !/⚠️/.test(txt(last())), txt(last()));

    // 8. Undo
    const n = overrides().length;
    check('undo removes the last change', say(ADMIN_A, 'אתר בטל') === 'handled' && overrides().length === n - 1 && !overrides().some(o => o.field.startsWith('shabbat|')) && /מבטל: שבת: ערבית א', חוזר ל-17:18/.test(txt(last())), [overrides(), txt(last())]);
    await action(); __sent.length = 0; adminVerify();
    check('the undo is confirmed from the live site', st.live.shabbat[3][1] === '17:18' && /✅ מופיע באתר: שבת: ערבית א' בוטל/.test(txt(last())), [st.live.shabbat, __sent]);
    check('undo by number', say(ADMIN_A, 'אתר בטל 1') === 'handled' && overrides().length === 1 && overrides()[0].field === "weekday_arvit|מניין ב'", overrides());
    check('a number that does not exist', say(ADMIN_A, 'אתר בטל 9') === 'handled' && /אין שינוי מספר 9/.test(txt(last())) && overrides().length === 1, txt(last()));
    say(ADMIN_A, 'אתר בטל'); await action();
    check('everything undone: the site is the sheet again', JSON.stringify(st.live) === JSON.stringify(sampleSheet()) && overrides().length === 0, st.live);
    check('nothing left to undo', say(ADMIN_A, 'אתר בטל') === 'handled' && /אין שינויים פעילים לבטל/.test(txt(last())), txt(last()));

    // 9. The notice
    __admReset();
    say(ADMIN_A, 'אתר הודעה: הקידוש בחסות הקהילה');
    check('a notice asks first, quoting the text', last().type === 'interactive' && /"הקידוש בחסות הקהילה"/.test(txt(last())) && st.commits.length === 0, txt(last()));
    tap(ADMIN_A, btn(last(), 0)); await action();
    check('the notice joins the sheet note', st.live.note === sampleSheet().note + ' · הקידוש בחסות הקהילה' && st.commits[0].message === 'Site change from WhatsApp: note', [st.live.note, st.commits]);
    __sent.length = 0; adminVerify();
    check('the notice is confirmed from the live site', /✅ מופיע באתר: הודעה בזמני השבת\./.test(txt(last())), __sent);
    check('the notice text is not in the commit message', !st.commits.some(c => /קידוש/.test(c.message)), st.commits);
    check('removing the notice', say(ADMIN_A, 'אתר הודעה מחק') === 'handled' && overrides().length === 0 && /מבטל: הודעה בזמני השבת\./.test(txt(last())), [overrides(), txt(last())]);
    await action();
    check('the sheet note is back', st.live.note === sampleSheet().note, st.live.note);
    check('no notice to remove', say(ADMIN_A, 'אתר הודעה מחק') === 'handled' && /אין הודעה פעילה/.test(txt(last())), txt(last()));
    const c0 = st.commits.length;
    say(ADMIN_A, 'אתר הודעה: ' + 'א'.repeat(201));
    check('a long notice is refused', last().type === 'text' && /ארוכה מדי: 201/.test(txt(last())), txt(last()));
    P.setProperty('ADMIN_BLOCKED', 'פלוני אלמוני, ישראל ישראלי');
    say(ADMIN_A, 'אתר הודעה: תודה לפלוני   אלמוני על הקידוש');
    check('a blocked name is refused, and not echoed', last().type === 'text' && /חסום/.test(txt(last())) && !/פלוני/.test(txt(last())) && st.commits.length === c0, txt(last()));
    say(ADMIN_A, 'אתר הודעה: תודה לכל המתנדבים');
    check('another notice passes the name check', last().type === 'interactive', txt(last()));

    // 10. A new weekly sheet ends the corrections
    __admReset();
    publish(ADMIN_A, 'אתר מנחה 16:25'); await action();
    const next = sampleSheet(); next.source_pdf = 'sheet-b.pdf'; next.weekday_mincha = '16:35';
    st.repo['data/shabbat.json'] = { text: JSON.stringify(next), sha: 'nb' }; await action();
    check('the new sheet wins on the site', st.live.weekday_mincha === '16:35' && !st.live.overridden, st.live);
    say(ADMIN_A, 'אתר');
    check('the status shows no active change', /אין שינויים פעילים/.test(txt(last())) && /16:35/.test(txt(last())), txt(last()));
    publish(ADMIN_A, 'אתר מנחה 16:40');
    check('the next write drops last week\'s entry', overrides().length === 1 && overrides()[0].sheet === 'sheet-b.pdf' && overrides()[0].value === '16:40', overrides());

    // 11. Limits and failures
    __admReset();
    say(ADMIN_A, 'אתר מנחה 16:25');
    P.setProperty('ADMIN_COUNT', Utilities.formatDate(new Date(), 'Asia/Jerusalem') + '|20');
    check('the daily cap stops a publish', tap(ADMIN_A, btn(last(), 0)) === 'handled' && /20 שינויים היום/.test(txt(last())) && st.commits.length === 0, txt(last()));
    P.setProperty('ADMIN_COUNT', '2020-01-01|20');
    check('yesterday\'s count does not', publish(ADMIN_A, 'אתר מנחה 16:25') === 'handled' && st.commits.length === 1 && /\|1$/.test(P.getProperty('ADMIN_COUNT')), P.getProperty('ADMIN_COUNT'));

    __admReset();
    say(ADMIN_A, 'אתר מנחה 16:25'); const ask3 = last();
    const gone = sampleSheet(); gone.source_pdf = 'sheet-c.pdf'; gone.shabbat = [];
    say(ADMIN_A, 'אתר שבת ערבית א 17:20'); const ask4 = last();
    st.repo['data/shabbat.json'] = { text: JSON.stringify(gone), sha: 'nc' };
    check('the row vanished before the tap: nothing written', tap(ADMIN_A, btn(ask4, 0)) === 'handled' && /התחלף בינתיים/.test(txt(last())) && st.commits.length === 0, txt(last()));
    check('a change made before a new sheet is stamped with the new one', tap(ADMIN_A, btn(ask3, 0)) === 'handled' && overrides()[0].sheet === 'sheet-c.pdf', overrides());

    __admReset();
    say(ADMIN_A, 'אתר מנחה 16:25'); st.githubDown = true; const sentBefore = __sent.length;
    check('GitHub down on publish: the Worker is told it failed', tap(ADMIN_A, btn(last(), 0)) === 'error' && st.commits.length === 0 && __sent.length === sentBefore && jobs().length === 0, [__sent.length - sentBefore, jobs()]);
    check('GitHub down on a command', say(ADMIN_A, 'אתר') === 'error');
    st.githubDown = false;

    __admReset();
    publish(ADMIN_A, 'אתר מנחה 16:25'); __sent.length = 0; st.mail = [];
    for (let i = 0; i < 4; i++) adminVerify();
    check('still waiting after four checks, quietly', __sent.length === 0 && jobs().length === 1 && st.triggers.length === 1, [__sent, jobs()]);
    adminVerify();
    check('the fifth check gives up and says so, with the run link', __sent.length === 1 && /⚠️ השינוי נשמר, אבל האתר עדיין לא מציג אותו: מנחה בימי חול/.test(txt(last())) && /github\.example\/run\/7/.test(txt(last()))
      && jobs().length === 0 && st.triggers.length === 0 && st.mail.length === 1, [__sent, st.mail, st.triggers.length]);
    adminVerify();
    check('a stray timer with no job does nothing', __sent.length === 1);

    __admReset();
    const dup = { type: 'text', text: { body: 'אתר' } };
    const body = JSON.stringify({ k: 'ak1', payload: { entry: [{ changes: [{ value: { messages: [Object.assign({ id: 'same-id', from: ADMIN_A }, dup)] } }] }] } });
    doPost({ parameter: {}, postData: { contents: body } });
    check('the same message twice is answered once', doPost({ parameter: {}, postData: { contents: body } }).text === 'handled' && __sent.length === 1, __sent.length);
    check('every commit touched only the overrides file', st.commits.every(c => c.path === 'data/overrides.json'));
    return results;
  };

  // ---- The Worker in front of the real doPost: who gets which message ----
  window.runAdminWorkerTests = async function (workerSource) {
    const results = [];
    const check = (name, cond, info) => results.push({ name, ok: !!cond, info: cond ? '' : JSON.stringify(info === undefined ? null : info).slice(0, 700) });
    const worker = (await import(URL.createObjectURL(new Blob([workerSource], { type: 'text/javascript' })))).default;
    const PUB = 'https://script.example/pub/exec', OTHER = 'https://script.example/other/exec', HESED = 'https://script.example/hesed/exec';
    const base = { VERIFY_TOKEN: 'vt', APP_SECRET: 'secret', WA_TOKEN: 'tok', PHONE_NUMBER_ID: 'pid', FORWARD_URL: PUB + '?key=rk' };
    const withAdmin = Object.assign({ ADMIN_KEY: 'ak1' }, base);
    let calls = [], workerSent = [], down = false;
    window.fetch = async (url, init) => {
      url = String(url);
      if (url.startsWith('https://script.example/')) {
        calls.push({ url, body: JSON.parse(init.body) });
        if (url === HESED) return new Response(JSON.parse(init.body).op ? '{"coordinators":[]}' : 'skip');
        if (down) throw new Error('down');
        const u = new URL(url);
        return new Response(doPost({ parameter: Object.fromEntries(u.searchParams), postData: { contents: init.body } }).text);
      }
      if (url.startsWith('https://graph.facebook.com/')) { workerSent.push(JSON.parse(init.body)); return new Response('{}'); }
      if (url.includes('/data/shabbat.json')) return new Response(JSON.stringify(sampleSheet()));
      return new Response('{}', { status: 404 });
    };
    const reset = () => { calls = []; workerSent = []; __sent.length = 0; };
    const adminCalls = () => calls.filter(c => c.body.k !== undefined && c.url !== HESED);
    const sign = async body => {
      const key = await crypto.subtle.importKey('raw', new TextEncoder().encode('secret'), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
      return 'sha256=' + [...new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(body)))].map(b => b.toString(16).padStart(2, '0')).join('');
    };
    let mid = 0;
    const deliver = async (env, from, msg) => {
      const body = JSON.stringify({ entry: [{ changes: [{ value: { contacts: [{ wa_id: from, profile: { name: 'בודק' } }], messages: [Object.assign({ id: 'aw' + (++mid), from }, msg)] } }] }] });
      const waits = [];
      await worker.fetch(new Request('https://hakipa-wa.example.workers.dev/', { method: 'POST', body, headers: { 'x-hub-signature-256': await sign(body) } }), env, { waitUntil: p => waits.push(p) });
      await Promise.all(waits);
    };
    const text = b => ({ type: 'text', text: { body: b } });
    const itap = id => ({ type: 'interactive', interactive: { type: 'button_reply', button_reply: { id, title: 'x' } } });
    const wtxt = m => (!m ? '' : m.type === 'text' ? m.text.body : m.interactive.body.text);

    __admReset(); reset();
    await deliver(withAdmin, ADMIN_A, text('אתר'));
    check('worker: "אתר" from an admin goes to the publisher, key in the body, not in the address', adminCalls().length === 1 && adminCalls()[0].url === PUB && adminCalls()[0].body.k === 'ak1'
      && workerSent.length === 0 && __sent.length === 1 && /עדכון האתר/.test(wtxt(__sent[0])), [calls, workerSent, __sent]);
    check('worker: only that one message is passed on', adminCalls()[0].body.payload.entry[0].changes[0].value.messages.length === 1);

    reset(); await deliver(withAdmin, ADMIN_A, text('אתר מנחה 16:25'));
    const ask = __sent[0];
    reset(); await deliver(withAdmin, ADMIN_A, itap(ask.interactive.action.buttons[0].reply.id));
    check('worker: the "פרסם" tap reaches the module and commits', adminCalls().length === 1 && st.commits.length === 1 && workerSent.length === 0 && /מעלה לאתר/.test(wtxt(__sent[0])), [calls.length, st.commits, workerSent]);

    reset(); await deliver(withAdmin, ADMIN_A, text('מתי מנחה'));
    check('worker: an admin\'s normal question never leaves the Worker', calls.length === 0 && workerSent.length === 1, [calls, workerSent]);
    reset(); await deliver(withAdmin, ADMIN_A, text('אתרוג יש לכם?'));
    check('worker: a word that only starts with "אתר" is a normal question', adminCalls().length === 0 && workerSent.length === 1, [calls, workerSent]);

    reset(); await deliver(withAdmin, MEMBER, text('אתר מנחה 12:00'));
    check('worker: a member writing "אתר ..." gets the info bot, and nothing changes', adminCalls().length === 1 && workerSent.length === 1 && __sent.length === 0 && st.commits.length === 1
      && !/תקלה/.test(wtxt(workerSent[0])), [calls.length, workerSent, __sent]);

    reset(); await deliver(base, ADMIN_A, text('אתר מנחה 16:25'));
    check('worker: without ADMIN_KEY there is no admin at all', adminCalls().length === 0 && workerSent.length === 1 && __sent.length === 0, [calls, workerSent]);

    reset(); await deliver(Object.assign({ ADMIN_URL: OTHER }, withAdmin), ADMIN_A, text('אתר'));
    check('worker: ADMIN_URL wins over FORWARD_URL', adminCalls().length === 1 && adminCalls()[0].url === OTHER, calls);

    reset(); await deliver(Object.assign({ HESED_URL: HESED, HESED_KEY: 'hk' }, withAdmin), ADMIN_A, text('אתר'));
    check('worker: an admin command is not shown to hesed', calls.length === 1 && calls[0].url === PUB && workerSent.length === 0, calls);

    reset(); down = true; await deliver(withAdmin, ADMIN_A, text('אתר מנחה 16:20'));
    check('worker: the module is down: a short failure notice, no info bot answer', workerSent.length === 1 && /תקלה זמנית בעדכון האתר/.test(wtxt(workerSent[0])), workerSent);
    down = false;
    reset(); await deliver(withAdmin, ADMIN_A, text('אתר')); P.setProperty('ADMIN_KEY', 'rotated');
    reset(); await deliver(withAdmin, ADMIN_A, text('אתר'));
    check('worker: a wrong key is a failure, not a silent skip', workerSent.length === 1 && /תקלה זמנית בעדכון האתר/.test(wtxt(workerSent[0])) && __sent.length === 0, [workerSent, __sent]);
    return results;
  };
})();
