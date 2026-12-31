// Scenario tests for requests.gs (a member asks for an aliyah before a simcha or a yahrzeit). All names and numbers are fictional.
window.runRequestsTests = function () {
  const results = [];
  const check = (name, cond, info) => results.push({ name: 'requests: ' + name, ok: !!cond, info: cond ? '' : String(JSON.stringify(info)).slice(0, 700) });

  const G1 = '972502220001', G2 = '972502220002', G3 = '972502220003';
  const M1 = '972503330001', M2 = '972503330002', M3 = '972503330003', STRANGER = '972503330009', COORD = '972501110001';
  const A = "מניין א'", B = "מניין ב'";
  let mid = 0;
  const post = (from, msg) => doPost({ postData: { contents: JSON.stringify({ k: 'k123', payload: {
    entry: [{ changes: [{ value: { contacts: [{ wa_id: from, profile: { name: '' } }], messages: [Object.assign({ id: 'r' + (++mid), from }, msg)] } }] }] } }) } }).text;
  const text = (from, body) => post(from, { type: 'text', text: { body } });
  const tap = (from, payload) => post(from, { type: 'button', button: { payload, text: 'x' } });           // a template button
  const itap = (from, id) => post(from, { type: 'interactive', interactive: { type: 'button_reply', button_reply: { id, title: 'x' } } });
  const ltap = (from, id) => post(from, { type: 'interactive', interactive: { type: 'list_reply', list_reply: { id, title: 'x' } } });
  const sentTo = to => __sent.filter(s => s.to === to);
  const last = to => { const s = sentTo(to); return s[s.length - 1] || {}; };
  const lastText = to => { const m = last(to); return m.type === 'text' ? m.text.body : m.type === 'interactive' ? m.interactive.body.text : JSON.stringify(m); };
  const btnIds = to => { const m = last(to); return m.type === 'interactive' && m.interactive.type === 'button' ? m.interactive.action.buttons.map(b => b.reply.id) : []; };
  const btnTitles = to => { const m = last(to); return m.type === 'interactive' && m.interactive.type === 'button' ? m.interactive.action.buttons.map(b => b.reply.title) : []; };
  const listRows = to => { const m = last(to); return m.type === 'interactive' && m.interactive.type === 'list' ? m.interactive.action.sections[0].rows : []; };
  const reset = () => { __sent.length = 0; };
  const tab = n => (__books.aly1[n] || { _data: [] })._data;
  const req = i => tab('בקשות')[i];
  const props = PropertiesService.getScriptProperties();
  const at = iso => { const d = new Date(iso); window.alyNow_ = () => d; return d; };
  const forget = () => Object.keys(__cache).filter(k => /^(req:hc|req:cut|aly:cal)/.test(k)).forEach(k => delete __cache[k]);   // calendar answers
  const roles = () => JSON.parse(doPost({ postData: { contents: JSON.stringify({ k: 'k123', op: 'roles' }) } }).text);
  const tplParams = m => m.template.components[0].parameters.map(p => p.text);
  // a whole request, up to "send". m: 0 / 1 / 'any'. who: only for a sender whose name is not known
  const ask = (from, o) => {
    text(from, 'עלייה'); itap(from, 'r:k:' + (o.kind || 'simcha')); ltap(from, 'r:d:' + o.ymd); itap(from, 'r:m:' + o.m);
    if (o.who) text(from, o.who);
    text(from, o.olim || 'ראובן בן יעקב'); text(from, o.details || 'שבת חתן');
    return itap(from, 'r:send');
  };

  __resetSheets(TABS_);
  Object.keys(__cache).forEach(k => delete __cache[k]);
  __hebcalItems = [{ title: 'Parashat Vayechi', date: '2026-12-26', category: 'parashat', hebrew: 'פרשת ויחי' },
    { title: 'Parashat Shemot', date: '2027-01-02', category: 'parashat', hebrew: 'פרשת שמות' },
    { title: 'Rosh Chodesh', date: '2027-01-09', category: 'roshchodesh', hebrew: 'ראש חודש' }];
  __hebcalDown = false;
  __shabbatJson = { candles: '16:20', havdala: '17:25', source_pdf: 'ויחי-2026-12-23.pdf' };

  // 1. Not set up: the file does nothing
  reset(); at('2026-12-22T10:00:00+02:00');
  props.setProperty('ALIYOT_SHEET_ID', '');
  check('no sheet id: "עלייה" is not taken', text(M1, 'עלייה') === 'skip' && __sent.length === 0, __sent);
  check('no sheet id: an r: tap is not taken', itap(M1, 'r:k:simcha') === 'skip' && __sent.length === 0, __sent);
  check('no sheet id: roles says the module is off', roles().requests === false && roles().requesters.length === 0, roles());

  __resetSheets(ALY_TABS_, 'aly1');
  props.setProperty('ALIYOT_SHEET_ID', 'aly1');
  tab('גבאים').push(['דוד כהן', G1, A], ['משה לוי', G2, A], ['יוסי ישראלי', G3, B]);
  tab('רכזים') ;
  __sheets['רכזים']._data.push(['שרה הרכזת', COORD]);

  // 2. What starts a request
  reset();
  check('a long sentence with the word is not a request', text(M1, 'אתמול בשבת הייתה לי עלייה יפה מאוד וגם לאבא שלי תודה רבה') === 'skip' && __sent.length === 0, __sent);
  check('"עליית גג" is not a request', text(M1, 'עליית גג') === 'skip' && __sent.length === 0, __sent);
  check('"בקשות" from someone who is not a gabbai is not taken', text(M1, 'בקשות') === 'skip' && __sent.length === 0, __sent);
  check('nothing was created in the sheet yet', !__books.aly1['בקשות'], Object.keys(__books.aly1));
  check('the clock does not create the tab either', reqTick_(at('2026-12-24T20:00:00+02:00')) === 'none' && !__books.aly1['בקשות']);
  at('2026-12-22T10:00:00+02:00');
  check('"יארצייט" starts a request', text(M3, 'יארצייט') === 'handled' && /בקשת עלייה לתורה/.test(lastText(M3)), lastText(M3));
  check('the tab is created on the first request, with its header', tab('בקשות').length === 1 && tab('בקשות')[0][0] === 'מספר' && tab('בקשות')[0][11] === 'דווח לגבאים', tab('בקשות'));
  text(M3, 'ביטול');
  reset();
  check('"אפשר לבקש עלייה לשבת?" starts a request', text(M1, 'אפשר לבקש עלייה לשבת?') === 'handled');
  check('the opening explains and offers three kinds', /בקשת עלייה לתורה/.test(lastText(M1)) && /מה האירוע/.test(lastText(M1))
    && btnIds(M1).join() === 'r:k:simcha,r:k:yahr,r:k:other' && btnTitles(M1).join() === 'שמחה,יארצייט,סיבה אחרת', last(M1));

  // 3. The steps
  reset();
  check('another question at a button step is left to the info bot', text(M1, 'מתי מנחה') === 'skip' && __sent.length === 0, __sent);
  check('the kind is handled', itap(M1, 'r:k:simcha') === 'handled');
  const rows = listRows(M1);
  check('a list of the coming Shabbatot, with the portion', rows.length === 9 && rows[0].id === 'r:d:2026-12-26' && rows[0].title === '26.12 · ויחי' && rows[0].description === 'פרשת ויחי'
    && rows[1].id === 'r:d:2027-01-02' && rows[2].id === 'r:d:2027-01-09' && rows[2].title === 'שבת 9.1' && !('description' in rows[2]), rows.slice(0, 3));
  check('the last row is "another date"; titles fit WhatsApp', rows[8].id === 'r:d:other' && rows.every(r => r.title.length <= 24) && last(M1).interactive.action.button.length <= 20, rows[8]);
  reset();
  check('text that is not a date goes to the info bot', text(M1, 'רגע') === 'skip' && __sent.length === 0, __sent);
  check('the Shabbat is handled', ltap(M1, 'r:d:2026-12-26') === 'handled');
  check('the minyanim of the gabbaim tab, and "not known yet"', btnIds(M1).join() === 'r:m:0,r:m:1,r:m:any' && btnTitles(M1).join() === [A, B, 'עוד לא ידוע'].join()
    && lastText(M1).includes('שבת פרשת ויחי (26.12)'), last(M1));
  itap(M1, 'r:m:0');
  check('someone unknown is asked for a full name', /מה שמך המלא/.test(lastText(M1)), lastText(M1));
  text(M1, 'י');
  check('one letter is not a name', /כתבו שם מלא/.test(lastText(M1)), lastText(M1));
  text(M1, '=HYPERLINK("http://x.example";"יעקב כהן")');
  check('then for the people to be called up', /מי מבקש לעלות לתורה/.test(lastText(M1)), lastText(M1));
  reset();
  check('an image in the middle gets a hint', post(M1, { type: 'image', image: { id: 'x' } }) === 'handled' && /רק הודעות טקסט/.test(lastText(M1)), lastText(M1));
  text(M1, Array(9).fill('שם').join('\n'));
  check('too many names are refused', /עד 8 עולים/.test(lastText(M1)), lastText(M1));
  text(M1, '1. נועם בן יעקב\n2) יעקב בן אברהם, כהן');
  check('then for the occasion, worded for a simcha', /מה השמחה/.test(lastText(M1)), lastText(M1));
  reset(); text(M1, 'בר מצווה של נועם');
  const card = lastText(M1);
  check('the summary shows everything', /לבדיקה לפני שליחה/.test(card) && card.includes(`שמחה · שבת פרשת ויחי (26.12)\n${A}\nבר מצווה של נועם`)
    && card.includes('עולים:\n• נועם בן יעקב\n• יעקב בן אברהם, כהן') && card.includes('050-3330001'), card);
  check('three buttons: send, start again, cancel', btnIds(M1).join() === 'r:send,r:redo,r:abort' && btnTitles(M1).every(t => t.length <= 20), last(M1));
  check('nothing is stored before "send"', tab('בקשות').length === 1, tab('בקשות'));
  check('someone in the middle is on the list for the Worker, as a signature', roles().requesters.length === 1 && /^[0-9a-f]{64}$/.test(roles().requesters[0])
    && roles().requests === true && !JSON.stringify(roles()).includes('3330001'), roles());
  reset(); text(M1, 'אוקיי');
  check('text at the last step shows the summary again', /כדי לסיים בחרו באחד הכפתורים/.test(lastText(M1)) && btnIds(M1).length === 3 && tab('בקשות').length === 1, lastText(M1));
  reset();
  check('send is handled', itap(M1, 'r:send') === 'handled');
  check('one row, with every field', tab('בקשות').length === 2 && JSON.stringify(req(1).slice(2, 12)) === JSON.stringify(['2026-12-26', 'פרשת ויחי', A, 'שמחה',
    'HYPERLINK("http://x.example";"יעקב כהן")', M1, 'נועם בן יעקב\nיעקב בן אברהם, כהן', 'בר מצווה של נועם', 'פתוחה', '']) && req(1)[0] === 1 && req(1)[1] instanceof Date, req(1));
  check('a name that begins like a formula is stored without the sign', !/^[=+@-]/.test(req(1)[6]), req(1)[6]);
  check('the member gets the number and how to cancel', /הבקשה נרשמה ✅ \(מספר 1\)/.test(lastText(M1)) && /עלייה ביטול 1/.test(lastText(M1)) && /בידי הגבאי/.test(lastText(M1)), lastText(M1));
  check('and is off the list for the Worker', roles().requesters.length === 0, roles());
  reset(); itap(M1, 'r:send');
  check('a second "send" stores nothing', /כבר לא פתוחה/.test(lastText(M1)) && tab('בקשות').length === 2, lastText(M1));
  reset();
  check('after sending, a normal message is not taken', text(M1, 'תודה') === 'skip' && __sent.length === 0, __sent);

  // 4. A date in writing, a yahrzeit, "not known yet", and stopping
  reset(); text(M2, 'עלייה'); itap(M2, 'r:k:yahr'); ltap(M2, 'r:d:other');
  check('"another date" asks for it in writing', /כתבו את התאריך של השבת/.test(lastText(M2)), lastText(M2));
  text(M2, '45.13');
  check('a date that does not exist', /לא הצלחתי לקרוא את התאריך/.test(lastText(M2)), lastText(M2));
  text(M2, '30.12');
  check('a weekday: the Shabbat before and the one after are offered', /30\.12 אינו שבת/.test(lastText(M2)) && btnIds(M2).join() === 'r:d:2026-12-26,r:d:2027-01-02'
    && btnTitles(M2).join() === 'שבת 26.12,שבת 2.1', last(M2));
  text(M2, '1.2.2029');
  check('too far ahead', /רחוק מדי/.test(lastText(M2)), lastText(M2));
  text(M2, 'ב-9/1 בבקשה');
  check('a written Shabbat without a year is the next such date; no portion name: the date alone', /^שבת 9\.1\.\nבאיזה מניין/.test(lastText(M2)), lastText(M2));
  itap(M2, 'r:m:any'); text(M2, 'דן לוי'); text(M2, 'דן בן משה');
  check('a yahrzeit is asked whose and when', /יארצייט של מי/.test(lastText(M2)), lastText(M2));
  text(M2, 'אבי, משה בן דן, כ"ג בטבת');
  check('"not known yet" is shown as such', lastText(M2).includes('יארצייט · שבת 9.1\nמניין: עוד לא ידוע\nאבי, משה בן דן, כ"ג בטבת'), lastText(M2));
  itap(M2, 'r:send');
  check('stored with the date as its name', req(2)[0] === 2 && req(2)[2] === '2027-01-09' && req(2)[3] === '9.1' && req(2)[4] === 'עוד לא ידוע' && req(2)[5] === 'יארצייט', req(2));
  reset(); text(M2, 'עלייה'); itap(M2, 'r:k:other'); ltap(M2, 'r:d:2027-01-02'); itap(M2, 'r:m:1'); text(M2, 'דן לוי');
  check('"ביטול" in the middle stops, and nothing is stored', (text(M2, 'ביטול'), /בוטלה?, הבקשה לא נשלחה/.test(lastText(M2))) && tab('בקשות').length === 3 && roles().requesters.length === 0, lastText(M2));
  reset();
  check('after stopping, text is not taken', text(M2, 'דן בן משה') === 'skip' && __sent.length === 0, __sent);
  check('a button of a request that is gone says so', (itap(M2, 'r:m:1'), /כבר לא פתוחה/.test(lastText(M2))), lastText(M2));
  text(M2, 'עלייה'); itap(M2, 'r:k:simcha'); ltap(M2, 'r:d:2026-12-19');
  check('a Shabbat that has passed is refused, and the list comes again', /כבר עברה/.test(lastText(M2)) && listRows(M2).length === 9, lastText(M2));
  itap(M2, 'r:abort');
  check('the cancel button stops too', /בוטל, הבקשה לא נשלחה/.test(lastText(M2)) && roles().requesters.length === 0, lastText(M2));

  // 5. When the list cannot be sent, the date is asked in writing
  reset(); text(M3, 'עלייה');
  __failFor[M3 + ':interactive'] = 131009;
  itap(M3, 'r:k:simcha');
  delete __failFor[M3 + ':interactive'];
  check('list refused: a plain question instead', last(M3).type === 'text' && /כתבו את התאריך של השבת/.test(lastText(M3)), last(M3));
  text(M3, '2.1');
  check('and the written date carries on', /שבת פרשת שמות \(2\.1\)/.test(lastText(M3)) && btnIds(M3).length === 3, lastText(M3));
  text(M3, 'ביטול');

  // 6. Someone whose full name is known is not asked for it; with one minyan there is no minyan question
  reset(); text(G1, 'עלייה'); itap(G1, 'r:k:simcha'); ltap(G1, 'r:d:2027-01-02'); itap(G1, 'r:m:0');
  check('a gabbai is not asked for a name', /מי מבקש לעלות לתורה/.test(lastText(G1)), lastText(G1));
  text(G1, 'דוד בן אהרן'); text(G1, 'הולדת בת');
  check('and the name from the gabbaim tab is on the request', lastText(G1).includes('מבקש/ת: דוד כהן, '), lastText(G1));
  itap(G1, 'r:abort');
  reset(); text(COORD, 'עלייה'); itap(COORD, 'r:k:other'); ltap(COORD, 'r:d:2027-01-02'); itap(COORD, 'r:m:1');
  check('a coordinator is not asked for a name either', /מי מבקש לעלות לתורה/.test(lastText(COORD)), lastText(COORD));
  text(COORD, 'ביטול');
  const keep = tab('גבאים').splice(2);            // one minyan only
  reset(); text(M3, 'עלייה'); itap(M3, 'r:k:simcha'); ltap(M3, 'r:d:2027-01-02');
  check('one minyan: straight to the name', /מה שמך המלא/.test(lastText(M3)), lastText(M3));
  text(M3, 'ביטול');
  tab('גבאים').push(...keep);

  // 7. Living next to hesed and to the gabbaim's record
  reset(); text(COORD, 'קריאה');
  check('a coordinator opening a call: a text with the word stays with hesed', text(COORD, 'ארוחה אחרי עלייה לתורה') === 'handled' && /מתי\?/.test(lastText(COORD)), lastText(COORD));
  text(COORD, 'ביטול');
  reset(); text(M3, 'עלייה'); itap(M3, 'r:k:simcha'); ltap(M3, 'r:d:2027-01-02'); itap(M3, 'r:m:0');
  check('"חסד" in the middle of a request reaches hesed', text(M3, 'חסד') === 'handled' && /מערך החסד/.test(lastText(M3)), lastText(M3));
  text(M3, 'נחום לוי');
  check('and the request carries on afterwards', /מי מבקש לעלות לתורה/.test(lastText(M3)), lastText(M3));
  reset(); text(M3, 'עלייה');
  check('"עלייה" in the middle starts again', /מה האירוע/.test(lastText(M3)), lastText(M3));
  text(M3, 'ביטול');
  reset(); text(G1, 'עליות');
  check('"עליות" from a gabbai is still the record of last Shabbat, now with the new command', /רישום העליות|עוד אין שבת פתוחה/.test(lastText(G1)) && /בקשות: בקשות לעלייה/.test(lastText(G1)), lastText(G1));
  const realReq = window.reqMessage_;
  window.reqMessage_ = () => { throw new Error('boom'); };
  reset();
  const e1 = itap(M3, 'r:send'), e2 = text(M3, 'עלייה'), e3 = text(M3, 'חסד');
  check('module throws: an "r:" button returns an error, so the Worker tells the member', e1 === 'error', e1);
  check('module throws: other messages go on to hesed and the info bot', e2 === 'skip' && e3 === 'handled' && __sheets['יומן']._data.some(r => /שגיאה בבקשות העליות/.test(r[2])), [e2, e3]);
  window.reqMessage_ = realReq;

  // 8. Until when a request can be made, and when the gabbaim are written to
  const P = iso => alyParts_(new Date(iso));
  const SH = '2026-12-26';
  const may = (iso, yomtov) => reqMaySend_(P(iso), SH, yomtov === null ? null : { label: 'x', yomtov: yomtov || [] });
  check('next Shabbat: from a weekday, from Friday, and on Shabbat itself', reqNextShabbat_(P('2026-12-22T10:00:00+02:00')) === SH && reqNextShabbat_(P('2026-12-25T10:00:00+02:00')) === SH
    && reqNextShabbat_(P('2026-12-26T10:00:00+02:00')) === '2027-01-02');
  forget();
  check('Friday: until an hour and a half before candle lighting on the weekly sheet', reqCutoff_(SH) === '14:50', reqCutoff_(SH));
  forget(); __shabbatJson = { candles: '16:20', source_pdf: 'ויגש-2026-12-16.pdf' };
  check('Friday: an old weekly sheet is not trusted', reqCutoff_(SH) === '13:00', reqCutoff_(SH));
  forget(); __shabbatJson = { candles: '9:00', source_pdf: 'ויחי-2026-12-23.pdf' };
  check('Friday: an impossible candle time falls back', reqCutoff_(SH) === '13:00');
  forget(); __shabbatJson = null;
  check('Friday: no weekly sheet falls back', reqCutoff_(SH) === '13:00');
  forget(); __shabbatJson = { candles: '16:20', havdala: '17:25', source_pdf: 'ויחי-2026-12-23.pdf' };
  check('not before Thursday evening', !may('2026-12-22T10:00:00+02:00') && !may('2026-12-23T21:00:00+02:00') && !may('2026-12-24T19:59:00+02:00'));
  check('from Thursday 20:00 until Friday before candle lighting', may('2026-12-24T20:00:00+02:00') && may('2026-12-25T08:00:00+02:00') && may('2026-12-25T14:49:00+02:00') && !may('2026-12-25T14:50:00+02:00'));
  check('no answer from Hebcal: do not send', !may('2026-12-24T20:30:00+02:00', null));
  check('Friday is yom tov: Thursday morning until 15:00, not Thursday evening', may('2026-12-24T10:00:00+02:00', ['2026-12-25']) && !may('2026-12-24T15:00:00+02:00', ['2026-12-25'])
    && !may('2026-12-24T20:30:00+02:00', ['2026-12-25']) && !may('2026-12-23T21:00:00+02:00', ['2026-12-25']));
  check('Thursday and Friday are yom tov: Wednesday until 15:00', may('2026-12-23T10:00:00+02:00', ['2026-12-24', '2026-12-25']) && !may('2026-12-23T15:30:00+02:00', ['2026-12-24', '2026-12-25'])
    && !may('2026-12-22T21:00:00+02:00', ['2026-12-24', '2026-12-25']));
  check('Thursday is yom tov: only after it ends, and on Friday', !may('2026-12-24T20:30:00+02:00', ['2026-12-24']) && may('2026-12-24T21:30:00+02:00', ['2026-12-24']) && may('2026-12-25T09:00:00+02:00', ['2026-12-24']));
  check('a request is open until that last moment', reqOpen_(SH, P('2026-12-25T14:49:00+02:00')) && !reqOpen_(SH, P('2026-12-25T14:50:00+02:00')) && !reqOpen_(SH, P('2026-12-26T10:00:00+02:00'))
    && reqOpen_('2027-01-02', P('2026-12-26T10:00:00+02:00')) && !reqOpen_('2026-12-27', P('2026-12-22T10:00:00+02:00')) && !reqOpen_('x', P('2026-12-22T10:00:00+02:00')));
  check('late on Friday the list starts a week later', reqUpcoming_(P('2026-12-25T15:00:00+02:00'))[0].ymd === '2027-01-02' && reqUpcoming_(P('2026-12-25T10:00:00+02:00'))[0].ymd === SH);
  const pd = (t, now) => reqParseDate_(t, P(now || '2026-12-22T10:00:00+02:00'));
  check('dates: day and month, with a year, a past date rolls to next year, nonsense', pd('26.12') === '2026-12-26' && pd('2/1/27') === '2027-01-02' && pd('3-1-2027') === '2027-01-03'
    && pd('20.12') === '2027-12-20' && pd('31.2') === '' && pd('שבת הבאה') === null, [pd('26.12'), pd('2/1/27'), pd('20.12'), pd('31.2')]);
  check('summary wording', reqWhat_([{ status: 'פתוחה' }], true) === 'בקשה אחת' && reqWhat_([{ status: 'פתוחה' }, { status: 'פתוחה' }], true) === '2 בקשות'
    && reqWhat_([{ status: 'פתוחה' }, { status: 'בוטלה' }, { status: 'בוטלה' }], false) === 'בקשה חדשה אחת, 2 ביטולים' && reqWhat_([{ status: 'בוטלה' }], false) === 'ביטול אחד');

  // 9. The summary to the gabbaim
  __resetSheets(ALY_TABS_, 'aly1');
  tab('גבאים').push(['דוד כהן', G1, A], ['משה לוי', G2, A], ['יוסי ישראלי', G3, B], ['בלי מספר', '', A]);
  at('2026-12-22T10:00:00+02:00');
  ask(M1, { ymd: SH, m: 0, who: 'יעקב כהן', olim: 'נועם בן יעקב\nיעקב בן אברהם', details: 'בר מצווה של נועם' });
  ask(M2, { ymd: SH, m: 'any', who: 'דן לוי', kind: 'yahr', olim: 'דן בן משה', details: 'אבי, כ"ג בטבת' });
  ask(M2, { ymd: '2027-01-02', m: 1, who: 'דן לוי' });
  check('three requests are stored', tab('בקשות').length === 4 && req(3)[2] === '2027-01-02' && req(3)[4] === B, tab('בקשות'));
  reset();
  check('Tuesday: the clock leaves at once', reqTick_(at('2026-12-22T12:00:00+02:00')) === 'outside' && __sent.length === 0);
  check('Wednesday: too early', reqTick_(at('2026-12-23T12:00:00+02:00')) === 'quiet' && __sent.length === 0);
  check('Thursday before 20:00: too early', reqTick_(at('2026-12-24T19:30:00+02:00')) === 'quiet' && __sent.length === 0);
  check('the middle of the night: nothing is sent', reqTick_(at('2026-12-24T23:30:00+02:00')) === 'night' && __sent.length === 0);
  forget(); __hebcalDown = true;
  check('Hebcal is down: nothing is sent', reqTick_(at('2026-12-24T20:00:00+02:00')) === 'quiet' && __sent.length === 0);
  __hebcalDown = false; forget();
  check('Thursday 20:00: sent', reqTick_(at('2026-12-24T20:00:00+02:00')) === 'done');
  const t1 = last(G1), t3 = last(G3);
  check('the gabbai gets the template', t1.type === 'template' && t1.template.name === 'aliyot_requests_update' && t1.template.language.code === 'he', t1);
  check('template params: first name, Shabbat, minyan, how many', t1.template && JSON.stringify(tplParams(t1)) === JSON.stringify(['דוד', 'פרשת ויחי (26.12)', A, '2 בקשות']), t1.template);
  check('the button opens that Shabbat', t1.template && t1.template.components[1].parameters[0].payload === 'r:show:2026-12-26', t1.template);
  check('the other minyan hears only of the request with no minyan', t3.template && JSON.stringify(tplParams(t3)) === JSON.stringify(['יוסי', 'פרשת ויחי (26.12)', B, 'בקשה אחת']), t3);
  check('one message per gabbai, none to a row without a phone', sentTo(G1).length === 1 && sentTo(G2).length === 1 && sentTo(G3).length === 1 && __sent.length === 3, __sent.map(s => s.to));
  check('what the gabbaim saw is marked; next week is untouched', req(1)[11] === 'פתוחה' && req(2)[11] === 'פתוחה' && req(3)[11] === '', tab('בקשות').map(r => r[11]));
  check('the send is in the log', tab('יומן').some(r => r[2] === `סיכום בקשות: ${A}` && /2 בקשות, נשלח ל-2 מתוך 2/.test(r[3])), tab('יומן'));
  check('the log names every gabbai who got it', [G1, G2, G3].every(g => tab('יומן').some(r => r[1] === g && r[2] === 'סיכום הבקשות לשבת 2026-12-26 נשלח אליו/ה' && r[3] === alyMine_(g)[0].minyan && r[4] === alyMine_(g)[0].name)), tab('יומן').slice(-6));
  const nShow = tab('יומן').length; tap(G1, 'r:show:2026-12-26'); text(G1, 'בקשות');
  check('the log says which gabbai opened the list, by the button and by the word', tab('יומן').slice(nShow).some(r => r[1] === G1 && r[2] === 'לחיצה: הצגת הבקשות' && r[3] === 'שבת 2026-12-26' && r[4] === 'דוד כהן')
    && tab('יומן').slice(nShow).some(r => r[1] === G1 && r[2] === 'פקודה: בקשות' && r[4] === 'דוד כהן'), tab('יומן').slice(nShow));
  reset();
  check('the next tick has nothing new', reqTick_(at('2026-12-24T20:30:00+02:00')) === 'none' && __sent.length === 0);

  // 10. After the summary: a late request and a cancellation go out as an update
  at('2026-12-25T09:00:00+02:00');
  ask(M1, { ymd: SH, m: 1, who: 'יעקב כהן', olim: 'אורח אחד', details: 'אורח מחו"ל' });
  reset();
  check('someone else cannot cancel a request', (text(M2, 'עלייה ביטול 1'), /לא מצאתי בקשה פתוחה מספר 1/.test(lastText(M2))) && req(1)[10] === 'פתוחה', lastText(M2));
  check('the owner cancels', text(M1, 'עלייה בטל 1') === 'handled' && req(1)[10] === 'בוטלה' && /בקשה 1 בוטלה\. הגבאי יקבל עדכון/.test(lastText(M1)), lastText(M1));
  reset(); aliyotTick();                                  // the gabbaim's clock runs the requests too
  check('the update: a cancellation to one minyan, a new request to the other', sentTo(G1).length === 1 && tplParams(last(G1))[3] === 'ביטול אחד' && sentTo(G2).length === 1
    && sentTo(G3).length === 1 && tplParams(last(G3))[3] === 'בקשה חדשה אחת' && __sent.length === 3, __sent.map(s => [s.to, s.template && tplParams(s)[3]]));
  check('both are marked as seen', req(1)[11] === 'בוטלה' && req(4)[11] === 'פתוחה', tab('בקשות').map(r => r[11]));
  at('2026-12-25T15:00:00+02:00'); reset(); text(M3, 'עלייה'); itap(M3, 'r:k:simcha');
  check('late on Friday this Shabbat is no longer offered', listRows(M3)[0].id === 'r:d:2027-01-02', listRows(M3)[0]);
  ltap(M3, 'r:d:' + SH);
  check('and a tap on an old button for it is refused', /מאוחר מדי/.test(lastText(M3)), lastText(M3));
  text(M3, 'ביטול');
  reset(); text(M2, 'עלייה ביטול 2');
  check('a late cancellation: the member is told to tell the gabbai', /כדאי להודיע לו ישירות/.test(lastText(M2)) && req(2)[10] === 'בוטלה', lastText(M2));
  reset();
  check('and nothing more is sent before Shabbat', reqTick_(at('2026-12-25T15:00:00+02:00')) === 'quiet' && __sent.length === 0);
  check('on Shabbat the clock looks at next week only', reqTick_(at('2026-12-26T10:00:00+02:00')) === 'outside' && __sent.length === 0);

  // 11. What a gabbai sees
  at('2026-12-25T10:00:00+02:00'); reset();
  check('the template button is handled', tap(G1, 'r:show:' + SH) === 'handled');
  const seen1 = lastText(G1);
  check('the list of that Shabbat for that minyan', seen1.includes('*בקשות לעלייה · שבת פרשת ויחי (26.12)*') && seen1.includes('בקשה 1 בוטלה (יעקב כהן, שמחה)') && seen1.includes('בקשה 2 בוטלה (דן לוי, יארצייט)')
    && !seen1.includes('בקשה 4') && !seen1.includes('בקשה 3'), seen1);
  reset(); tap(G3, 'r:show:' + SH);
  const seen3 = lastText(G3);
  check('an open request is shown in full, with who asked and a phone', seen3.includes('*בקשה 4*\nשמחה · שבת פרשת ויחי (26.12)\n' + B + '\nאורח מחו"ל\n\nעולים:\n• אורח אחד\n\nמבקש/ת: יעקב כהן, ')
    && seen3.includes('050-3330001') && /בקשה אחת\.$/.test(seen3), seen3);
  check('an open request has a WhatsApp link to who asked, and a cancelled one does not', /מבקש\/ת: יעקב כהן, [^\n]+\n💬 https:\/\/wa\.me\/972\d{9}(\n|$)/.test(seen3) && !reqLine_({ id: '9', status: 'בוטלה', name: 'דן', kind: 'שמחה', phone: '972500000001' }).includes('wa.me'), seen3);
  check('the contact line: a mobile in any form, a foreign number, a landline, and nothing usable', reqContact_('050-0000001') === '💬 https://wa.me/972500000001' && reqContact_('500000001') === '💬 https://wa.me/972500000001' && reqContact_('+1 (202) 555-0100') === '💬 https://wa.me/12025550100' && /^☎️ /.test(reqContact_('02-5550100')) && !reqContact_('02-5550100').includes('wa.me') && ['', null, '123', 'אין'].every(x => reqContact_(x) === ''), ['050-0000001', '500000001', '+1 (202) 555-0100', '02-5550100', '', '123'].map(reqContact_));
  reset(); tap(G1, 'r:show:2026-12-12');
  check('a Shabbat with no requests', /אין בקשות לשבת הזו/.test(lastText(G1)), lastText(G1));
  check('with no cards tab there is no link to the sheet', !seen3.includes('docs.google') && !lastText(G1).includes('docs.google'), lastText(G1));
  reset(); tap(STRANGER, 'r:show:' + SH);
  check('someone who is not a gabbai is told so', /רק לגבאים/.test(lastText(STRANGER)) && !lastText(STRANGER).includes('docs.google'), lastText(STRANGER));
  reset();
  check('"בקשות" from a gabbai is handled', text(G3, 'בקשות') === 'handled');
  check('all the coming Shabbatot of that minyan', lastText(G3).includes('שבת פרשת ויחי (26.12)') && lastText(G3).includes('*בקשות לעלייה · שבת פרשת שמות (2.1)*') && lastText(G3).includes('*בקשה 3*')
    && /נשלח אליך סיכום/.test(lastText(G3)), lastText(G3));
  at('2026-12-27T09:00:00+02:00'); reset(); text(G1, 'בקשות');
  check('a gabbai with nothing ahead', /אין כרגע בקשות/.test(lastText(G1)), lastText(G1));

  // 12. A week in which no gabbai could be reached: tried again, not marked
  __failFor[G3 + ':template'] = 132001;
  reset();
  check('every send failed', reqTick_(at('2026-12-31T20:00:00+02:00')) === 'failed' && req(3)[11] === '', [req(3)]);
  check('the log names the gabbai it did not reach', tab('יומן').some(r => /^סיכום הבקשות לשבת .* לא נשלח$/.test(r[2]) && /132001/.test(r[3]) && r[1] && r[4]), tab('יומן').slice(-3));
  check('the failure is in the log, with the code', tab('יומן').some(r => r[2] === `סיכום בקשות: ${B}` && /נשלח ל-0 מתוך 1 \(132001/.test(r[3])), tab('יומן').slice(-2));
  delete __failFor[G3 + ':template'];
  reset();
  check('the next tick sends it', reqTick_(at('2026-12-31T20:30:00+02:00')) === 'done' && sentTo(G3).length === 1 && JSON.stringify(tplParams(last(G3))) === JSON.stringify(['יוסי', 'פרשת שמות (2.1)', B, 'בקשה אחת'])
    && req(3)[11] === 'פתוחה', [__sent, req(3)]);

  // 13. Open requests are shown when asking again, and there is a limit
  at('2026-12-27T09:00:00+02:00'); reset(); text(M2, 'עלייה');
  check('asking again lists the open requests and how to cancel', lastText(M2).includes('הבקשות הפתוחות שלך:\n• 3 · שבת פרשת שמות (2.1) · שמחה\nלביטול: עלייה ביטול 3') && btnIds(M2).length === 3, lastText(M2));
  text(M2, 'ביטול');
  for (let i = 0; i < 4; i++) ask(M2, { ymd: '2027-01-09', m: 0, who: 'דן לוי' });
  reset(); text(M2, 'עלייה');
  check('five open requests: no sixth', /יש לך כבר 5 בקשות פתוחות/.test(lastText(M2)) && btnIds(M2).length === 0 && roles().requesters.length === 0, lastText(M2));

  // 14. A very long request is shown in two messages
  reset(); text(M3, 'עלייה'); itap(M3, 'r:k:other'); ltap(M3, 'r:d:2027-01-09'); itap(M3, 'r:m:0'); text(M3, 'נחום לוי');
  text(M3, Array.from({ length: 8 }, (_, i) => ('עולה מספר ' + i + ' ').repeat(5)).join('\n'));
  const maxCard = REQ.maxCard; REQ.maxCard = 300;
  reset(); text(M3, 'פרט '.repeat(80));
  REQ.maxCard = maxCard;
  check('long summary: the text first, then the buttons', sentTo(M3).length === 2 && sentTo(M3)[0].type === 'text' && /לבדיקה לפני שליחה/.test(sentTo(M3)[0].text.body)
    && btnIds(M3).join() === 'r:send,r:redo,r:abort', sentTo(M3).map(s => s.type));
  const nAb = tab('יומן').length; itap(M3, 'r:abort');
  check('a request stopped in the middle is logged, with the step and the name the member wrote', tab('יומן').slice(nAb).some(r => r[1] === M3 && r[2] === 'לחיצה: ביטול')
    && tab('יומן').slice(nAb).some(r => r[1] === M3 && r[2] === 'בקשת עלייה בוטלה באמצע' && r[3] === 'בשלב: confirm' && r[4]), tab('יומן').slice(nAb));
  check('the steps of a request are in the log: the start, the kind, the Shabbat, the send', ['התחלת בקשת עלייה', 'לחיצה: סוג האירוע', 'לחיצה: בחירת שבת', 'לחיצה: לשלוח את הבקשה'].every(ev => tab('יומן').some(r => r[1] === M1 && r[2] === ev))
    && tab('יומן').some(r => r[1] === M1 && /^בקשת עלייה \d+$/.test(r[2]) && r[4]), tab('יומן').filter(r => r[1] === M1).map(r => r.slice(2)));

  props.setProperty('ALIYOT_SHEET_ID', '');
  __shabbatJson = null;
  window.alyNow_ = () => new Date();
  return results;
};
