// Integration tests: the real info bot Worker (site/tools/whatsapp-bot/worker.js) in front of the real hesed.gs.
// The Worker's outgoing fetch is stubbed: the hesed address runs doPost, Meta and the site are recorded or faked.
window.runWorkerTests = async function (workerSource) {
  const results = [];
  const check = (name, cond, info) => results.push({ name, ok: !!cond, info: cond ? '' : JSON.stringify(info).slice(0, 600) });
  const load = async () => (await import(URL.createObjectURL(new Blob([workerSource], { type: 'text/javascript' })))).default;

  const COORD = '972501110001', A = '972501110002', STRANGER = '972501110009';
  const HESED_URL = 'https://script.example/hesed/exec';
  const base = { VERIFY_TOKEN: 'vt', APP_SECRET: 'secret', WA_TOKEN: 'tok', PHONE_NUMBER_ID: 'pid' };
  const withHesed = Object.assign({ HESED_URL, HESED_KEY: 'k123' }, base);

  const tab = n => __sheets[n]._data;
  __resetSheets(TABS_);
  Object.keys(__cache).forEach(k => delete __cache[k]);
  tab('רכזים').push(['שרה הרכזת', '050-1110001']);
  tab('מתנדבים').push(['Yossi', A, 'כן', new Date(), new Date()]);

  let hesedCalls = [], workerSent = [], hesedDown = false, rolesDown = false;
  window.fetch = async (url, init) => {
    url = String(url);
    if (url === HESED_URL) {
      if (hesedDown) throw new Error('hesed is down');
      const body = JSON.parse(init.body);
      if (rolesDown && body.op === 'roles') throw new Error('roles are down');
      hesedCalls.push(body);
      return new Response(doPost({ postData: { contents: init.body } }).text);
    }
    if (url.startsWith('https://graph.facebook.com/')) { workerSent.push(JSON.parse(init.body)); return new Response('{}'); }
    if (url.includes('/data/board.json')) return new Response(JSON.stringify({ whatsapp_group: 'https://chat.example/g', email: 'vaad@example.org' }));
    return new Response('{}', { status: 404 });
  };
  const reset = () => { hesedCalls = []; workerSent = []; __sent.length = 0; };
  const msgCalls = () => hesedCalls.filter(c => !c.op);
  const rolesCalls = () => hesedCalls.filter(c => c.op === 'roles');
  const workerText = m => !m ? '' : m.type === 'text' ? m.text.body : m.type === 'interactive' ? m.interactive.body.text : JSON.stringify(m);
  const hesedText = m => !m ? '' : m.type === 'text' ? m.text.body : m.type === 'interactive' ? m.interactive.body.text : JSON.stringify(m);

  const sign = async (body, secret) => {
    const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(body)));
    return 'sha256=' + [...mac].map(b => b.toString(16).padStart(2, '0')).join('');
  };
  const url = 'https://hakipa-wa.example.workers.dev/';
  const run = async (worker, env, req) => { const waits = []; const res = await worker.fetch(req, env, { waitUntil: p => waits.push(p) }); await Promise.all(waits); return res; };
  let mid = 0;
  const value = (from, msg, name) => ({ contacts: [{ wa_id: from, profile: { name: name || '' } }], messages: [Object.assign({ id: 'w' + (++mid), from }, msg)] });
  const deliver = async (worker, env, values) => {
    const body = JSON.stringify({ entry: [{ changes: values.map(v => ({ value: v })) }] });
    return run(worker, env, new Request(url, { method: 'POST', body, headers: { 'x-hub-signature-256': await sign(body, 'secret') } }));
  };
  const text = (from, body, name) => value(from, { type: 'text', text: { body } }, name);
  const itap = (from, id, name) => value(from, { type: 'interactive', interactive: { type: 'button_reply', button_reply: { id, title: 'x' } } }, name);
  const tplTap = (from, payload) => value(from, { type: 'button', button: { payload, text: 'x' } });
  const ltap = (from, id) => value(from, { type: 'interactive', interactive: { type: 'list_reply', list_reply: { id, title: 'x' } } });

  // 0. The page "card.html": /card -> hesedCall_ -> cardIntake_
  {
    const cw = await load(), SITE_ = 'https://hakipabs.org', saved = [];
    const real = window.cardIntake_;
    window.cardIntake_ = c => { saved.push(c); return c.name === 'bad' ? { ok: false, error: 'bad', field: 'name' } : { ok: true }; };
    const send = async (body, o = {}) => { const r = await run(cw, o.env || withHesed, new Request(url + 'card', { method: o.method || 'POST', body: (o.method || 'POST') === 'POST' ? (typeof body === 'string' ? body : JSON.stringify(body)) : undefined,
      headers: Object.assign({ 'content-type': 'application/json', 'x-origin': o.origin === undefined ? SITE_ : o.origin }, { 'cf-connecting-ip': o.ip || '1.1.1.1' }) })); return { status: r.status, cors: r.headers.get('access-control-allow-origin'), json: r.status === 204 ? null : JSON.parse(await r.text()) }; };
    // a browser does not let a script set Origin, so the test puts it in x-origin and reads it from there
    const get0 = Headers.prototype.get; Headers.prototype.get = function (k) { return get0.call(this, String(k).toLowerCase() === 'origin' ? 'x-origin' : k); };
    let a = await send({ name: 'דן' });
    check('card page: passed on with the key, and answered with the site as the allowed origin', a.status === 200 && a.json.ok && a.cors === SITE_ && saved.length === 1 && hesedCalls.slice(-1)[0].op === 'card' && hesedCalls.slice(-1)[0].k === 'k123', [a, hesedCalls]);
    a = await send('', { method: 'OPTIONS' });
    check('card page: the browser\'s question before sending', a.status === 204 && a.cors === SITE_, a);
    a = await send({ name: 'דן' }, { origin: 'https://evil.example' });
    check('card page: another site is refused', a.status === 403 && !a.cors && saved.length === 1, a);
    a = await send({ name: 'דן', website: 'http://spam' });
    check('card page: the hidden field catches a robot quietly', a.status === 200 && a.json.ok && saved.length === 1, a);
    const junk = [await send('not json'), await send('5'), await send({ name: 'x'.repeat(20001) })];
    check('card page: not a card, or too long', junk.every(x => x.status === 400) && saved.length === 1, junk);
    a = await send({ name: 'bad' });
    check('card page: a refused field comes back', a.status === 400 && a.json.field === 'name', a);
    hesedDown = true; a = await send({ name: 'דן' }); hesedDown = false;
    check('card page: the sheet is not reachable, and the page is told', a.status === 502 && a.json.error === 'down', a);
    a = await send({ name: 'דן' }, { env: base });
    check('card page: not connected yet', a.status === 503, a);
    const many = []; for (let i = 0; i < 21; i++) many.push((await send({ name: 'דן' }, { ip: '2.2.2.2' })).status);
    check('card page: too many from one address', many.slice(0, 20).every(x => x === 200) && many[20] === 429 && (await send({ name: 'דן' }, { ip: '3.3.3.3' })).status === 200, many);
    check('card page: nothing is sent on WhatsApp', !workerSent.length, workerSent);
    Headers.prototype.get = get0; window.cardIntake_ = real; reset();
  }

  // 1. The door itself
  let w = await load();
  let res = await run(w, base, new Request(url + '?hub.mode=subscribe&hub.verify_token=vt&hub.challenge=12345'));
  check('verify ok echoes challenge', res.status === 200 && (await res.text()) === '12345', res.status);
  res = await run(w, base, new Request(url + '?hub.mode=subscribe&hub.verify_token=nope&hub.challenge=1'));
  check('verify wrong token 403', res.status === 403, res.status);
  const b0 = JSON.stringify({ entry: [{ changes: [{ value: text(STRANGER, 'חסד') }] }] });
  reset();
  res = await run(w, withHesed, new Request(url, { method: 'POST', body: b0, headers: { 'x-hub-signature-256': await sign(b0, 'other') } }));
  check('bad signature 401, nothing routed', res.status === 401 && hesedCalls.length === 0 && workerSent.length === 0, res.status);
  res = await run(w, withHesed, new Request(url, { method: 'POST', body: b0 }));
  check('missing signature 401', res.status === 401 && hesedCalls.length === 0, res.status);

  // 2. Without HESED_URL the bot behaves exactly as before
  reset();
  res = await deliver(w, base, [text(STRANGER, 'שלום')]);
  check('no HESED_URL: 200 and the menu', res.status === 200 && workerSent.length === 1 && /הבוט של בית הכנסת/.test(workerText(workerSent[0])), workerSent);
  await deliver(w, base, [text(STRANGER, 'חסד'), tplTap(A, 'h:take:1')]);
  check('no HESED_URL: hesed is never called', hesedCalls.length === 0, hesedCalls);
  reset();
  await deliver(w, base, [text(STRANGER, 'הצטרפות')]);
  check('no HESED_URL: groups answer has no hesed line', workerSent.length === 1 && !/חסד/.test(workerText(workerSent[0])), workerSent);

  // 3. A normal member: answered by the info bot, hesed gets no message
  w = await load(); reset();
  await deliver(w, withHesed, [text(STRANGER, 'שלום')]);
  check('member hello: menu from the info bot', workerSent.length === 1 && /הבוט של בית הכנסת/.test(workerText(workerSent[0])), workerSent);
  check('member hello: hesed asked only for the coordinator list', rolesCalls().length === 1 && msgCalls().length === 0, hesedCalls);
  await deliver(w, withHesed, [text(STRANGER, 'תפריט')]);
  check('coordinator list is cached', rolesCalls().length === 1, hesedCalls);
  reset();
  await deliver(w, withHesed, [text(STRANGER, 'הצטרפות')]);
  check('"הצטרפות": groups answer, now with the hesed line', workerSent.length === 1 && /קבוצת העדכונים/.test(workerText(workerSent[0])) && /כתבו: חסד/.test(workerText(workerSent[0])) && msgCalls().length === 0, workerSent);
  reset();
  await deliver(w, withHesed, [value(STRANGER, { type: 'image', image: { id: 'x' } })]);
  check('member image: info bot answers, hesed not asked', workerSent.length === 1 && msgCalls().length === 0, [workerSent, hesedCalls]);

  // 4. The keyword and the buttons go to hesed, and the info bot stays silent
  reset();
  await deliver(w, withHesed, [text(STRANGER, 'חסד!', 'Dana')]);
  check('"חסד": routed to hesed with the key and one message', msgCalls().length === 1 && msgCalls()[0].k === 'k123' &&
    msgCalls()[0].payload.entry[0].changes[0].value.messages.length === 1, hesedCalls);
  check('"חסד": hesed answers with the join button, the info bot is silent', workerSent.length === 0 && __sent.length === 1 &&
    __sent[0].interactive.action.buttons[0].reply.id === 'h:join', [workerSent, __sent]);
  reset();
  await deliver(w, withHesed, [itap(STRANGER, 'h:join', 'Dana')]);
  check('join button: volunteer stored under the profile name', tab('מתנדבים').some(r => r[0] === 'Dana' && r[1] === STRANGER && r[2] === 'כן') && workerSent.length === 0, tab('מתנדבים'));
  reset();
  await deliver(w, withHesed, [text(STRANGER, 'הסר')]);
  check('"הסר": routed to hesed', tab('מתנדבים').some(r => r[1] === STRANGER && r[2] === 'לא') && workerSent.length === 0 && /הוסרת/.test(hesedText(__sent[0])), [__sent, workerSent]);
  reset();
  await deliver(w, withHesed, [itap(STRANGER, 'menu')]);
  check('an info bot button is not sent to hesed', msgCalls().length === 0 && workerSent.length === 1, [hesedCalls, workerSent]);

  // 5. A coordinator: commands go to hesed, a normal question falls through to the info bot.
  //    This also proves the Worker's WebCrypto signature of the number equals the one hesed.gs computes.
  reset();
  await deliver(w, withHesed, [text(COORD, 'קריאה')]);
  check('coordinator "קריאה": hesed starts the wizard, info bot silent', workerSent.length === 0 && /מה צריך/.test(hesedText(__sent[0])), [workerSent, __sent]);
  await deliver(w, withHesed, [text(COORD, 'ארוחה ליולדת')]);
  await deliver(w, withHesed, [text(COORD, 'מחר ב-18:00')]);
  await deliver(w, withHesed, [text(COORD, 'צפון')]);
  await deliver(w, withHesed, [text(COORD, 'משפחת לוי, הדקל 5')]);
  check('wizard free text never reaches the info bot', workerSent.length === 0, workerSent);
  reset();
  await deliver(w, withHesed, [itap(COORD, 'h:send')]);
  const call = __sent.find(s => s.to === A && s.type === 'template');
  check('send: the volunteer gets the template with a prefixed payload', call && call.template.components[1].parameters[0].payload === 'h:take:1', __sent);
  reset();
  await deliver(w, withHesed, [text(COORD, 'שלום')]);
  check('coordinator hello: hesed skips, the info bot answers', msgCalls().length === 1 && __sent.length === 0 && workerSent.length === 1 && /הבוט של בית הכנסת/.test(workerText(workerSent[0])), [hesedCalls, workerSent]);

  // 6. The template button (type "button") reaches hesed
  reset();
  await deliver(w, withHesed, [tplTap(A, 'h:take:1')]);
  check('template tap: the volunteer gets the details from hesed', workerSent.length === 0 && __sent.some(s => s.to === A && /הדקל 5/.test(hesedText(s))), [__sent, workerSent]);
  check('template tap: the coordinator is told', __sent.some(s => s.to === COORD && /נלקחה/.test(hesedText(s))), __sent);

  // 6b. The volunteer's "done" button and the "חסד בוצע" text reach hesed; the coordinator is told
  reset();
  await deliver(w, withHesed, [itap(A, 'h:done:1')]);
  check('done tap: goes to hesed, the info bot stays quiet', workerSent.length === 0 && __sent.some(s => s.to === A && /עדכנתי את הרכז/.test(hesedText(s))), [__sent, workerSent]);
  check('done tap: the coordinator is told', __sent.some(s => s.to === COORD && /קריאה 1 .*בוצעה/.test(hesedText(s))), __sent);
  reset();
  await deliver(w, withHesed, [text(A, 'חסד בוצע 1')]);
  check('"חסד בוצע 1" as text is hesed\'s too', workerSent.length === 0 && __sent.some(s => s.to === A && /כבר דיווחת/.test(hesedText(s))), [__sent, workerSent]);

  // 7. Two messages in one delivery are routed one by one
  reset();
  await deliver(w, withHesed, [text(STRANGER, 'שלום'), text(A, 'חסד')]);
  check('mixed delivery: one to the info bot, one to hesed', workerSent.length === 1 && workerSent[0].to === STRANGER && msgCalls().length === 1 &&
    msgCalls()[0].payload.entry[0].changes[0].value.messages[0].from === A &&
    msgCalls()[0].payload.entry[0].changes[0].value.contacts.every(c => c.wa_id === A), [workerSent, hesedCalls]);

  // 8. A failed delivery status is passed on to the hesed log; other statuses are not
  reset();
  await deliver(w, withHesed, [{ statuses: [{ status: 'delivered', recipient_id: A }] }]);
  check('delivered status is not forwarded', hesedCalls.length === 0, hesedCalls);
  await deliver(w, withHesed, [{ statuses: [{ status: 'failed', recipient_id: A, errors: [{ code: 131026 }] }] }]);
  check('failed status reaches the hesed log', tab('יומן').some(r => r[1] === A && /131026/.test(r[3])) && workerSent.length === 0, tab('יומן').slice(-1));

  // 9. The coordinator list: refreshed after half a minute, and kept when a refresh fails
  const realNow = Date.now; let skew = 0; Date.now = () => realNow() + skew;
  tab('רכזים').push(['דני הרכז', A]);          // A becomes a coordinator in the sheet
  reset();
  await deliver(w, withHesed, [text(A, 'קריאות')]);
  check('new coordinator, inside the half minute: still a member', msgCalls().length === 0 && workerSent.length === 1, [hesedCalls, workerSent]);
  skew += 31000; reset();
  await deliver(w, withHesed, [text(A, 'קריאות')]);
  check('new coordinator, after half a minute: recognised', rolesCalls().length === 1 && workerSent.length === 0 && /הקריאות האחרונות/.test(hesedText(__sent[0])), [hesedCalls, workerSent, __sent]);
  skew += 31000; rolesDown = true; reset();
  await deliver(w, withHesed, [text(A, 'קריאות')]);
  check('refresh fails: the last list is kept, the coordinator still reaches hesed', workerSent.length === 0 && /הקריאות האחרונות/.test(hesedText(__sent[0])), [workerSent, __sent]);
  rolesDown = false; Date.now = realNow;

  // 10. Hesed is down
  hesedDown = true; reset();
  await deliver(w, withHesed, [tplTap(A, 'h:take:1')]);
  check('hesed down, hesed button: the sender is told to try again', workerSent.length === 1 && /תקלה זמנית/.test(workerText(workerSent[0])), workerSent);
  reset();
  await deliver(w, withHesed, [text(COORD, 'שלום')]);
  check('hesed down, coordinator question: the info bot answers', workerSent.length === 1 && /הבוט של בית הכנסת/.test(workerText(workerSent[0])), workerSent);
  w = await load(); reset();   // a fresh Worker that cannot even fetch the coordinator list
  await deliver(w, withHesed, [text(STRANGER, 'שלום')]);
  check('hesed down from the start: members still get the info bot', workerSent.length === 1 && /הבוט של בית הכנסת/.test(workerText(workerSent[0])), workerSent);
  hesedDown = false;

  // 11. The gabbaim's aliyot record sits behind the same door: "g:" buttons, and every message from a gabbai
  const G = '972502220001';
  __resetSheets(ALY_TABS_, 'aly1');
  PropertiesService.getScriptProperties().setProperty('ALIYOT_SHEET_ID', 'aly1');
  __books.aly1['גבאים']._data.push(['דוד כהן', G, "מניין א'"]);
  __hebcalItems = [{ title: 'Parashat Vayigash', date: '2026-12-19', category: 'parashat', hebrew: 'פרשת ויגש' }];
  window.alyNow_ = () => new Date('2026-12-20T09:00:00+02:00');
  w = await load(); reset();
  await deliver(w, withHesed, [text(G, 'גבאי')]);
  check('gabbai: "גבאי" reaches the module, the info bot stays quiet', workerSent.length === 0 && __sent.some(s => s.to === G && /רישום העליות/.test(hesedText(s))), [__sent, workerSent]);
  // a cold Apps Script: the list of gabbaim does not arrive in time. A question about aliyot must not get the Shabbat times
  const ASKS = ['מי עלה בשבת האחרונה', 'מי עלה בשבת ויגש?', 'מתי עלה דוד לוי', 'מתי פעם אחרונה עלה דוד לוי לתורה?', 'גבאי מי עלה השבת', 'מתי היתה עלייה אחרונה של דוד לוי'];
  rolesDown = true;
  for (const t of ASKS) {
    w = await load(); reset();
    await deliver(w, withHesed, [text(G, t)]);
    check('gabbai question, no list of gabbaim yet: ' + t, workerSent.length === 0 && __sent.length === 1 && __sent[0].to === G && /עוד לא נרשמו עליות|לא מצאתי עלייה/.test(hesedText(__sent[0])), [__sent, workerSent]);
  }
  rolesDown = false; reset();
  await deliver(w, withHesed, [text(STRANGER, 'מי עלה בשבת האחרונה')]);
  check('the same question from a member: nothing from the module, the info bot answers', __sent.length === 0 && workerSent.length === 1 && workerSent[0].to === STRANGER, [__sent, workerSent]);
  hesedDown = true; reset();
  await deliver(w, withHesed, [text(G, 'מתי עלה דוד לוי')]);
  check('module down, a question: the gabbai is told to try again', workerSent.length === 1 && /תקלה זמנית ברישום העליות/.test(workerText(workerSent[0])), workerSent);
  hesedDown = false; w = await load(); reset();
  await deliver(w, withHesed, [text(G, 'מתי מנחה בשבת')]);
  check('an ordinary question from a gabbai is still for the info bot', __sent.length === 0 && workerSent.length === 1, [__sent, workerSent]);
  reset();
  await deliver(w, withHesed, [tplTap(G, 'g:yes:1')]);
  check('gabbai: the template button reaches the module', workerSent.length === 0 && __sent.some(s => s.to === G && /מי עלה לתורה/.test(hesedText(s))), [__sent, workerSent]);
  reset();
  await deliver(w, withHesed, [text(G, 'ראובן\nשמעון')]);
  check('gabbai: a plain list of names in the middle reaches the module', workerSent.length === 0 && __sent.some(s => s.to === G && /כהן: ראובן\nלוי: שמעון/.test(hesedText(s))), [__sent, workerSent]);
  reset();
  await deliver(w, withHesed, [text(G, 'ביטול'), text(G, 'שלום')]);
  check('gabbai: after stopping, a normal message is answered by the info bot', workerSent.length === 1 && /הבוט של בית הכנסת/.test(workerText(workerSent[0])), [__sent, workerSent]);
  reset();
  await deliver(w, withHesed, [text(STRANGER, 'ראובן\nשמעון')]);
  check('member: a plain message is not sent to the module', msgCalls().length === 0 && workerSent.length === 1, [hesedCalls, workerSent]);
  reset();
  await deliver(w, withHesed, [itap(STRANGER, 'g:yes:1')]);
  check('member: a "g:" button is answered by the module, not by the info bot', workerSent.length === 0 && __sent.some(s => s.to === STRANGER && /רק לגבאים/.test(hesedText(s))), [__sent, workerSent]);
  hesedDown = true; reset();
  await deliver(w, withHesed, [itap(G, 'g:save')]);
  check('module down, "g:" button: the gabbai is told to try again', workerSent.length === 1 && /תקלה זמנית ברישום העליות/.test(workerText(workerSent[0])), workerSent);
  hesedDown = false;

  // 12. Requests for an aliyah sit behind the same door: "r:" taps, the word "עלייה", and everything from someone in the middle of a request
  const M = '972503330001';
  const toM = re => __sent.some(s => s.to === M && re.test(hesedText(s)));
  w = await load(); reset();
  await deliver(w, withHesed, [text(STRANGER, 'שלום')]);
  const menuRows = () => workerSent.length === 1 && workerSent[0].interactive && workerSent[0].interactive.type === 'list' ? workerSent[0].interactive.action.sections[0].rows : [];
  check('requests on: the menu has a row that opens a request', menuRows().some(r => r.id === 'r:start' && r.title === 'בקשת עלייה לתורה'), workerSent);
  check('requests on: the menu stays within the WhatsApp limits', menuRows().length === 10 && new Set(menuRows().map(r => r.id)).size === 10
    && menuRows().every(r => r.title.length <= 24 && r.description.length <= 72), menuRows());
  check('requests on: committee and donation share one row', menuRows().some(r => r.id === 'contact') && !menuRows().some(r => r.id === 'vaad' || r.id === 'donate'), menuRows());
  reset();
  await deliver(w, withHesed, [value(STRANGER, { type: 'interactive', interactive: { type: 'list_reply', list_reply: { id: 'contact', title: 'ועד ותרומה' } } })]);
  check('the shared row answers with both the contacts and the donation link', workerSent.length === 1 && /ועד בית הכנסת/.test(workerText(workerSent[0])) && /#truma/.test(workerText(workerSent[0])), workerSent);
  reset();
  await deliver(w, withHesed, [ltap(M, 'r:start')]);
  check('a tap on the menu row opens a request', msgCalls().length === 1 && workerSent.length === 0 && toM(/מה האירוע/), [__sent, workerSent]);
  reset();
  await deliver(w, withHesed, [text(M, 'ביטול')]);
  check('and it can be stopped', toM(/הבקשה לא נשלחה/), __sent);
  reset();
  await deliver(w, withHesed, [text(STRANGER, 'עליית גג')]);
  check('member: a text that only looks like the word is not sent to the module', msgCalls().length === 0 && workerSent.length === 1, [hesedCalls, workerSent]);
  reset();
  await deliver(w, withHesed, [text(M, 'אפשר לבקש עלייה?')]);
  check('member: "עלייה" reaches the module, the info bot stays quiet', msgCalls().length === 1 && workerSent.length === 0 && toM(/בקשת עלייה לתורה/), [__sent, workerSent]);
  reset();
  await deliver(w, withHesed, [text(M, 'מתי מנחה')]);
  check('member at a button step: another question is answered by the info bot', msgCalls().length === 1 && workerSent.length === 1 && __sent.length === 0, [__sent, workerSent]);
  reset();
  await deliver(w, withHesed, [itap(M, 'r:k:simcha')]);
  check('member: an "r:" button reaches the module', workerSent.length === 0 && toM(/לאיזו שבת הבקשה/), [__sent, workerSent]);
  reset();
  await deliver(w, withHesed, [ltap(M, 'r:d:2026-12-26')]);
  check('member: a row of the list reaches the module', workerSent.length === 0 && toM(/מה שמך המלא/), [__sent, workerSent]);
  reset();
  await deliver(w, withHesed, [text(M, 'יעקב כהן')]);
  check('member in the middle: a plain name reaches the module, with no wait for the list', rolesCalls().length === 0 && workerSent.length === 0 && toM(/מי מבקש לעלות לתורה/), [hesedCalls, __sent, workerSent]);
  w = await load(); reset();   // another Worker instance, which has not seen this member: it learns from the list
  await deliver(w, withHesed, [text(M, 'נועם בן יעקב')]);
  check('member in the middle, another Worker instance: recognised from the list', rolesCalls().length === 1 && workerSent.length === 0 && toM(/מה השמחה/), [hesedCalls, __sent, workerSent]);
  reset();
  await deliver(w, withHesed, [text(M, 'ביטול'), text(M, 'שלום')]);
  check('member: after stopping, a normal message is answered by the info bot', toM(/הבקשה לא נשלחה/) && workerSent.length === 1 && /הבוט של בית הכנסת/.test(workerText(workerSent[0])), [__sent, workerSent]);
  hesedDown = true; reset();
  await deliver(w, withHesed, [itap(M, 'r:send')]);
  check('module down, "r:" button: the member is told to try again', workerSent.length === 1 && /תקלה זמנית בבקשת העלייה/.test(workerText(workerSent[0])), workerSent);
  reset();
  await deliver(w, withHesed, [text(M, 'עלייה')]);
  check('module down, "עלייה": the member is told to try again', workerSent.length === 1 && /תקלה זמנית בבקשת העלייה/.test(workerText(workerSent[0])), workerSent);
  hesedDown = false;
  PropertiesService.getScriptProperties().setProperty('ALIYOT_SHEET_ID', '');
  window.alyNow_ = () => new Date();
  w = await load(); reset();
  await deliver(w, withHesed, [text(STRANGER, 'שלום')]);
  check('requests off: the menu does not mention them', workerSent.length === 1 && /הבוט של בית הכנסת/.test(workerText(workerSent[0])) && menuRows().length === 10 && !JSON.stringify(workerSent[0]).includes('עלייה') && menuRows().some(r => r.id === 'donate'), workerSent);
  reset();
  await deliver(w, withHesed, [text(STRANGER, 'עלייה')]);
  check('requests off: "עלייה" falls through to the info bot', workerSent.length === 1 && __sent.length === 0, [__sent, workerSent]);

  return results;
};
