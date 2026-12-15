// Tests for site-admin.gs, run in a browser page (see run_tests.py). Loaded after ../../hesed/test/fakes.js,
// the real gmail-to-github.gs (its doPost, getFile_, putFile_, sendReport_) and the real site-admin.gs.
// GitHub, Meta and the live site are in-memory. "The Action" is the real weekly script: applyBySheetScript
// is scripts/update_shabbat.py, called through the test runner. Every name and number here is made up.
(function () {
  const ADMIN_A = '972501110001', ADMIN_B = '972501110005', MEMBER = '972501110009';
  const REPO = 'https://api.github.com/repos/hakipabs/hakipabs-site/';
  const enc = t => btoa(String.fromCharCode(...new TextEncoder().encode(t)));

  const st = window.__adm = { repo: {}, commits: [], live: null, mail: [], triggers: [], githubDown: false, uuid: 0, media: {}, liveEvents: [], liveHolidays: { items: [] }, run: 'failure', auth: [] };
  const PDF = [37, 80, 68, 70, 45, 49, 46, 55, 10, 1, 2, 3], JPG = [255, 216, 255, 224, 9, 8, 7], LOOK = 'https://lookaside.fbsbx.com/whatsapp_business/attachments/?mid=';
  const P = PropertiesService.getScriptProperties();
  window.__admReset = function () {
    st.repo = { 'data/shabbat.json': { text: JSON.stringify(sampleSheet()), sha: 's1' } };
    st.repo['data/events.json'] = { text: '[]\n', sha: 'e1' };
    st.commits = []; st.mail = []; st.triggers = []; st.githubDown = false; st.live = sampleSheet();
    st.media = {}; st.liveEvents = []; st.liveHolidays = { items: [] }; st.run = 'failure'; st.auth = [];
    __sent.length = 0; Object.keys(__cache).forEach(k => delete __cache[k]);
    P.setProperty('ADMIN_KEY', 'ak1'); P.setProperty('WA_TOKEN', 'watok'); P.setProperty('ADMIN_PHONES', '050-111-0001, 972501110005'); P.setProperty('GITHUB_TOKEN', 'gh');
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
  Utilities.newBlob = (bytes, mime, name) => ({ getDataAsString: () => new TextDecoder().decode(new Uint8Array(bytes)), getContentType: () => mime || '', getBytes: () => bytes, getName: () => name || '' });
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
    if (params.headers && params.headers.Authorization === 'Bearer watok' && !url.endsWith('/messages')) st.auth.push(url);   // where the token went, besides sending messages
    if (url.startsWith('https://graph.facebook.com/') && !params.payload) {   // media lookup: where the file is
      const md = st.media[url.split('/').pop()];
      return md ? reply(200, { url: md.url || LOOK + url.split('/').pop(), mime_type: md.mime, file_size: md.size || md.bytes.length }) : reply(404, { error: 'gone' });
    }
    if (url.startsWith(LOOK)) { const md = st.media[url.slice(LOOK.length)]; return md ? { getResponseCode: () => 200, getContent: () => md.bytes, getContentText: () => '' } : reply(404, ''); }
    if (url.startsWith('https://graph.facebook.com/')) return graph(url, params);
    if (url.startsWith(REPO + 'contents/')) {
      const path = decodeURIComponent(url.slice((REPO + 'contents/').length).split('?')[0]);
      if (st.githubDown) return reply(500, 'down');
      if ((params.method || 'get') === 'get') return st.repo[path] ? reply(200, { content: enc(st.repo[path].text), sha: st.repo[path].sha }) : reply(404, {});
      const body = JSON.parse(params.payload), had = st.repo[path];
      if ((had && body.sha !== had.sha) || (!had && body.sha)) return reply(409, 'sha mismatch');
      if (params.method === 'delete') { delete st.repo[path]; st.commits.push({ path, message: body.message, branch: body.branch, deleted: true }); return reply(200, {}); }
      st.repo[path] = { bytes: Utilities.base64Decode(body.content), text: new TextDecoder().decode(new Uint8Array(Utilities.base64Decode(body.content))), sha: 's' + (st.commits.length + 2) };
      st.commits.push({ path, message: body.message, branch: body.branch });
      return reply(200, {});
    }
    if (url.startsWith(REPO + 'actions/')) return reply(200, { workflow_runs: [{ status: st.run ? 'completed' : 'in_progress', conclusion: st.run, html_url: 'https://github.example/run/7', wf: url }] });
    if (url.startsWith('https://hakipabs.org/data/shabbat.json')) return st.live ? reply(200, st.live) : reply(404, {});
    if (url.startsWith('https://hakipabs.org/data/events.json')) return reply(200, st.liveEvents);
    if (url.startsWith('https://hakipabs.org/data/holidays.json')) return reply(200, st.liveHolidays);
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
    check('an admin video or voice note is not ours', post(ADMIN_A, { type: 'video', video: { id: 'x' } }) === 'skip' && post(ADMIN_A, { type: 'audio', audio: { id: 'x' } }) === 'skip' && __sent.length === 0);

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


    // 12. A photo: the Oraita poster
    __admReset(); st.run = 'success';
    const today = Utilities.formatDate(new Date(), 'Asia/Jerusalem');
    const soon = new Date(Date.now() + 10 * 86400000), soonIso = Utilities.formatDate(soon, 'Asia/Jerusalem'), soonDM = `${Number(soonIso.slice(8))}.${Number(soonIso.slice(5, 7))}`;
    const img = (from, id, caption, mime, bytes) => { st.media[id] = { mime: mime || 'image/jpeg', bytes: bytes || JPG }; return post(from, { type: 'image', image: Object.assign({ id, mime_type: mime || 'image/jpeg' }, caption ? { caption } : {}) }); };
    const pdf = (from, id, filename, caption, bytes, extra) => { st.media[id] = Object.assign({ mime: 'application/pdf', bytes: bytes || PDF }, extra || {}); return post(from, { type: 'document', document: Object.assign({ id, mime_type: 'application/pdf', filename }, caption ? { caption } : {}) }); };
    const events = () => JSON.parse(st.repo['data/events.json'].text);
    const pages = () => { st.liveEvents = events(); };
    const titles = m => m.interactive.action.buttons.map(b => b.reply.title).join('|');
    const ids = m => m.interactive.action.buttons.map(b => b.reply.id).join('|');

    check('a member\'s photo is not ours, and nothing is kept', img(MEMBER, 'mem1') === 'skip' && __sent.length === 0 && !Object.keys(__cache).some(k => k.startsWith('adm:m:')), [__sent, Object.keys(__cache)]);
    check('an admin photo without a caption asks what it is', img(ADMIN_A, 'p1') === 'handled' && last().type === 'interactive' && titles(last()) === 'אורייתא|אירוע|בטל' && ids(last()) === 'a:mo|a:me|a:mx' && st.commits.length === 0 && st.auth.length === 0, last());
    check('"אורייתא" shows what will go up, and uploads nothing', tap(ADMIN_A, 'a:mo') === 'handled' && /פוסטר של אורייתא/.test(txt(last())) && /כותרת: אורייתא/.test(txt(last())) && txt(last()).includes('יוצג עד: ' + Number(today.slice(8)) + '.' + Number(today.slice(5, 7)) + '.')
      && btn(last(), 0).startsWith('a:ok:') && st.commits.length === 0 && st.auth.length === 0, [txt(last()), st.commits]);
    check('"פרסם" uploads the poster and the entry', tap(ADMIN_A, btn(last(), 0)) === 'handled' && st.commits.length === 2 && st.commits[0].path === `images/events/אורייתא-${today}.jpg` && st.commits[0].message === 'Event poster from WhatsApp: אורייתא'
      && st.commits[1].path === 'data/events.json' && st.commits[1].message === 'Event from WhatsApp: אורייתא' && st.commits.every(c => c.branch === 'main') && /מעלה לאתר/.test(txt(last())), [st.commits, txt(last())]);
    check('the poster is the file that was sent, byte for byte', JSON.stringify(st.repo[`images/events/אורייתא-${today}.jpg`].bytes) === JSON.stringify(JPG));
    check('the entry is what the mail flow would write', JSON.stringify(events()) === JSON.stringify([{ title: 'אורייתא', date: today, when: '', place: '', text: '', poster: `images/events/אורייתא-${today}.jpg` }]), events());
    check('the WhatsApp token went only to Meta', st.auth.length === 2 && st.auth[0].startsWith('https://graph.facebook.com/v23.0/p1') && st.auth[1].startsWith(LOOK), st.auth);
    check('a check of the site is queued, and no mail yet', jobs().length === 1 && st.triggers.length === 1 && st.mail.length === 0, [jobs(), st.mail]);
    __sent.length = 0; adminVerify();
    check('not on the site yet: quiet', __sent.length === 0 && st.mail.length === 0 && jobs().length === 1);
    pages(); adminVerify();
    check('on the site: the admin is told what the site shows', __sent.length === 1 && last().to === ADMIN_A && /^✅ אתר הכיפה עודכן: אורייתא/.test(txt(last())) && /• אורייתא/.test(txt(last())) && /hakipabs\.org/.test(txt(last())) && !/אם משהו לא נכון/.test(txt(last())) && jobs().length === 0, txt(last()));
    check('the vaad gets the same report as for a mail upload', st.mail.length === 1 && /^✅ אתר הכיפה עודכן: אורייתא/.test(st.mail[0].subject) && /הודעת וואטסאפ לבוט \(מהמספר שמסתיים ב-0001\): אורייתא/.test(st.mail[0].body)
      && /אם משהו לא נכון/.test(st.mail[0].body) && !st.mail[0].body.includes(ADMIN_A), st.mail);
    check('the photo is no longer waiting', tap(ADMIN_A, 'a:mo') === 'handled' && /לא שמור אצלי/.test(txt(last())), txt(last()));

    img(ADMIN_B, 'p2', 'מחר אורייתא', 'image/png');
    check('a caption is the command: "מחר אורייתא"', last().type === 'interactive' && /כותרת: אורייתא/.test(txt(last())) && btn(last(), 0).startsWith('a:ok:'), txt(last()));
    img(ADMIN_A, 'p3', 'אורייתא'); tap(ADMIN_A, btn(last(), 0));
    check('the same day again replaces, it does not add', events().length === 1 && events()[0].poster === `images/events/אורייתא-${today}.jpg`, events());

    // 13. A photo: an event
    __admReset(); st.run = 'success';
    img(ADMIN_A, 'e1', `אירוע: מסיבת בדיקה ${soonDM}\nיום חמישי 19:30 באולם`, 'image/png');
    check('an event caption: title, last day, when', last().type === 'interactive' && /\*אירוע באתר\*/.test(txt(last())) && /כותרת: מסיבת בדיקה\n/.test(txt(last())) && txt(last()).includes(`יוצג עד: ${soonDM}.`) && /מתי ואיפה: יום חמישי 19:30 באולם/.test(txt(last()))
      && !/לא נכתב תאריך/.test(txt(last())) && st.commits.length === 0, txt(last()));
    tap(ADMIN_A, btn(last(), 0));
    check('the event is published as a png', events().length === 1 && events()[0].title === 'מסיבת בדיקה' && events()[0].date === soonIso && events()[0].when === 'יום חמישי 19:30 באולם' && events()[0].poster === `images/events/מסיבת-בדיקה-${soonIso}.png`, events());
    img(ADMIN_A, 'e2', 'אירוע');
    check('an event needs a name', last().type === 'text' && /חסר שם לאירוע/.test(txt(last())), txt(last()));
    img(ADMIN_A, 'e3', 'אירוע: ערב לימוד');
    check('no date: says how long it will show', last().type === 'interactive' && /לא נכתב תאריך, אז האירוע יוצג 14 יום/.test(txt(last())), txt(last()));
    img(ADMIN_A, 'e4', 'אירוע: טיול 3.1.2020');
    check('a date that has passed is flagged', /⚠️ התאריך הזה כבר עבר/.test(txt(last())), txt(last()));
    img(ADMIN_A, 'e5'); tap(ADMIN_A, 'a:me');
    check('"אירוע" asks for the name and the date', last().type === 'text' && /אתר אירוע: מסיבת חנוכה 17\.12/.test(txt(last())) && st.commits.length === 2, txt(last()));
    say(ADMIN_A, `אתר אירוע: ערב שירה ${soonDM}\n20:30 בהיכל`);
    check('the name comes as a command, with its second line', last().type === 'interactive' && /כותרת: ערב שירה\n/.test(txt(last())) && /מתי ואיפה: 20:30 בהיכל/.test(txt(last())), txt(last()));
    check('another admin cannot publish my photo', tap(ADMIN_B, btn(last(), 0)) === 'handled' && st.commits.length === 2);
    tap(ADMIN_A, btn(last(), 0));
    check('published from the command', events().length === 2 && events().some(e => e.title === 'ערב שירה' && e.when === '20:30 בהיכל' && e.poster.endsWith('.jpg')), events());
    P.setProperty('ADMIN_BLOCKED', 'פלוני אלמוני');
    img(ADMIN_A, 'e6', 'אירוע: ערב לזכר פלוני אלמוני 5.5');
    check('a blocked name in an event is refused, and not echoed', last().type === 'text' && /חסום/.test(txt(last())) && !/פלוני/.test(txt(last())), txt(last()));
    P.setProperty('ADMIN_BLOCKED', '');
    __admReset();
    check('a command with no photo waiting', say(ADMIN_A, 'אתר אורייתא') === 'handled' && /שלחו קודם את התמונה/.test(txt(last())) && say(ADMIN_A, 'אתר דף שבועי') === 'handled' && /שלחו קודם את קובץ ה-PDF/.test(txt(last())), txt(last()));
    img(ADMIN_A, 'f1', 'שיעור מיוחד באורייתא הערב עם הרב בדיקה בשעה שמונה וחצי, כולם מוזמנים');
    check('a forwarded caption that only mentions Oraita is not a command', last().type === 'interactive' && ids(last()) === 'a:mo|a:me|a:mx', txt(last()));
    img(ADMIN_A, 'f1b', 'אורייתא הערב: שיעור מיוחד עם הרב בדיקה בשעה שמונה וחצי, כולם מוזמנים');
    check('a long caption that opens with Oraita is someone\'s text, not a command', last().type === 'interactive' && ids(last()) === 'a:mo|a:me|a:mx', txt(last()));
    img(ADMIN_A, 'f2', 'שבת שלום');
    check('any other caption asks', ids(last()) === 'a:mo|a:me|a:mx', txt(last()));
    check('"בטל" forgets the photo', tap(ADMIN_A, 'a:mx') === 'handled' && /לא העליתי כלום/.test(txt(last())) && tap(ADMIN_A, 'a:mo') === 'handled' && /לא שמור אצלי/.test(txt(last())) && st.commits.length === 0, txt(last()));
    img(ADMIN_A, 'f3', 'הודעה: מחר אורייתא בשעה 20:00');
    check('a notice word in a caption is not an event', ids(last()) === 'a:mo|a:me|a:mx');
    say(ADMIN_A, 'אתר הודעה: מחר אורייתא בשעה 20:00');
    check('a notice that mentions Oraita is still a notice', /הודעה בכרטיס זמני השבת/.test(txt(last())), txt(last()));
    say(ADMIN_A, 'אתר שבת מנחה ד 16:05');
    check('a time change still works with a photo waiting', /שבת: מנחה ד'/.test(txt(last())) && /אחרי השינוי: 16:05/.test(txt(last())), txt(last()));
    img(ADMIN_A, 'f4', 'דף שבועי');
    check('a weekly sheet must be a PDF', last().type === 'text' && /קובצי PDF/.test(txt(last())), txt(last()));
    img(ADMIN_A, 'f5', 'אלבום חנוכה');
    check('an album is not supported yet, and says how', last().type === 'text' && /אלבום תמונות עוד לא עולה/.test(txt(last())) && /vaad@hakipabs\.org/.test(txt(last())), txt(last()));
    check('a file that is neither', post(ADMIN_A, { type: 'document', document: { id: 'd9', mime_type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', filename: 'x.docx' } }) === 'handled' && /תמונה \(JPG או PNG\) או קובץ PDF/.test(txt(last())), txt(last()));
    check('none of this uploaded anything', st.commits.length === 0 && st.auth.length === 0, [st.commits, st.auth]);

    // 14. A PDF: the weekly sheet
    __admReset(); st.run = null;
    check('a PDF without a caption asks what it is', pdf(ADMIN_A, 'w1', 'זמני השבוע - ויגש.pdf') === 'handled' && titles(last()) === 'דף שבועי|לוח חג|בטל' && ids(last()) === 'a:mw|a:mh|a:mx' && st.commits.length === 0, last());
    tap(ADMIN_A, 'a:mw');
    check('"דף שבועי" shows the file and the sheet now on the site', last().type === 'interactive' && /דף שבועי חדש/.test(txt(last())) && /הקובץ: זמני השבוע - ויגש\.pdf/.test(txt(last())) && /הדף שבאתר עכשיו: פרשת בדיקה/.test(txt(last())) && /תיקונים שנעשו לדף הקודם יתבטלו/.test(txt(last())) && st.commits.length === 0, txt(last()));
    tap(ADMIN_A, btn(last(), 0));
    const wname = `ויגש-${today}.pdf`;
    check('one commit: the PDF, named like a mail upload', st.commits.length === 1 && st.commits[0].path === 'weekly/' + wname && st.commits[0].message === 'Sheet from WhatsApp: ' + wname && JSON.stringify(st.repo['weekly/' + wname].bytes) === JSON.stringify(PDF), st.commits);
    __sent.length = 0; adminVerify();
    check('the Action is still running: quiet', __sent.length === 0 && jobs().length === 1, __sent);
    st.run = 'success'; st.live = Object.assign(sampleSheet(), { source_pdf: wname, parasha: 'פרשת ויגש', hebrew_date: 'ט טבת' }); adminVerify();
    check('the weekly report says what the site shows', __sent.length === 1 && /^✅ אתר הכיפה עודכן: דף שבועי/.test(txt(last())) && /• פרשת ויגש · ט טבת/.test(txt(last())) && /הדלקת נרות 16:16/.test(txt(last())) && st.mail.length === 1 && /^✅/.test(st.mail[0].subject), [txt(last()), st.mail]);
    pdf(ADMIN_B, 'w2', 'DOC-20261215-WA0003.pdf', 'זמני השבוע - מקץ'); tap(ADMIN_B, btn(last(), 0));
    check('the caption names the sheet when the file name does not', st.commits[1].path === `weekly/מקץ-${today}.pdf`, st.commits[1]);
    st.live = Object.assign(sampleSheet(), { source_pdf: `מקץ-${today}.pdf`, checks: ['הדלקת נרות בדף 16:16, בלוח השנתי 16:20'] }); __sent.length = 0; adminVerify();
    check('a sheet that fails the checks is reported as needing a look', /^⚠️ אתר הכיפה, דרושה בדיקה/.test(txt(last())) && /בלוח השנתי 16:20/.test(txt(last())), txt(last()));
    pdf(ADMIN_A, 'w3', 'scan.pdf', 'דף שבועי'); tap(ADMIN_A, btn(last(), 0));
    check('a file name with no Hebrew: the date alone', st.commits[2].path === `weekly/${today}.pdf`, st.commits[2]);
    st.run = 'failure'; __sent.length = 0; adminVerify();
    check('a failed Action is reported at once, with the run link', /^⚠️/.test(txt(last())) && /github\.example\/run\/7/.test(txt(last())) && jobs().length === 0, txt(last()));

    // 15. A PDF: a holiday sheet
    __admReset(); st.run = 'success';
    pdf(ADMIN_A, 'h1', 'DOC-1.pdf', 'לוח זמני חנוכה תשפ"ז');
    check('a holiday caption is its title', last().type === 'interactive' && /\*לוח חג\*/.test(txt(last())) && /כותרת באתר: לוח זמני חנוכה תשפ"ז/.test(txt(last())), txt(last()));
    tap(ADMIN_A, btn(last(), 0));
    const hpath = `holidays/לוח-זמני-חנוכה-תשפז-${today}.pdf`;
    check('the holiday PDF, named like a mail upload', st.commits.length === 1 && st.commits[0].path === hpath, st.commits);
    st.liveHolidays = { items: [{ pdf: hpath, title: 'לוח זמני חנוכה תשפ"ז', until: '', added: today }] }; __sent.length = 0; adminVerify();
    check('the holiday report quotes the title on the site', /^✅/.test(txt(last())) && /הלוח מופיע באתר בכותרת "לוח זמני חנוכה תשפ"ז"/.test(txt(last())), txt(last()));
    pdf(ADMIN_A, 'h2', 'DOC-2.pdf'); tap(ADMIN_A, 'a:mh');
    check('a holiday sheet with no usable name asks for one', last().type === 'text' && /איך לקרוא ללוח/.test(txt(last())) && st.commits.length === 1, txt(last()));
    say(ADMIN_A, 'אתר לוח זמני פורים');
    check('the name comes as a command', last().type === 'interactive' && /כותרת באתר: לוח זמני פורים/.test(txt(last())), txt(last()));
    pdf(ADMIN_A, 'h3', 'זמני תענית אסתר.pdf'); tap(ADMIN_A, 'a:mh');
    check('a Hebrew file name is the title', last().type === 'interactive' && /כותרת באתר: זמני תענית אסתר/.test(txt(last())), txt(last()));
    pdf(ADMIN_A, 'h5', 'ברוך דיין האמת.pdf'); tap(ADMIN_A, 'a:mh');
    check('a death notice is not published as a sheet', last().type === 'text' && /הודעות אבל לא מתפרסמות/.test(txt(last())), txt(last()));
    img(ADMIN_A, 'h6', 'אירוע: הלוויית בדיקה 5.5');
    check('nor as an event', last().type === 'text' && /הודעות אבל לא מתפרסמות/.test(txt(last())) && st.commits.length === 1, txt(last()));
    pdf(ADMIN_A, 'h4', 'x.pdf', 'אורייתא');
    check('a poster must be a picture', last().type === 'text' && /צריך תמונה/.test(txt(last())), txt(last()));

    // 16. Files that must not go up
    __admReset();
    pdf(ADMIN_A, 'b1', 'x.pdf', 'דף שבועי', [60, 104, 116, 109, 108, 62]); let n0 = __sent.length;
    check('not really a PDF: refused, nothing uploaded', tap(ADMIN_A, btn(last(), 0)) === 'handled' && /לא נראה כמו PDF תקין/.test(txt(last())) && st.commits.length === 0 && jobs().length === 0, txt(last()));
    pdf(ADMIN_A, 'b2', 'x.pdf', 'דף שבועי', PDF, { size: 16 * 1048576 });
    check('too big: refused with the limit', tap(ADMIN_A, btn(last(), 0)) === 'handled' && /גדול מדי \(16 MB\)\. אפשר עד 15 MB/.test(txt(last())) && st.commits.length === 0, txt(last()));
    pdf(ADMIN_A, 'b3', 'x.pdf', 'דף שבועי', PDF, { url: 'https://files.example.net/steal?mid=b3' }); st.auth = [];
    check('a file address that is not Meta\'s: the token is not sent there', tap(ADMIN_A, btn(last(), 0)) === 'handled' && /לא הצלחתי להוריד/.test(txt(last())) && st.auth.length === 1 && st.auth[0].startsWith('https://graph.facebook.com/') && st.commits.length === 0, [txt(last()), st.auth]);
    pdf(ADMIN_A, 'b4', 'x.pdf', 'דף שבועי'); delete st.media.b4;
    check('the file is gone at Meta: says to send again', tap(ADMIN_A, btn(last(), 0)) === 'handled' && /לא הצלחתי להוריד את הקובץ מוואטסאפ/.test(txt(last())) && st.commits.length === 0, txt(last()));
    pdf(ADMIN_A, 'b5', 'x.pdf', 'דף שבועי'); P.setProperty('ADMIN_COUNT', today + '|20');
    check('the daily cap covers files too', tap(ADMIN_A, btn(last(), 0)) === 'handled' && /20 שינויים היום/.test(txt(last())) && st.commits.length === 0, txt(last()));
    P.setProperty('ADMIN_COUNT', '');
    pdf(ADMIN_A, 'b6', 'x.pdf', 'דף שבועי'); const askB = last(); st.githubDown = true;
    check('GitHub down on a file: the Worker is told it failed', tap(ADMIN_A, btn(askB, 0)) === 'error' && jobs().length === 0);
    st.githubDown = false;

    // 17. Events on the site: list and remove
    __admReset(); st.run = 'success';
    check('no events: says so', say(ADMIN_A, 'אתר אירועים') === 'handled' && /אין עכשיו אירועים באתר/.test(txt(last())), txt(last()));
    img(ADMIN_A, 'r1', 'אורייתא'); tap(ADMIN_A, btn(last(), 0));
    img(ADMIN_A, 'r2', `אירוע: מסיבת בדיקה ${soonDM}`); tap(ADMIN_A, btn(last(), 0));
    st.repo['data/events.json'] = { text: JSON.stringify(events().concat([{ title: 'ישן', date: '2020-01-01', poster: 'images/events/old.jpg' }])), sha: 'old' }; pages(); adminVerify();
    say(ADMIN_A, 'אתר אירועים');
    check('the list shows what the site shows, numbered', /1\. אורייתא \(עד /.test(txt(last())) && /2\. מסיבת בדיקה \(עד /.test(txt(last())) && !/ישן/.test(txt(last())) && /אתר אירוע מחק 1/.test(txt(last())), txt(last()));
    say(ADMIN_A, 'אתר אירוע מחק');
    check('which one, when there are several', last().type === 'text' && /איזה אירוע למחוק/.test(txt(last())), txt(last()));
    say(ADMIN_A, 'אתר אירוע מחק 7');
    check('a number that is not on the list', /אין אירוע מספר 7/.test(txt(last())), txt(last()));
    const cBefore = st.commits.length;
    say(ADMIN_A, 'אתר אירוע מחק 2');
    check('removing asks first', last().type === 'interactive' && /מחיקת אירוע מהאתר/.test(txt(last())) && /מסיבת בדיקה/.test(txt(last())) && st.commits.length === cBefore, txt(last()));
    st.mail = []; tap(ADMIN_A, btn(last(), 0));
    const gonePoster = `images/events/מסיבת-בדיקה-${soonIso}.jpg`;
    check('"פרסם" removes the entry and the poster, and nothing else', events().length === 2 && !events().some(e => e.title === 'מסיבת בדיקה') && events().some(e => e.title === 'ישן') && !st.repo[gonePoster] && st.repo[`images/events/אורייתא-${today}.jpg`]
      && st.commits.length === cBefore + 2 && st.commits[cBefore].message === 'Event removed from WhatsApp' && st.commits[cBefore + 1].deleted && st.commits[cBefore + 1].path === gonePoster, [events(), st.commits.slice(cBefore)]);
    check('the vaad is told about the removal', st.mail.length === 1 && /נמחק אירוע: מסיבת בדיקה/.test(st.mail[0].subject), st.mail);
    __sent.length = 0; adminVerify();
    check('still on the site: quiet', __sent.length === 0);
    pages(); adminVerify();
    check('off the site: says so', /✅ ירד מהאתר: מסיבת בדיקה/.test(txt(last())) && jobs().length === 0, txt(last()));
    say(ADMIN_A, 'אתר אירוע מחק');
    check('one event left: no number needed', last().type === 'interactive' && /אורייתא/.test(txt(last())), txt(last()));
    const askDel = last(); st.repo['data/events.json'] = { text: '[]', sha: 'emptied' };
    check('already gone before the tap', tap(ADMIN_A, btn(askDel, 0)) === 'handled' && /כבר לא באתר/.test(txt(last())), txt(last()));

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
    // Photos and files: any sender's file is offered to the module, which knows who may
    const photo = id => ({ type: 'image', image: { id, mime_type: 'image/jpeg' } });
    __admReset(); reset(); st.media.wp1 = { mime: 'image/jpeg', bytes: [255, 216, 255] };
    await deliver(withAdmin, ADMIN_A, photo('wp1'));
    check('worker: an admin photo reaches the module, and the info bot stays quiet', adminCalls().length === 1 && workerSent.length === 0 && __sent.length === 1 && __sent[0].type === 'interactive', [calls.length, workerSent, __sent]);
    reset(); await deliver(withAdmin, MEMBER, photo('wp2'));
    check('worker: a member photo gets the usual answer', adminCalls().length === 1 && __sent.length === 0 && workerSent.length === 1 && /רק על הודעות כתובות/.test(wtxt(workerSent[0])), [workerSent, __sent]);
    reset(); down = true; await deliver(withAdmin, MEMBER, photo('wp3'));
    check('worker: module down and a photo: the usual answer, not a failure notice', workerSent.length === 1 && /רק על הודעות כתובות/.test(wtxt(workerSent[0])) && !/תקלה/.test(wtxt(workerSent[0])), workerSent);
    down = false;
    reset(); st.githubDown = true; st.media.wp4 = { mime: 'application/pdf', bytes: [37, 80, 68, 70] };
    await deliver(withAdmin, ADMIN_A, { type: 'document', document: { id: 'wp4', mime_type: 'application/pdf', filename: 'x.pdf', caption: 'דף שבועי' } });
    check('worker: an admin file that fails gets the failure notice', workerSent.length === 1 && /תקלה זמנית בעדכון האתר/.test(wtxt(workerSent[0])), workerSent);
    st.githubDown = false;
    reset(); await deliver(base, ADMIN_A, photo('wp5'));
    check('worker: without ADMIN_KEY a photo goes nowhere', adminCalls().length === 0 && workerSent.length === 1, [calls, workerSent]);
    reset(); await deliver(withAdmin, ADMIN_A, { type: 'video', video: { id: 'v1' } });
    check('worker: a video is not offered to the module', adminCalls().length === 0 && workerSent.length === 1, [calls, workerSent]);
    reset(); await deliver(Object.assign({ HESED_URL: HESED, HESED_KEY: 'hk' }, withAdmin), ADMIN_A, photo('wp1'));
    check('worker: an admin photo is not shown to hesed', calls.filter(c => c.url === HESED && !c.body.op).length === 0 && adminCalls().length === 1, calls);
    return results;
  };
})();
