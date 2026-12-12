// In-memory stand-ins for the Apps Script services hesed.gs uses. Test only.
(function () {
  const sheets = {};
  function makeSheet(name) {
    const data = [];
    const sh = {
      _data: data, name,
      appendRow(r) { data.push(r.slice()); },
      getDataRange() { return { getValues: () => data.map(r => r.slice()) }; },
      getRange(row, col, nr = 1, nc = 1) {
        return {
          getValue: () => (data[row - 1] || [])[col - 1],
          setValue: v => { while (data.length < row) data.push([]); data[row - 1][col - 1] = v; },
          setValues: vals => { for (let i = 0; i < nr; i++) { while (data.length < row + i) data.push([]); for (let j = 0; j < nc; j++) data[row - 1 + i][col - 1 + j] = vals[i][j]; } },
        };
      },
    };
    return sh;
  }
  window.__sheets = sheets;
  window.__resetSheets = function (tabs) {
    Object.keys(sheets).forEach(k => delete sheets[k]);
    Object.values(tabs).forEach(([name, header]) => { sheets[name] = makeSheet(name); sheets[name].appendRow(header); });
  };
  window.SpreadsheetApp = { openById: () => ({ getSheetByName: n => sheets[n] }) };

  const props = { HESED_SHEET_ID: 'sheet1', FORWARD_KEY: 'k123', WA_TOKEN: 'tok', WA_PHONE_ID: 'pid' };
  window.PropertiesService = { getScriptProperties: () => ({ getProperty: k => props[k] || null, setProperty: (k, v) => { props[k] = v; } }) };

  const cache = {};
  window.__cache = cache;
  window.CacheService = { getScriptCache: () => ({ get: k => (k in cache ? cache[k] : null), put: (k, v) => { cache[k] = v; }, remove: k => { delete cache[k]; } }) };
  window.LockService = { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) };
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
  window.UrlFetchApp = {
    fetch: (url, params) => respond(params),
    fetchAll: reqs => reqs.map(respond),
  };
})();
