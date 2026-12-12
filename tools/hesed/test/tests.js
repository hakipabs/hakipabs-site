// Scenario tests for hesed.gs. All names and numbers are fictional.
// doPost answers "handled" (hesed took the message) or "skip" (not hesed's; the info bot answers).
window.runTests = function () {
  const results = [];
  const check = (name, cond, info) => results.push({ name, ok: !!cond, info: cond ? '' : JSON.stringify(info).slice(0, 600) });

  const COORD = '972501110001', A = '972501110002', B = '972501110003', C = '972501110004', STRANGER = '972501110009';
  let mid = 0;
  const post = (from, msg, profile, key) => doPost({ postData: { contents: JSON.stringify({ k: key || 'k123', payload: {
    entry: [{ changes: [{ value: { contacts: [{ wa_id: from, profile: { name: profile || '' } }], messages: [Object.assign({ id: 'm' + (++mid), from }, msg)] } }] }] } }) } }).text;
  const text = (from, body, profile) => post(from, { type: 'text', text: { body } }, profile);
  const tap = (from, payload) => post(from, { type: 'button', button: { payload, text: 'x' } });
  const itap = (from, id, profile) => post(from, { type: 'interactive', interactive: { type: 'button_reply', button_reply: { id, title: 'x' } } }, profile);
  const sentTo = to => __sent.filter(s => s.to === to);
  const last = to => { const s = sentTo(to); return s[s.length - 1] || {}; };
  const lastText = to => { const m = last(to); return m.type === 'text' ? m.text.body : m.type === 'interactive' ? m.interactive.body.text : JSON.stringify(m); };
  const btnIds = to => { const m = last(to); return m.type === 'interactive' ? m.interactive.action.buttons.map(b => b.reply.id) : []; };
  const reset = () => { __sent.length = 0; };
  const tab = n => __sheets[n]._data;

  __resetSheets(TABS_);
  tab('רכזים').push(['שרה הרכזת', '050-1110001']);   // typed with a dash, the way a person would

  // 1. Anything that is not hesed's is skipped silently: the info bot answers it
  reset();
  check('stranger hello is skipped', text(STRANGER, 'שלום') === 'skip' && __sent.length === 0, __sent);
  check('plain "הצטרפות" is skipped (it belongs to the groups answer)', text(STRANGER, 'הצטרפות') === 'skip' && __sent.length === 0 && tab('מתנדבים').length === 1, tab('מתנדבים'));
  check('info bot button is skipped', itap(STRANGER, 'menu') === 'skip' && __sent.length === 0, __sent);
  check('image from a member is skipped', post(STRANGER, { type: 'image', image: { id: 'x' } }) === 'skip' && __sent.length === 0, __sent);

  // 2. Joining: the keyword shows a button, the button registers; a typed name; leaving
  reset();
  check('"חסד" is handled', text(A, 'חסד', 'Yossi') === 'handled', last(A));
  check('"חסד" offers the join button', /מערך החסד/.test(lastText(A)) && btnIds(A).join() === 'h:join', last(A));
  check('nothing stored before the tap', tab('מתנדבים').length === 1, tab('מתנדבים'));
  check('join tap is handled', itap(A, 'h:join', 'Yossi') === 'handled');
  check('A joins with profile name', tab('מתנדבים')[1][0] === 'Yossi' && tab('מתנדבים')[1][2] === 'כן', tab('מתנדבים'));
  check('A gets welcome', /נרשמת/.test(lastText(A)), lastText(A));
  text(B, 'חסד הצטרפות דוד לוי', 'D');
  check('B joins with the name he typed', tab('מתנדבים')[2][0] === 'דוד לוי', tab('מתנדבים'));
  itap(C, 'h:join'); check('"הסר" is handled', text(C, 'הסר') === 'handled');
  check('C leaves', tab('מתנדבים')[3][2] === 'לא' && /חסד/.test(lastText(C)), tab('מתנדבים'));
  itap(C, 'h:join'); text(C, 'הסר.');
  check('C rejoin then leave again, still one row', tab('מתנדבים').length === 4 && tab('מתנדבים')[3][2] === 'לא', tab('מתנדבים'));
  reset();
  check('registered volunteer chatting is skipped', text(A, 'מה קורה?') === 'skip' && __sent.length === 0, __sent);
  text(A, 'חסד');
  check('registered volunteer sees status and a leave button', /רשום/.test(lastText(A)) && btnIds(A).join() === 'h:leave', last(A));
  itap(C, 'h:join'); itap(C, 'h:leave');
  check('leave button works', tab('מתנדבים')[3][2] === 'לא', tab('מתנדבים'));

  // 3. Wrong forward key: nothing happens
  reset(); const r = post(A, { type: 'text', text: { body: 'הסר' } }, '', 'wrong');
  check('wrong key rejected', r === 'forbidden' && __sent.length === 0 && tab('מתנדבים')[1][2] === 'כן', r);

  // 4. Coordinator wizard
  reset();
  check('"קריאה" is handled', text(COORD, 'קריאה') === 'handled');
  check('wizard asks what', /מה צריך/.test(lastText(COORD)), lastText(COORD));
  check('wizard answers are handled', text(COORD, 'ארוחה ליולדת') === 'handled');
  text(COORD, "יום ג' 15.12 בשעה 18:00");
  text(COORD, 'צפון השכונה');
  check('image in the middle of the wizard gets a hint', post(COORD, { type: 'image', image: { id: 'x' } }) === 'handled' && /רק הודעות טקסט/.test(lastText(COORD)), lastText(COORD));
  text(COORD, 'משפחת לוי, רח\' הדקל 5, 050-1234567');
  const conf = last(COORD);
  check('confirm has two prefixed buttons', conf.type === 'interactive' && btnIds(COORD).join() === 'h:send,h:abort', conf);
  check('confirm counts 2 volunteers (A, B)', /ל-2 מתנדבים/.test(lastText(COORD)), lastText(COORD));
  check('nothing sent to volunteers yet', sentTo(A).length === 0 && sentTo(B).length === 0, __sent);

  check('send tap is handled', itap(COORD, 'h:send') === 'handled');
  const tA = last(A), tB = last(B);
  check('A got the template', tA.type === 'template' && tA.template.name === 'hesed_call', tA);
  check('template params', tA.template && JSON.stringify(tA.template.components[0].parameters.map(p => p.text)) ===
    JSON.stringify(['Yossi', 'ארוחה ליולדת', "יום ג' 15.12 בשעה 18:00", 'צפון השכונה']), tA.template);
  check('template has no family details', !JSON.stringify(tA).includes('הדקל'), tA);
  check('button payloads carry the prefix and the call id', tA.template && tA.template.components[1].parameters[0].payload === 'h:take:1' &&
    tA.template.components[2].parameters[0].payload === 'h:pass:1', tA.template);
  check('B got it with first name', tB.template && tB.template.components[0].parameters[0].text === 'דוד', tB);
  check('C (left) got nothing', sentTo(C).length === 0, sentTo(C));
  check('coordinator did not get the call', !sentTo(COORD).some(s => s.type === 'template'), sentTo(COORD));
  check('coordinator told 2 sent', /קריאה 1 נשלחה ל-2/.test(lastText(COORD)), lastText(COORD));
  check('call row stored', tab('קריאות')[1][0] === 1 && tab('קריאות')[1][7] === 'פתוחה' && tab('קריאות')[1][8] === 2, tab('קריאות'));

  // double tap on "send" does not send twice
  reset(); itap(COORD, 'h:send');
  check('second send does nothing', sentTo(A).length === 0 && /אין קריאה/.test(lastText(COORD)), __sent);

  // 5. First wins
  reset();
  check('take tap is handled', tap(A, 'h:take:1') === 'handled');
  check('A gets the details', /הדקל 5/.test(lastText(A)) && /הקריאה שלך/.test(lastText(A)), lastText(A));
  check('A sees coordinator phone, isolated', lastText(A).includes('⁦050-1110001⁩'), lastText(A));
  check('coordinator notified with prefixed buttons', btnIds(COORD).join() === 'h:ack:1,h:cancel:1' && /נלקחה/.test(lastText(COORD)) && /Yossi/.test(lastText(COORD)), last(COORD));
  check('call marked taken', tab('קריאות')[1][7] === 'נלקחה' && tab('קריאות')[1][9] === 'Yossi', tab('קריאות')[1]);
  reset(); tap(B, 'h:take:1');
  check('B gets already taken', /כבר נלקח/.test(lastText(B)) && !/הדקל/.test(lastText(B)), lastText(B));
  tap(A, 'h:take:1');
  check('A tapping again: already yours', /כבר שלך/.test(lastText(A)), lastText(A));
  tap(B, 'h:pass:1');
  check('pass gets thanks', /תודה/.test(lastText(B)), lastText(B));
  tap(C, 'h:take:1');
  check('non-volunteer cannot take, and is told how to join', /רק מתנדבים רשומים/.test(lastText(C)) && /כתבו: חסד/.test(lastText(C)), lastText(C));
  check('ack is handled', itap(COORD, 'h:ack:1') === 'handled');

  // 6. Duplicate delivery of the same message id is ignored, and still counts as handled
  reset();
  const dup = { postData: { contents: JSON.stringify({ k: 'k123', payload: { entry: [{ changes: [{ value: { messages: [{ id: 'dup1', from: STRANGER, type: 'text', text: { body: 'חסד' } }] } }] }] } }) } };
  const d1 = doPost(dup).text, d2 = doPost(dup).text;
  check('duplicate ignored', sentTo(STRANGER).length === 1 && d1 === 'handled' && d2 === 'handled', [d1, d2, sentTo(STRANGER)]);

  // 7. One-line call; coordinator outside the 24h window -> template fallback
  reset();
  check('one-liner is handled', text(COORD, "קניות לקשישה, יום ה' 10:00, דרום, משפחת כהן, רח' הזית 3, 050-0000000") === 'handled');
  check('one-liner goes to confirm', last(COORD).type === 'interactive' && /הזית 3/.test(lastText(COORD)), last(COORD));
  itap(COORD, 'h:send');
  __failFor[COORD + ':interactive'] = 131047;
  tap(B, 'h:take:2');
  const fb = last(COORD);
  check('claimed falls back to template', fb.type === 'template' && fb.template.name === 'hesed_claimed', fb);
  check('claimed params', fb.template && JSON.stringify(fb.template.components[0].parameters.map(p => p.text)) ===
    JSON.stringify(['קניות לקשישה', 'דוד לוי', '⁦050-1110003⁩']), fb.template);
  check('claimed template payloads are prefixed', fb.template && fb.template.components[1].parameters[0].payload === 'h:ack:2' &&
    fb.template.components[2].parameters[0].payload === 'h:cancel:2', fb.template);
  delete __failFor[COORD + ':interactive'];

  // 8. Cancel a taken call: taker is told
  reset();
  check('"ביטול 2" is handled', text(COORD, 'ביטול 2') === 'handled');
  check('taker told of cancel', /בוטלה/.test(lastText(B)), lastText(B));
  check('coordinator confirms', /בוטלה, ועדכנתי את דוד לוי/.test(lastText(COORD)), lastText(COORD));
  check('status cancelled', tab('קריאות')[2][7] === 'בוטלה', tab('קריאות')[2]);
  reset(); tap(A, 'h:take:2');
  check('cancelled call cannot be taken', /בוטלה/.test(lastText(A)), lastText(A));
  text(COORD, 'ביטול 2');
  check('cancel twice', /כבר בוטלה/.test(lastText(COORD)), lastText(COORD));
  reset(); tap(A, 'h:cancel:1');
  check('a volunteer cannot cancel a call', tab('קריאות')[1][7] === 'נלקחה' && __sent.length === 0, [tab('קריאות')[1], __sent]);

  // 9. Cancel when the taker cannot be reached
  reset(); text(COORD, 'א, ב, ג, ד'); itap(COORD, 'h:send'); tap(A, 'h:take:3');
  __failFor[A] = 131047; text(COORD, 'ביטול 3'); delete __failFor[A];
  check('unreachable taker -> call them', /כדאי להתקשר/.test(lastText(COORD)) && lastText(COORD).includes('050-1110002'), lastText(COORD));

  // 10. Wizard abort; list; a normal question from a coordinator; the keyword; newline in a template param
  reset(); text(COORD, 'קריאה'); text(COORD, 'ביטול');
  check('wizard abort', /לא נשלח כלום/.test(lastText(COORD)), lastText(COORD));
  check('"קריאות" is handled', text(COORD, 'קריאות') === 'handled');
  check('list shows calls', /• 1 · ארוחה ליולדת/.test(lastText(COORD)) && /בוטלה/.test(lastText(COORD)), lastText(COORD));
  reset();
  check('a normal question from a coordinator is skipped', text(COORD, 'מתי מנחה היום') === 'skip' && __sent.length === 0, __sent);
  check('"תפריט" from a coordinator is skipped', text(COORD, 'תפריט') === 'skip' && __sent.length === 0, __sent);
  check('"חסד" from a coordinator is handled', text(COORD, 'חסד') === 'handled');
  check('coordinator sees the commands and a join button', /פקודות לרכזים/.test(lastText(COORD)) && btnIds(COORD).join() === 'h:join', last(COORD));
  reset(); text(COORD, 'קריאה'); text(COORD, 'שורה\nשנייה     רווחים'); text(COORD, 'מחר'); text(COORD, 'מרכז'); text(COORD, 'פרטים');
  itap(COORD, 'h:send');
  const p2 = last(A).template.components[0].parameters[1].text;
  check('template param has no newline or long spaces', p2 === 'שורה שנייה רווחים', p2);

  // 11. One volunteer's send fails: logged, coordinator told
  reset(); __failFor[B + ':template'] = 131026;
  text(COORD, 'א, ב, ג, ד'); itap(COORD, 'h:send');
  delete __failFor[B + ':template'];
  check('partial failure reported', /נשלחה ל-1 מתנדבים \(1 לא נשלחו/.test(lastText(COORD)), lastText(COORD));
  check('failure logged', tab('יומן').some(r => /לא נשלחה/.test(r[2]) && r[1] === B), tab('יומן'));

  // 12. Phone normalisation
  check('phoneKey 050-', phoneKey_('050-1234567') === '972501234567');
  check('phoneKey sheet number', phoneKey_(501234567) === '972501234567');
  check('phoneKey +972', phoneKey_('+972 50-123-4567') === '972501234567');
  check('phoneKey wa', phoneKey_('972501234567') === '972501234567');

  // 13. The coordinator list for the Worker: signatures only, never a phone number
  const roles = doPost({ postData: { contents: JSON.stringify({ k: 'k123', op: 'roles' }) } }).text;
  const list = (JSON.parse(roles).coordinators || []);
  check('roles: one 64-hex signature per coordinator', list.length === 1 && /^[0-9a-f]{64}$/.test(list[0]), roles);
  check('roles: no phone number in the answer', !roles.includes('1110001'), roles);
  // the test stand-in for Utilities must be real HMAC-SHA256 (RFC 4231 style known answer), or the Worker comparison proves nothing
  const hex = Utilities.computeHmacSha256Signature('The quick brown fox jumps over the lazy dog', 'key').map(x => ((x + 256) % 256).toString(16).padStart(2, '0')).join('');
  check('test HMAC matches the known answer', hex === 'f7bc83f430538424b13298e6aa6fb143ef4d59a14946175997479dbc2d1a3cd8', hex);
  check('roles need the key', doPost({ postData: { contents: JSON.stringify({ k: 'nope', op: 'roles' }) } }).text === 'forbidden');

  // 14. A delivery failure reported by Meta is logged and is nobody's message
  const st = doPost({ postData: { contents: JSON.stringify({ k: 'k123', payload: { entry: [{ changes: [{ value: {
    statuses: [{ status: 'failed', recipient_id: B, errors: [{ code: 131026 }] }] } }] }] } }) } }).text;
  check('failed status logged', st === 'skip' && tab('יומן').some(r => r[1] === B && /131026/.test(r[3])), [st, tab('יומן').slice(-1)]);

  // 15. A crash answers "error" (the Worker then tells the sender to try again)
  const saved = __sheets['מתנדבים']; delete __sheets['מתנדבים'];
  const crashed = text(STRANGER, 'חסד');
  __sheets['מתנדבים'] = saved;
  check('crash answers error and is logged', crashed === 'error' && tab('יומן').some(r => r[2] === 'שגיאה'), crashed);

  // 16. Nobody to send to: the reason is said. Fresh sheet, so the rows above are not disturbed.
  __resetSheets(TABS_); Object.keys(__cache).forEach(k => delete __cache[k]);
  tab('רכזים').push(['שרה הרכזת', '050-1110001']);
  reset(); text(COORD, 'א, ב, ג, ד');
  check('no volunteers at all', /אין עדיין מתנדבים רשומים/.test(lastText(COORD)) && /כתבו לבוט: חסד|כותבים לבוט: חסד/.test(lastText(COORD)), lastText(COORD));
  text(COORD, 'חסד הצטרפות שרה');
  reset(); text(COORD, 'א, ב, ג, ד');
  check('the coordinator is the only volunteer', /חוץ ממך/.test(lastText(COORD)) && last(COORD).type === 'text', lastText(COORD));
  check('nothing was opened', tab('קריאות').length === 1 && text(COORD, 'מתי מנחה') === 'skip', tab('קריאות'));

  return results;
};
