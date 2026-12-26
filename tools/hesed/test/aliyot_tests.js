// Scenario tests for aliyot.gs (the gabbaim's record of who was called to the Torah). All names and numbers are fictional.
window.runAliyotTests = function () {
  const results = [];
  const check = (name, cond, info) => results.push({ name: 'aliyot: ' + name, ok: !!cond, info: cond ? '' : String(JSON.stringify(info)).slice(0, 700) });

  const G1 = '972502220001', G2 = '972502220002', G3 = '972502220003', STRANGER = '972502220009';
  const A = "מניין א'", B = "מניין ב'";
  let mid = 0;
  const post = (from, msg) => doPost({ postData: { contents: JSON.stringify({ k: 'k123', payload: {
    entry: [{ changes: [{ value: { contacts: [{ wa_id: from, profile: { name: '' } }], messages: [Object.assign({ id: 'a' + (++mid), from }, msg)] } }] }] } }) } }).text;
  const text = (from, body) => post(from, { type: 'text', text: { body } });
  const tap = (from, payload) => post(from, { type: 'button', button: { payload, text: 'x' } });           // a template button
  const itap = (from, id) => post(from, { type: 'interactive', interactive: { type: 'button_reply', button_reply: { id, title: 'x' } } });
  const sentTo = to => __sent.filter(s => s.to === to);
  const last = to => { const s = sentTo(to); return s[s.length - 1] || {}; };
  const lastText = to => { const m = last(to); return m.type === 'text' ? m.text.body : m.type === 'interactive' ? m.interactive.body.text : JSON.stringify(m); };
  const btnIds = to => { const m = last(to); return m.type === 'interactive' ? m.interactive.action.buttons.map(b => b.reply.id) : []; };
  const btnTitles = to => { const m = last(to); return m.type === 'interactive' ? m.interactive.action.buttons.map(b => b.reply.title) : []; };
  const reset = () => { __sent.length = 0; };
  const tab = n => __books.aly1[n]._data;
  const props = PropertiesService.getScriptProperties();
  const at = iso => { const d = new Date(iso); window.alyNow_ = () => d; return d; };
  const ses = i => tab('שבתות')[i];
  const EIGHT = ['אברהם כהן', 'יצחק לוי', 'יעקב ישראלי', 'ראובן א', 'שמעון ב', 'לוי ג', 'יהודה ד', 'יששכר ה'];

  __resetSheets(TABS_);
  Object.keys(__cache).forEach(k => delete __cache[k]);
  __hebcalItems = [{ title: 'Parashat Vayigash', date: '2026-12-19', category: 'parashat', hebrew: 'פרשת ויגש' },
    { title: 'Asara B\'Tevet', date: '2026-12-20', category: 'holiday', hebrew: 'עשרה בטבת' }];
  __shabbatJson = { havdala: '17:20', source_pdf: 'ויגש-2026-12-16.pdf' };

  // 1. Not set up: the file does nothing, and hesed works as before
  reset(); at('2026-12-19T18:00:00+02:00');
  aliyotTick();
  check('no sheet id: the tick sends nothing', __sent.length === 0, __sent);
  check('no sheet id: a g: tap is not taken', itap(G1, 'g:yes:1') === 'skip' && __sent.length === 0, __sent);
  check('no sheet id: roles has no gabbaim', JSON.parse(doPost({ postData: { contents: JSON.stringify({ k: 'k123', op: 'roles' }) } }).text).gabbaim.length === 0);

  __resetSheets(ALY_TABS_, 'aly1');
  props.setProperty('ALIYOT_SHEET_ID', 'aly1');
  tab('גבאים').push(['דוד כהן', '050-2220001', A], ['משה לוי', 502220002, A], ['יוסי ישראלי', '+972 50-222-0003', B], ['בלי מספר', '', A]);

  // 2. When to write to the gabbaim
  check('threshold: an hour after havdala on the weekly sheet', alyThreshold_('2026-12-19') === '18:20', alyThreshold_('2026-12-19'));
  __shabbatJson = { havdala: '17:20', source_pdf: 'מקץ-2026-12-02.pdf' };
  check('threshold: an old weekly sheet is not trusted', alyThreshold_('2026-12-19') === '21:30', alyThreshold_('2026-12-19'));
  __shabbatJson = { havdala: '17:20', source_pdf: 'x-2026-12-23.pdf' };
  check('threshold: a sheet uploaded after that Shabbat is not trusted', alyThreshold_('2026-12-19') === '21:30');
  __shabbatJson = { havdala: '9:00', source_pdf: 'ויגש-2026-12-16.pdf' };
  check('threshold: an impossible havdala time falls back', alyThreshold_('2026-12-19') === '21:30');
  __shabbatJson = null;
  check('threshold: no weekly sheet falls back', alyThreshold_('2026-12-19') === '21:30');
  __shabbatJson = { havdala: '17:20', source_pdf: 'ויגש-2026-12-16.pdf' };

  const P = iso => alyParts_(new Date(iso));
  const may = (iso, yomtov) => { const p = P(iso); return alyMaySend_(p, alyLastShabbat_(p), yomtov === null ? null : { label: 'x', yomtov: yomtov || [] }); };
  check('parts: Israel time and weekday', JSON.stringify(P('2026-12-19T23:30:00+02:00')) === JSON.stringify({ ymd: '2026-12-19', hm: '23:30', dow: 6 }), P('2026-12-19T23:30:00+02:00'));
  check('parts: late UTC evening is already the next day in Israel', P('2026-12-19T22:30:00Z').ymd === '2026-12-20' && P('2026-12-19T22:30:00Z').dow === 0);
  check('on Shabbat itself: never', !may('2026-12-19T10:00:00+02:00') && !may('2026-12-19T18:19:00+02:00'));
  check('after Shabbat: yes', may('2026-12-19T18:20:00+02:00') && may('2026-12-20T09:00:00+02:00'));
  check('no answer from Hebcal: do not send', !may('2026-12-19T18:30:00+02:00', null));
  check('Sunday is yom tov: not on Saturday night', !may('2026-12-19T22:00:00+02:00', ['2026-12-20']));
  check('Sunday is yom tov: not during the day', !may('2026-12-20T12:00:00+02:00', ['2026-12-20']) && !may('2026-12-20T21:00:00+02:00', ['2026-12-20']));
  check('Sunday is yom tov: yes after it ends', may('2026-12-20T21:30:00+02:00', ['2026-12-20']));
  check('two days of yom tov: not between them', !may('2026-12-20T22:00:00+02:00', ['2026-12-20', '2026-12-21']) && may('2026-12-21T21:45:00+02:00', ['2026-12-20', '2026-12-21']));
  check('Shabbat that is yom tov, and Sunday too: only after Sunday', !may('2026-12-19T22:00:00+02:00', ['2026-12-19', '2026-12-20']) && may('2026-12-20T22:00:00+02:00', ['2026-12-19', '2026-12-20']));
  check('the eve of yom tov: only until the afternoon', may('2026-12-21T10:00:00+02:00', ['2026-12-22']) && !may('2026-12-21T16:00:00+02:00', ['2026-12-22']));

  // 3. The tick
  reset();
  check('Friday: outside the window', alyTick_(at('2026-12-18T20:00:00+02:00')) === 'outside' && __sent.length === 0);
  check('Tuesday: outside the window', alyTick_(at('2026-12-22T10:00:00+02:00')) === 'outside');
  __hebcalDown = true;
  check('Hebcal is down: nothing is sent', alyTick_(at('2026-12-19T18:30:00+02:00')) === 'quiet' && __sent.length === 0 && tab('שבתות').length === 1, [__sent, tab('שבתות')]);
  __hebcalDown = false;
  check('Shabbat morning: the clock leaves at once', alyTick_(at('2026-12-19T11:00:00+02:00')) === 'early' && __sent.length === 0);
  check('Shabbat afternoon: quiet', alyTick_(at('2026-12-19T16:00:00+02:00')) === 'quiet' && __sent.length === 0 && tab('שבתות').length === 1, tab('שבתות'));
  check('ten minutes before the threshold: quiet', alyTick_(at('2026-12-19T18:10:00+02:00')) === 'quiet' && __sent.length === 0);
  check('the middle of the night: nothing is sent', alyTick_(at('2026-12-20T02:00:00+02:00')) === 'night' && __sent.length === 0);
  __failFor[G2 + ':template'] = 131026;
  check('after Shabbat: sent', alyTick_(at('2026-12-19T18:30:00+02:00')) === 'done');
  delete __failFor[G2 + ':template'];
  check('a row per minyan', tab('שבתות').length === 3 && ses(1)[0] === 1 && ses(1)[1] === '2026-12-19' && ses(1)[2] === 'פרשת ויגש' && ses(1)[3] === A && ses(1)[4] === 'ממתין'
    && ses(2)[3] === B, tab('שבתות'));
  const t1 = last(G1), t3 = last(G3);
  check('gabbai gets the template', t1.type === 'template' && t1.template.name === 'aliyot_record' && t1.template.language.code === 'he', t1);
  check('template params: first name, Shabbat, minyan', t1.template && JSON.stringify(t1.template.components[0].parameters.map(p => p.text)) === JSON.stringify(['דוד', 'פרשת ויגש', A]), t1.template);
  check('template buttons carry the session id', t1.template && t1.template.components[1].parameters[0].payload === 'g:yes:1' && t1.template.components[2].parameters[0].payload === 'g:no:1', t1.template);
  check('the other minyan gets its own session', t3.template && t3.template.components[0].parameters[2].text === B && t3.template.components[1].parameters[0].payload === 'g:yes:2', t3);
  check('one message per gabbai, none to a row without a phone', sentTo(G1).length === 1 && sentTo(G2).length === 1 && sentTo(G3).length === 1 && __sent.length === 3, __sent.map(s => s.to));
  check('the count of sent messages is kept; a failure is logged', ses(1)[5] === 1 && ses(2)[5] === 1 && tab('יומן').some(r => r[1] === G2 && /לא נשלחה/.test(r[2]) && /131026/.test(r[3])), [ses(1), tab('יומן')]);
  reset();
  check('the next tick does not send again', alyTick_(at('2026-12-19T18:30:00+02:00')) === 'sent' && alyTick_(at('2026-12-20T09:00:00+02:00')) === 'sent' && __sent.length === 0 && tab('שבתות').length === 3);
  check('Hebcal was asked once (cached)', __fetched.filter(u => u.includes('hebcal.com')).length === 2, __fetched);   // one failed call, one good

  // 4. Who may answer
  reset(); at('2026-12-19T18:05:00+02:00');
  check('a stranger tapping a g: button is told it is for gabbaim', tap(STRANGER, 'g:yes:1') === 'handled' && /רק לגבאים/.test(lastText(STRANGER)) && ses(1)[4] === 'ממתין', lastText(STRANGER));
  reset();
  check('"גבאי" from a stranger is not taken', text(STRANGER, 'גבאי') === 'skip' && __sent.length === 0, __sent);
  check('a normal question from a gabbai is not taken', text(G1, 'מתי מנחה') === 'skip' && __sent.length === 0, __sent);
  check('"חסד" from a gabbai still reaches hesed', text(G1, 'חסד') === 'handled' && /מערך החסד/.test(lastText(G1)), lastText(G1));
  reset();
  check('an image from a gabbai who is not filling in is not taken', post(G1, { type: 'image', image: { id: 'x' } }) === 'skip' && __sent.length === 0);

  // 5. "No" and "yes"
  reset();
  check('"no" is thanked and logged', tap(G2, 'g:no:1') === 'handled' && /שבוע טוב/.test(lastText(G2)) && ses(1)[4] === 'ממתין' && tab('יומן').some(r => r[1] === G2 && r[2] === 'לא היה גבאי'), lastText(G2));
  reset();
  check('"yes" is handled', tap(G1, 'g:yes:1') === 'handled');
  check('the session is taken by that gabbai', ses(1)[4] === 'בתהליך' && ses(1)[6] === 'דוד כהן' && ses(1)[7] === G1, ses(1));
  check('the gabbai is asked for the names, in order', /מי עלה לתורה/.test(lastText(G1)) && lastText(G1).includes(A) && lastText(G1).includes('כהן\nלוי\nשלישי\nרביעי\nחמישי\nשישי\nשביעי\nמפטיר'), lastText(G1));
  reset(); tap(G2, 'g:yes:1');
  check('a second gabbai is told who is on it', /דוד כהן כבר רושם/.test(lastText(G2)) && ses(1)[7] === G1, lastText(G2));
  reset(); tap(G1, 'g:yes:99');
  check('a session that does not exist', /לא מצאתי/.test(lastText(G1)), lastText(G1));

  // 6. Names, notes, confirm, save
  reset();
  check('an image in the middle gets a hint', post(G1, { type: 'image', image: { id: 'x' } }) === 'handled' && /רק הודעות טקסט/.test(lastText(G1)), lastText(G1));
  check('an empty list is refused', (text(G1, '-'), /לא מצאתי שמות/.test(lastText(G1))), lastText(G1));
  check('too many lines are refused', (text(G1, Array(15).fill('שם').join('\n')), /יותר מ-14 שורות/.test(lastText(G1))), lastText(G1));
  reset();
  check('the names are handled', text(G1, EIGHT.join('\n')) === 'handled');
  check('the count comes back, with a "no notes" button', /קיבלתי 8 עולים/.test(lastText(G1)) && btnIds(G1).join() === 'g:nonotes', last(G1));
  itap(G1, 'g:nonotes');
  check('the summary lists every aliyah', /לבדיקה לפני שמירה/.test(lastText(G1)) && lastText(G1).includes('כהן: אברהם כהן\nלוי: יצחק לוי\nשלישי: יעקב ישראלי') && lastText(G1).includes('מפטיר: יששכר ה')
    && lastText(G1).includes('הערות: אין') && lastText(G1).includes('פרשת ויגש (19.12)'), lastText(G1));
  check('three buttons: save, fix, cancel', btnIds(G1).join() === 'g:save,g:redo,g:abort' && btnTitles(G1).every(t => t.length <= 20), last(G1));
  check('nothing is stored before "save"', tab('עליות').length === 1 && ses(1)[4] === 'בתהליך', tab('עליות'));
  reset(); text(G1, 'אוקיי');
  check('text at the confirm step shows the summary again', /כדי לסיים בחרו באחד הכפתורים/.test(lastText(G1)) && btnIds(G1).length === 3 && tab('עליות').length === 1, lastText(G1));
  reset();
  check('save is handled', itap(G1, 'g:save') === 'handled');
  check('a row per aliyah', tab('עליות').length === 9 && JSON.stringify(tab('עליות')[1].slice(0, 7)) === JSON.stringify([1, '2026-12-19', 'פרשת ויגש', A, 'כהן', 'אברהם כהן', 'דוד כהן'])
    && tab('עליות')[8][4] === 'מפטיר' && tab('עליות')[8][5] === 'יששכר ה' && tab('עליות')[1][7] instanceof Date, tab('עליות'));
  check('the session is saved', ses(1)[4] === 'נרשם' && ses(1)[6] === 'דוד כהן' && ses(1)[8] === '', ses(1));
  check('the gabbai is thanked', /נשמר ✅ 8 עולים/.test(lastText(G1)) && /תודה דוד/.test(lastText(G1)), lastText(G1));
  reset(); itap(G1, 'g:save');
  check('a second "save" stores nothing', /אין רישום שמחכה לשמירה/.test(lastText(G1)) && tab('עליות').length === 9, lastText(G1));
  reset();
  check('after saving, a normal message is not taken', text(G1, 'תודה') === 'skip' && __sent.length === 0, __sent);

  // 7. The other minyan: one line with commas, a typed note, "fix", "cancel"
  reset(); tap(G3, 'g:yes:2');
  text(G3, 'א א, ב ב, ג ג, ד ד, ה ה, ו ו, ז ז, ח ח');
  check('one line with commas is eight names', /קיבלתי 8 עולים/.test(lastText(G3)), lastText(G3));
  text(G3, 'בר מצווה של\nנחום. הגביה: פלוני');
  check('a typed note appears in the summary, on one line', lastText(G3).includes('הערות: בר מצווה של נחום. הגביה: פלוני') && lastText(G3).includes('מפטיר: ח ח'), lastText(G3));
  reset(); itap(G3, 'g:redo');
  check('"fix" asks for the names again', /מי עלה לתורה/.test(lastText(G3)) && tab('עליות').length === 9, lastText(G3));
  reset(); text(G3, 'ביטול');
  check('"cancel" frees the session for another gabbai', /לא שמרתי כלום/.test(lastText(G3)) && ses(2)[4] === 'ממתין' && ses(2)[6] === '' && ses(2)[7] === '' && tab('עליות').length === 9, [lastText(G3), ses(2)]);
  reset();
  check('after cancelling, text is not taken', text(G3, 'א\nב') === 'skip' && __sent.length === 0, __sent);

  // 8. Status, and a gabbai who walked away
  reset(); text(G3, 'גבאי');
  check('"גבאי" shows both minyanim', /רישום העליות/.test(lastText(G3)) && lastText(G3).includes(`• ${A}: נרשם (דוד כהן)`) && lastText(G3).includes(`• ${B}: ממתין`), lastText(G3));
  check('with a button for the gabbai\'s own open minyan', btnIds(G3).join() === 'g:yes:2' && btnTitles(G3)[0] === 'לרשום עכשיו', last(G3));
  reset(); text(G1, 'עליות');
  check('nothing open for a gabbai whose minyan is saved: no button', last(G1).type === 'text' && /נרשם/.test(lastText(G1)), last(G1));
  itap(G3, 'g:yes:2');
  at('2026-12-19T23:00:00+02:00'); reset(); tap(G1, 'g:yes:2');
  check('five hours later the session is still held', /יוסי ישראלי כבר רושם/.test(lastText(G1)) && ses(2)[7] === G3, lastText(G1));
  at('2026-12-20T00:30:00+02:00'); reset(); tap(G1, 'g:yes:2');
  check('after six hours another gabbai can take it', /מי עלה לתורה/.test(lastText(G1)) && ses(2)[6] === 'דוד כהן' && ses(2)[7] === G1, [lastText(G1), ses(2)]);
  text(G1, 'כהן א\nלוי ב\nשלישי ג');
  itap(G1, 'g:nonotes');
  check('fewer names: the first aliyot, in order', lastText(G1).includes('כהן: כהן א\nלוי: לוי ב\nשלישי: שלישי ג\n\nהערות'), lastText(G1));
  Object.keys(__cache).filter(k => k === 'aly:st:' + G3).forEach(k => { __cache[k] = JSON.stringify({ id: '2', step: 'confirm', aliyot: [['כהן', 'ישן']], notes: '' }); });
  reset(); itap(G3, 'g:save');
  check('the gabbai who lost the session cannot save over it', /כבר לא פתוח על שמך/.test(lastText(G3)) && tab('עליות').length === 9 && ses(2)[4] === 'בתהליך', lastText(G3));
  itap(G1, 'g:save');
  check('the new holder saves', tab('עליות').length === 12 && ses(2)[4] === 'נרשם' && tab('עליות').filter(r => r[0] === 2).length === 3, tab('עליות'));

  // 9. Fixing a saved record
  at('2026-12-20T10:00:00+02:00'); reset(); tap(G2, 'g:yes:1');
  check('"yes" on a saved session offers a fix', /כבר נשמר \(דוד כהן\)/.test(lastText(G2)) && btnIds(G2).join() === 'g:fix:1', last(G2));
  reset(); itap(G2, 'g:fix:1');
  check('the fix reopens the session', /מי עלה לתורה/.test(lastText(G2)) && ses(1)[4] === 'בתהליך' && ses(1)[6] === 'משה לוי' && tab('עליות').filter(r => r[0] === 1).length === 8, ses(1));
  reset(); text(G2, 'בטל');
  check('cancelling a fix keeps the saved record and its gabbai', /הרישום הקודם נשאר/.test(lastText(G2)) && ses(1)[4] === 'נרשם' && ses(1)[6] === 'דוד כהן' && ses(1)[7] === G1
    && tab('עליות').filter(r => r[0] === 1).length === 8, [lastText(G2), ses(1)]);
  reset(); text(G1, 'גבאי תיקון');
  check('"גבאי תיקון" reopens the gabbai\'s saved minyan', /מי עלה לתורה/.test(lastText(G1)) && lastText(G1).includes(A) && ses(1)[4] === 'בתהליך', lastText(G1));
  text(G1, EIGHT.slice(0, 7).concat(['אורח אחד', 'יששכר ה']).join('\n'));
  text(G1, 'תוקן');
  check('nine names: the extra one sits between the seventh and the maftir', lastText(G1).includes('שביעי: יהודה ד\nהוספה: אורח אחד\nמפטיר: יששכר ה'), lastText(G1));
  itap(G1, 'g:save');
  check('the fix replaces the old rows and leaves the other minyan alone', tab('עליות').filter(r => r[0] === 1).length === 9 && tab('עליות').filter(r => r[0] === 2).length === 3 && tab('עליות').length === 13
    && tab('עליות').some(r => r[0] === 1 && r[4] === 'הוספה' && r[5] === 'אורח אחד') && ses(1)[8] === 'תוקן' && ses(1)[4] === 'נרשם', tab('עליות'));
  reset(); text(G3, 'גבאי תיקון');
  check('"גבאי תיקון" works on the minyan of whoever asks', /מי עלה לתורה/.test(lastText(G3)) && lastText(G3).includes(B), lastText(G3));
  text(G3, 'ביטול');

  // 10. Reading a list of names
  const parse = t => (alyParse_(t).list || []).map(a => a.join('=')).join('|');
  check('parse: named aliyot keep their name, the rest fill the order', parse('הגבהה: דן\nא\nמפטיר - ח\nב') === 'הגבהה=דן|כהן=א|מפטיר=ח|לוי=ב', parse('הגבהה: דן\nא\nמפטיר - ח\nב'));
  check('parse: a dash inside a name is not an aliyah', parse('דוד בן-חיים\nמשה - אורח') === 'כהן=דוד בן-חיים|לוי=משה - אורח', parse('דוד בן-חיים\nמשה - אורח'));
  check('parse: numbering is dropped, "-" skips an aliyah', parse('1. א\n2) -\n3. ג') === 'כהן=א|שלישי=ג', parse('1. א\n2) -\n3. ג'));
  check('parse: ten names give two numbered extras', parse(Array.from({ length: 10 }, (_, i) => 'נ' + i).join('\n')).includes('שביעי=נ6|הוספה 1=נ7|הוספה 2=נ8|מפטיר=נ9'), parse(Array.from({ length: 10 }, (_, i) => 'נ' + i).join('\n')));
  check('parse: a named maftir and nine more: the rest are extras', parse('מפטיר: מ\n' + Array.from({ length: 9 }, (_, i) => 'נ' + i).join('\n')).endsWith('שביעי=נ6|הוספה 1=נ7|הוספה 2=נ8'), parse('מפטיר: מ\n' + Array.from({ length: 9 }, (_, i) => 'נ' + i).join('\n')));
  check('parse: a very long name is cut', alyParse_('א'.repeat(200)).list[0][1].length === 60);

  // 11. The next week: a gabbai writes before the bot does, and a date cell that came back as a Date
  __hebcalItems = [{ title: 'Parashat Vayechi', date: '2026-12-26', category: 'parashat', hebrew: 'פרשת ויחי' }];
  __shabbatJson = null;
  at('2026-12-26T10:00:00+02:00'); reset(); text(G1, 'גבאי');
  check('on Shabbat itself nothing is opened', /עוד אין שבת פתוחה/.test(lastText(G1)) && tab('שבתות').length === 3, lastText(G1));
  check('no weekly sheet: quiet until 21:30', alyTick_(at('2026-12-26T20:00:00+02:00')) === 'quiet' && tab('שבתות').length === 3);
  at('2026-12-27T08:00:00+02:00'); reset(); text(G3, 'גבאי');
  check('"גבאי" on Sunday opens last Shabbat', tab('שבתות').length === 5 && ses(3)[1] === '2026-12-26' && ses(3)[2] === 'פרשת ויחי' && ses(3)[5] === '' && btnIds(G3).join() === 'g:yes:4', [tab('שבתות'), last(G3)]);
  itap(G3, 'g:yes:4'); text(G3, 'א\nב'); itap(G3, 'g:nonotes'); itap(G3, 'g:save');
  ses(3)[1] = new Date('2026-12-26T00:00:00+02:00');   // Sheets turns a date-like cell into a Date
  reset();
  check('the tick then writes only to the minyan that is still waiting', alyTick_(at('2026-12-27T09:00:00+02:00')) === 'done' && sentTo(G1).length === 1 && sentTo(G2).length === 1 && sentTo(G3).length === 0
    && last(G1).template.components[1].parameters[0].payload === 'g:yes:3' && ses(3)[5] === 2 && ses(4)[5] === 0 && tab('שבתות').length === 5, [__sent.map(s => s.to), tab('שבתות')]);
  __hebcalDown = true; at('2027-01-03T08:00:00+02:00'); reset(); text(G1, 'גבאי');
  check('Hebcal down when a gabbai asks: the Shabbat is named by its date', ses(5)[1] === '2027-01-02' && ses(5)[2] === '2.1' && /שבת 2\.1/.test(lastText(G1)), [ses(5), lastText(G1)]);
  __hebcalDown = false;

  // 12. The list for the Worker: signatures only
  const roles = JSON.parse(doPost({ postData: { contents: JSON.stringify({ k: 'k123', op: 'roles' }) } }).text);
  check('roles: one 64-hex signature per gabbai phone, no phone numbers', roles.gabbaim.length === 3 && roles.gabbaim.every(s => /^[0-9a-f]{64}$/.test(s)) && !JSON.stringify(roles).includes('2220001'), roles);
  check('roles: coordinators are still there', Array.isArray(roles.coordinators), roles);

  // 13. A fault in this file must not take hesed down with it
  const realMsg = window.alyMessage_;
  window.alyMessage_ = () => { throw new Error('boom'); };
  __resetSheets(TABS_); reset();
  const r1 = text(STRANGER, 'חסד');
  check('module throws: a hesed message is still answered by hesed', r1 === 'handled' && sentTo(STRANGER).length === 1, [r1, __sent]);
  const r2 = itap(STRANGER, 'h:join');
  check('module throws: a hesed button still works', r2 !== 'error', r2);
  reset();
  const r3 = itap(G1, 'g:save');
  check('module throws: a "g:" button returns an error, so the Worker tells the gabbai', r3 === 'error' && __sent.length === 0, [r3, __sent]);
  check('module throws: the fault is written to the hesed log', __sheets['יומן']._data.some(r => /שגיאה ברישום העליות/.test(r[2])), __sheets['יומן']._data);
  window.alyMessage_ = realMsg;

  // 14. Spelling: names are compared with known names, and nothing is changed without the gabbai
  check('key: niqqud, quotes, hyphens and final letters do not matter', alyKey_('דָּוִד  בן-חיים') === alyKey_('דוד בן חיימ') && alyKey_("ז'אן") === alyKey_('זאן'), alyKey_('דָּוִד  בן-חיים'));
  check('key: a title stays part of the name', alyKey_('הרב דוד לוי') !== alyKey_('דוד לוי'));
  check('distance: one letter, two letters, and the early stop', alyDist_('דוד לוי', 'דוד לוו', 2) === 1 && alyDist_('אברהמ כהנ', 'אברמ כהנא', 2) === 2 && alyDist_('אבג', 'תשרקצ', 1) === 2, [alyDist_('דוד לוי', 'דוד לוו', 2), alyDist_('אברהמ כהנ', 'אברמ כהנא', 2)]);
  __resetSheets(ALY_TABS_, 'aly1');
  Object.keys(__cache).forEach(k => delete __cache[k]);
  tab('גבאים').push(['דוד כהן', G1, A]);
  __hebcalItems = [];
  let week = 0, day = new Date('2027-02-07T09:00:00+02:00');
  const record = (names, button) => {          // one full record of the next Shabbat; returns the summary and its buttons
    at(day.toISOString()); day = new Date(day.getTime() + 7 * 86400000); week++;
    text(G1, 'גבאי'); itap(G1, 'g:yes:' + week); text(G1, names.join('\n')); reset(); itap(G1, 'g:nonotes');
    const shown = { text: lastText(G1), ids: btnIds(G1), titles: btnTitles(G1) };
    itap(G1, button || 'g:save');
    return shown;
  };
  const saved = n => tab('עליות').filter(r => r[0] === n).map(r => r[5]);
  let s = record(['אברהם כהן', 'דוד לוו', 'משה ישראלי']);
  check('week 1: nothing is known, the summary is plain', !/✓|←/.test(s.text) && s.ids.join() === 'g:save,g:redo,g:abort', s);
  s = record(['אברהם כהן', 'דוד לוי', 'משה ישראלי']);
  check('week 2: a name written on one Shabbat only is not "known" yet', !/✓|←/.test(s.text), s.text);
  s = record(['אברהם כהן', 'דוד לוי', 'משה ישראלי']);
  check('week 3: a name from two Shabbatot is marked, with a legend', /כהן: אברהם כהן ✓/.test(s.text) && /✓ שם מוכר/.test(s.text) && !/דוד לוי ✓/.test(s.text), s.text);
  s = record(['אברהם כהן', 'דוד לוו', 'משה ישראלי'], 'g:savefix');
  check('a near name: the summary offers the known spelling', /לוי: דוד לוו ← דוד לוי\?/.test(s.text) && /שם אחד דומה לשם מוכר/.test(s.text), s.text);
  check('a near name: fix and save, save as written, write again', s.ids.join() === 'g:savefix,g:save,g:redo' && s.titles.every(t => t.length <= 20), s);
  check('"fix and save" writes the known spelling, and only there', saved(4).join() === 'אברהם כהן,דוד לוי,משה ישראלי', saved(4));
  s = record(['אברהם  כהן.', 'דוד לוו', 'משה ישראלי'], 'g:save');
  check('an old slip written once is offered a fix again', /דוד לוו ← דוד לוי\?/.test(s.text), s.text);
  check('"save as written" keeps what the gabbai wrote', saved(5)[1] === 'דוד לוו', saved(5));
  check('the same name with other spacing is written like the known one', saved(5)[0] === 'אברהם כהן', saved(5));
  record(['דן לוי', 'דן לוי', 'פלוני אלמוני']);
  s = record(['דן לוי', 'דוד לוי', 'משה ישראלי']);
  check('a name twice on one Shabbat is still one Shabbat', !/דן לוי ✓/.test(s.text), s.text);
  s = record(['דן לוי', 'דב לוי', 'דני לוז', 'דו לוי', 'אברהם כהנא', 'פלוני אלמוני'], 'g:save');
  check('known names one letter apart stay as they are', /כהן: דן לוי ✓/.test(s.text), s.text);
  check('a new person one letter from a known one: offered, never forced', /דב לוי ← דן לוי\?/.test(s.text) && saved(8)[1] === 'דב לוי', [s.text, saved(8)]);
  check('a short name two letters away is not offered', /שלישי: דני לוז\n/.test(s.text), s.text);
  check('two known names equally near: no guess', /רביעי: דו לוי\n/.test(s.text), s.text);
  check('one letter in a long name is offered', /אברהם כהנא ← אברהם כהן\?/.test(s.text) && /2 שמות דומים לשמות מוכרים/.test(s.text), s.text);
  // a fix of a saved record is not compared with itself: "פלוני אלמוני" is in week 6 and in this record only
  itap(G1, 'g:fix:8'); text(G1, 'פלוני אלמוני\nדן לוי'); reset(); itap(G1, 'g:nonotes');
  check('fixing a record: its own old rows do not make a name known', /כהן: פלוני אלמוני\nלוי: דן לוי ✓/.test(lastText(G1)), lastText(G1));
  itap(G1, 'g:save');
  check('fixing a record: the new rows replace the old', saved(8).join() === 'פלוני אלמוני,דן לוי', saved(8));
  // the members list, when it is connected
  __resetSheets({ a: ['תשובות', ['חותמת זמן', 'שם מלא', 'שם לעלייה לתורה (שם עברי ושם האב, למשל: יעקב בן אברהם)', 'טלפון נייד', 'בן 1: שם לעלייה (למשל: משה בן יעקב)']], b: ['בקשות', ['תאריך', 'מאת']] }, 'mem1');
  __books.mem1['תשובות']._data.push(['x', 'יהונתן רוזנברג', 'יהונתן בן שלמה', '050-0000000', 'נועם בן יהונתן']);
  __books.mem1['בקשות']._data.push(['x', 'לא שם של מתפלל']);
  props.setProperty('MEMBERS_SHEET_ID', 'mem1');
  s = record(['יהונתן רוזנברג', 'יהונתן בן שלמא', 'נועם בן יהונתן', '050-0000000', 'לא שם של מתפלל'], 'g:save');
  check('members list: a full name is known from the first time', /כהן: יהונתן רוזנברג ✓/.test(s.text), s.text);
  check('members list: a near aliyah name is offered', /יהונתן בן שלמא ← יהונתן בן שלמה\?/.test(s.text), s.text);
  check('members list: a son is known too', /שלישי: נועם בן יהונתן ✓/.test(s.text), s.text);
  check('members list: other columns and other tabs are not names', !/050-0000000 ✓/.test(s.text) && !/לא שם של מתפלל ✓/.test(s.text), s.text);
  window.__denyBook = 'mem1';
  s = record(['אברהם כהן', 'יהונתן רוזנברג']);
  check('members list cannot be read: the record goes on, and it is logged', /אברהם כהן ✓/.test(s.text) && !/יהונתן רוזנברג ✓/.test(s.text) && saved(week).length === 2 && tab('יומן').some(r => r[2] === 'רשימת המתפללים לא נקראה'), [s.text, saved(week)]);
  window.__denyBook = '';
  props.setProperty('MEMBERS_SHEET_ID', '');

  props.setProperty('ALIYOT_SHEET_ID', '');
  window.alyNow_ = () => new Date();
  return results;
};
