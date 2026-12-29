// In-memory stand-ins for the Apps Script services hesed.gs uses. Test only.
(function () {
  const sheets = {};
  let nextGid = 100;
  function makeSheet(name) {
    const gid = nextGid++;
    const data = [], text = new Set();       // text: cells formatted as plain text, as 'row,col'
    // Like the real service: outside a plain-text cell, digits become a number ("050..." loses its 0) and yyyy-MM-dd a date.
    // On only where a test asks for it (__typedSheets): the older tests compare the values as they were written
    const typed = (row, col, v) => (!window.__typedSheets || typeof v !== 'string' || text.has(row + ',' + col) ? v :
      /^\d{1,15}$/.test(v) ? Number(v) : /^\d{4}-\d\d-\d\d$/.test(v) ? new Date(v + 'T00:00:00+02:00') : v);
    const sh = {
      _data: data, name, getSheetId: () => gid,
      // appendRow parses its values even in a column formatted as text
      appendRow(r) { data.push(r.map(v => typed(0, 0, v))); },
      getLastRow: () => data.length,
      getMaxRows: () => window.__maxRows || 1000,
      insertRowsAfter: (row, n) => { window.__maxRows = Math.max(window.__maxRows || 1000, row + n); },
      setFrozenRows() {},
      deleteRow(r) { data.splice(r - 1, 1); },
      insertColumnAfter(c) {
        data.forEach(r => { if (r.length > c) r.splice(c, 0, ''); });
        const moved = [...text].map(k => k.split(',').map(Number)).map(([r, k]) => r + ',' + (k > c ? k + 1 : k));
        text.clear(); moved.forEach(k => text.add(k));
      },
      getDataRange() { return { getValues: () => data.map(r => r.slice()) }; },
      getRange(row, col, nr = 1, nc = 1) {
        if (nr > 1 || nc > 1 || typeof row === 'number') { if (row + nr - 1 > sh.getMaxRows()) throw new Error('range outside the sheet'); }
        return {
          setNumberFormat(f) {   // getRange('C:C').setNumberFormat('@') is accepted and has no effect here
            if (typeof row === 'number') for (let i = 0; i < nr; i++) for (let j = 0; j < nc; j++) text[f === '@' ? 'add' : 'delete']((row + i) + ',' + (col + j));
            return this;
          },
          getValue: () => (data[row - 1] || [])[col - 1],
          setValue: v => { while (data.length < row) data.push([]); data[row - 1][col - 1] = typed(row, col, v); },
          setValues: vals => { for (let i = 0; i < nr; i++) { while (data.length < row + i) data.push([]); for (let j = 0; j < nc; j++) data[row - 1 + i][col - 1 + j] = typed(row + i, col + j, vals[i][j]); } },
        };
      },
    };
    return sh;
  }
  window.__sheets = sheets;
  // A second spreadsheet (the gabbaim's aliyot sheet) lives under its own id; without an id it is the hesed sheet
  const books = {};
  window.__books = books;
  window.__resetSheets = function (tabs, id) {
    const target = id ? (books[id] = {}) : sheets;
    Object.keys(target).forEach(k => delete target[k]);
    Object.values(tabs).forEach(([name, header]) => { target[name] = makeSheet(name); target[name].appendRow(header); });
  };
  window.SpreadsheetApp = { openById: id => {
    if (window.__denyBook === id) throw new Error('no access to ' + id);
    const target = books[id] || sheets;
    return { getSheetByName: n => target[n], getSheets: () => Object.values(target), insertSheet: n => (target[n] = makeSheet(n)), getSpreadsheetTimeZone: () => window.__bookTz || 'Asia/Jerusalem' };
  } };

  const props = { HESED_SHEET_ID: 'sheet1', FORWARD_KEY: 'k123', WA_TOKEN: 'tok', WA_PHONE_ID: 'pid' };
  window.PropertiesService = { getScriptProperties: () => ({ getProperty: k => props[k] || null, setProperty: (k, v) => { props[k] = v; } }) };

  const cache = {};
  window.__cache = cache;
  window.CacheService = { getScriptCache: () => ({ get: k => (k in cache ? cache[k] : null), put: (k, v) => { cache[k] = v; }, remove: k => { delete cache[k]; } }) };
  window.LockService = { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) };
  // Installed triggers, as { fn, how }: 'form:<spreadsheet id>', 'daily:<hour>'
  window.__triggers = [];
  window.ScriptApp = {
    getProjectTriggers: () => window.__triggers.map(t => ({ getHandlerFunction: () => t.fn, _t: t })),
    deleteTrigger: t => { window.__triggers.splice(window.__triggers.indexOf(t._t), 1); },
    newTrigger: fn => ({
      forSpreadsheet: id => ({ onFormSubmit: () => ({ create: () => { window.__triggers.push({ fn, how: 'form:' + id }); } }) }),
      timeBased: () => ({ everyDays: () => ({ atHour: h => ({ inTimezone: () => ({ create: () => { window.__triggers.push({ fn, how: 'daily:' + h }); } }) }) }) }),
    }),
  };
  window.Logger = { log: (...a) => console.log(...a) };
  window.ContentService = { createTextOutput: s => ({ text: s }) };
  // Synchronous SHA-256 and HMAC, because Apps Script's Utilities is synchronous and WebCrypto is not.
  function sha256(msg) {
    const H = [], K = [];
    for (let c = 2, n = 0; n < 64; c++) {
      let prime = true;
      for (let d = 2; d * d <= c; d++) if (c % d === 0) { prime = false; break; }
      if (!prime) continue;
      if (n < 8) H[n] = Math.floor((Math.sqrt(c) % 1) * 4294967296) >>> 0;
      K[n++] = Math.floor((Math.cbrt(c) % 1) * 4294967296) >>> 0;
    }
    const rotr = (x, n) => (x >>> n) | (x << (32 - n));
    const bytes = Array.from(msg), bits = msg.length * 8;
    bytes.push(0x80);
    while (bytes.length % 64 !== 56) bytes.push(0);
    bytes.push(0, 0, 0, 0, (bits >>> 24) & 255, (bits >>> 16) & 255, (bits >>> 8) & 255, bits & 255);
    for (let i = 0; i < bytes.length; i += 64) {
      const w = [];
      for (let j = 0; j < 16; j++) w[j] = ((bytes[i + 4 * j] << 24) | (bytes[i + 4 * j + 1] << 16) | (bytes[i + 4 * j + 2] << 8) | bytes[i + 4 * j + 3]) >>> 0;
      for (let j = 16; j < 64; j++) {
        const s0 = rotr(w[j - 15], 7) ^ rotr(w[j - 15], 18) ^ (w[j - 15] >>> 3);
        const s1 = rotr(w[j - 2], 17) ^ rotr(w[j - 2], 19) ^ (w[j - 2] >>> 10);
        w[j] = (w[j - 16] + s0 + w[j - 7] + s1) >>> 0;
      }
      let [a, b, c, d, e, f, g, h] = H;
      for (let j = 0; j < 64; j++) {
        const t1 = (h + (rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)) + ((e & f) ^ (~e & g)) + K[j] + w[j]) >>> 0;
        const t2 = ((rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) >>> 0;
        h = g; g = f; f = e; e = (d + t1) >>> 0; d = c; c = b; b = a; a = (t1 + t2) >>> 0;
      }
      [a, b, c, d, e, f, g, h].forEach((x, k) => { H[k] = (H[k] + x) >>> 0; });
    }
    const out = [];
    H.forEach(x => out.push(x >>> 24, (x >>> 16) & 255, (x >>> 8) & 255, x & 255));
    return out;
  }
  function hmac(value, key) {
    const enc = t => Array.from(new TextEncoder().encode(String(t)));
    let k = enc(key);
    if (k.length > 64) k = sha256(k);
    while (k.length < 64) k.push(0);
    const inner = sha256(k.map(x => x ^ 0x36).concat(enc(value)));
    return sha256(k.map(x => x ^ 0x5c).concat(inner));
  }
  window.Utilities = {
    getUuid: () => '0000-1111',
    // Like Apps Script for the one pattern in use: 'yyyy-MM-dd HH:mm' in a named time zone
    formatDate: (d, tz, fmt) => {
      const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit',
        hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(d).map(x => [x.type, x.value]));
      return fmt.replace('yyyy', p.year).replace('MM', p.month).replace('dd', p.day).replace('HH', p.hour).replace('mm', p.minute);
    },
    // Like Apps Script: an array of signed bytes (-128..127)
    computeHmacSha256Signature: (value, key) => hmac(value, key).map(b => (b > 127 ? b - 256 : b)),
  };

  // Outgoing WhatsApp calls are recorded; numbers listed in __failFor answer with that error code.
  window.__sent = [];
  window.__failFor = {};
  function respond(params) {
    const body = JSON.parse(params.payload);
    window.__sent.push(body);
    const code = window.__failFor[body.to + ':' + body.type] || window.__failFor[body.to];
    const json = code ? { error: { code, message: 'fake error ' + code } } : { messages: [{ id: 'wamid.x' }] };
    return { getResponseCode: () => (code ? 400 : 200), getContentText: () => JSON.stringify(json) };
  }
  // Reads the aliyot module makes: Hebcal (the week's portion and holidays) and the site's weekly sheet
  window.__fetched = [];
  window.__hebcalItems = [];
  window.__hebcalDown = false;
  window.__shabbatJson = null;
  const json = (code, obj) => ({ getResponseCode: () => code, getContentText: () => JSON.stringify(obj) });
  window.UrlFetchApp = {
    fetch: (url, params) => {
      if (String(url).includes('hebcal.com')) { window.__fetched.push(url); return window.__hebcalDown ? json(500, {}) : json(200, { items: window.__hebcalItems }); }
      if (String(url).includes('/data/shabbat.json')) { window.__fetched.push(url); return window.__shabbatJson ? json(200, window.__shabbatJson) : json(404, {}); }
      return respond(params);
    },
    fetchAll: reqs => reqs.map(respond),
  };
})();
