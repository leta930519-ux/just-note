/* Just Note 的 Google 雲端備份
   原理：使用者用自己的 Google 帳號登入，Just Note 的資料會存成一個隱藏的 just-note.json，
   放在他自己 Google Drive 的「App 專用資料夾」，你看不到、也碰不到任何人的資料。
   這個檔案不需要修改 app.js：它會同步瀏覽器裡所有以 "just-note" 開頭的儲存項目
   （紀錄、主題色、提醒、專案與標籤選項等）。
   注意：網頁只需要「用戶端 ID」。Google 另外給的「用戶端密碼」不要放進任何網頁檔案。 */
(function () {
  "use strict";

  var CLIENT_ID = "71576092990-g6jeoptp18nr95nsg6mdluk57l44q495.apps.googleusercontent.com";
  var SCOPE = "https://www.googleapis.com/auth/drive.appdata";
  var FILE_NAME = "just-note.json";
  var PREFIX = "just-note";             // 只同步這個開頭的項目
  var K_ON = "jn-cloud-on";             // 這個瀏覽器已開啟備份
  var K_TOMB = "jn-cloud-deleted";      // 已刪除紀錄的 id，避免被別台裝置復活
  var K_META = "jn-cloud-meta";         // 每筆紀錄最後修改的時間，用來判斷哪個版本比較新
  var S_TOKEN = "jn-cloud-token";       // 登入權杖（只存在這個分頁，約一小時失效）
  var S_RELOAD = "jn-cloud-reload";
  var TOMB_DAYS = 90;

  var ls;
  try { ls = window.localStorage; ls.getItem("x"); } catch (e) { return; }
  var rawSet = Storage.prototype.setItem;

  var token = null, expires = 0, client = null, fileId = null, timer = null;
  var chain = Promise.resolve();
  var prevItems = {};                   // 每個清單目前有哪些紀錄（id → 內容），用來找出新增、修改、刪除
  var api = {};

  function $(id) { return document.getElementById(id); }
  function setStatus(t) { var s = $("sync"); if (s) s.textContent = t; }
  function setBtn(t) {
    document.querySelectorAll("[data-cloud-btn]").forEach(function (b) {
      var label = b.querySelector("[data-cloud-label]");
      if (label) label.textContent = t;
    });
  }
  function valid() { return !!token && Date.now() < expires; }
  function enabled() { try { return ls.getItem(K_ON) === "1"; } catch (e) { return false; } }

  /* ---------- 本機資料 ---------- */
  function eachKey(fn) {
    for (var i = 0; i < ls.length; i++) {
      var k = ls.key(i);
      if (k && k.indexOf(PREFIX) === 0) fn(k);
    }
  }
  function parseArr(s) {
    try {
      var a = JSON.parse(s);
      if (Array.isArray(a) && a.every(function (x) { return x && typeof x === "object" && typeof x.id === "string"; })) return a;
    } catch (e) {}
    return null;
  }
  function parseObj(s) {
    try { var o = JSON.parse(s); if (o && typeof o === "object" && !Array.isArray(o)) return o; } catch (e) {}
    return null;
  }
  function itemMap(a) { var m = {}; a.forEach(function (x) { m[x.id] = JSON.stringify(x); }); return m; }
  function readJson(k) { try { return JSON.parse(ls.getItem(k)) || {}; } catch (e) { return {}; } }
  function readTombs() { return readJson(K_TOMB); }
  function readMeta() { return readJson(K_META); }
  function writeTombs(t) {
    var cut = Date.now() - TOMB_DAYS * 864e5;
    Object.keys(t).forEach(function (id) { if (t[id] < cut) delete t[id]; });
    try { rawSet.call(ls, K_TOMB, JSON.stringify(t)); } catch (e) {}
  }
  function writeMeta(m) {
    var live = {};
    Object.keys(prevItems).forEach(function (k) { Object.keys(prevItems[k]).forEach(function (id) { live[id] = 1; }); });
    Object.keys(m).forEach(function (id) { if (!live[id]) delete m[id]; });
    try { rawSet.call(ls, K_META, JSON.stringify(m)); } catch (e) {}
  }
  function snapshot() {
    var items = {};
    eachKey(function (k) { items[k] = ls.getItem(k); });
    return { v: 1, items: items, deleted: readTombs(), meta: readMeta() };
  }
  eachKey(function (k) { var a = parseArr(ls.getItem(k)); if (a) prevItems[k] = itemMap(a); });

  /* 偵測 app 寫入：記下被刪除、被修改的紀錄，並安排上傳 */
  function trackWrite(k, a) {
    var now = itemMap(a), old = prevItems[k] || {}, ts = Date.now();
    var t = readTombs(), m = readMeta(), tch = false, mch = false;
    Object.keys(old).forEach(function (id) { if (!(id in now) && !t[id]) { t[id] = ts; tch = true; } });
    Object.keys(now).forEach(function (id) {
      if (t[id]) { delete t[id]; tch = true; }
      if (old[id] !== now[id]) { m[id] = ts; mch = true; }
    });
    prevItems[k] = now;
    if (tch) writeTombs(t);
    if (mch) writeMeta(m);
  }
  Storage.prototype.setItem = function (k, v) {
    rawSet.apply(this, arguments);
    if (this !== ls || String(k).indexOf(PREFIX) !== 0) return;
    try { var a = parseArr(String(v)); if (a) trackWrite(String(k), a); } catch (e) {}
    if (enabled()) schedule();
  };

  /* 把雲端內容合併進本機。回傳本機是否有變動 */
  function merge(remote) {
    var changed = false;
    var tombs = readTombs();
    var rd = remote.deleted || {};
    Object.keys(rd).forEach(function (id) { if (!tombs[id]) tombs[id] = rd[id]; });
    writeTombs(tombs);

    var lm = readMeta(), rm = remote.meta || {}, mm = {};
    Object.keys(lm).concat(Object.keys(rm)).forEach(function (id) { mm[id] = Math.max(lm[id] || 0, rm[id] || 0); });

    var ritems = remote.items || {};
    var all = {};
    eachKey(function (k) { all[k] = 1; });
    Object.keys(ritems).forEach(function (k) { if (k.indexOf(PREFIX) === 0) all[k] = 1; });

    Object.keys(all).forEach(function (k) {
      var lv = ls.getItem(k);
      var rv = Object.prototype.hasOwnProperty.call(ritems, k) ? ritems[k] : null;
      var la = lv === null ? null : parseArr(lv);
      var ra = rv === null ? null : parseArr(rv);
      var out = null;
      if (la || ra) {
        // 紀錄清單：依 id 合併。同一筆取修改時間較新的版本，並套用刪除紀錄
        var rmap = {}, seen = {}, merged = [];
        (ra || []).forEach(function (x) { rmap[x.id] = x; });
        (la || []).forEach(function (x) {
          if (tombs[x.id] || seen[x.id]) return;
          seen[x.id] = 1;
          var rx = rmap[x.id];
          merged.push(rx && (rm[x.id] || 0) > (lm[x.id] || 0) ? rx : x);
        });
        (ra || []).forEach(function (x) {
          if (tombs[x.id] || seen[x.id]) return;
          seen[x.id] = 1; merged.push(x);
        });
        out = JSON.stringify(merged);
        if (la && out === JSON.stringify(la)) out = null;
        prevItems[k] = itemMap(merged);
      } else if (lv === null && rv !== null) {
        out = rv;   // 本機沒有的設定（如主題色）直接採用雲端的
      } else if (lv !== null && rv !== null) {
        // 設定物件（如專案、標籤選項）：同名的清單取聯集，其他保留這台裝置的值
        var lo = parseObj(lv), ro = parseObj(rv);
        if (lo && ro) {
          var res = {};
          Object.keys(lo).concat(Object.keys(ro)).forEach(function (key) {
            if (key in res) return;
            var x = lo[key], y = ro[key];
            if (Array.isArray(x) && Array.isArray(y)) {
              var u = x.slice(), have = u.map(function (z) { return JSON.stringify(z); });
              y.forEach(function (z) { if (have.indexOf(JSON.stringify(z)) < 0) u.push(z); });
              res[key] = u;
            } else res[key] = key in lo ? x : y;
          });
          out = JSON.stringify(res);
          if (out === lv) out = null;
        }
      }
      if (out !== null) { rawSet.call(ls, k, out); changed = true; }
    });
    writeMeta(mm);
    return changed;
  }

  /* ---------- 登入 ---------- */
  function saveToken() { try { sessionStorage.setItem(S_TOKEN, JSON.stringify({ t: token, e: expires })); } catch (e) {} }
  function loadToken() {
    try {
      var o = JSON.parse(sessionStorage.getItem(S_TOKEN));
      if (o && o.e > Date.now()) { token = o.t; expires = o.e; }
    } catch (e) {}
  }
  function ensureClient() {
    if (client) return true;
    if (!window.google || !google.accounts || !google.accounts.oauth2) {
      setStatus("Google 登入還在載入，請稍後再按一次");
      return false;
    }
    client = google.accounts.oauth2.initTokenClient({
      client_id: CLIENT_ID,
      scope: SCOPE,
      callback: function (resp) {
        if (resp.error) { setStatus("Google 登入沒有完成"); return; }
        token = resp.access_token;
        expires = Date.now() + (resp.expires_in - 60) * 1000;
        saveToken();
        try { rawSet.call(ls, K_ON, "1"); } catch (e) {}
        setBtn("停止 Google 備份");
        sync();
      },
      error_callback: function () { setStatus("Google 登入沒有完成"); }
    });
    return true;
  }
  function connect() { if (ensureClient()) client.requestAccessToken({ prompt: "" }); }
  function disconnect() {
    token = null; expires = 0; fileId = null;
    try { ls.removeItem(K_ON); sessionStorage.removeItem(S_TOKEN); } catch (e) {}
    setBtn("用 Google 備份");
    setStatus("資料存在這個瀏覽器");
  }

  /* ---------- Drive 讀寫 ---------- */
  function req(url, opts) {
    opts = opts || {};
    opts.headers = Object.assign({ Authorization: "Bearer " + token }, opts.headers || {});
    return fetch(url, opts).then(function (r) {
      if (r.status === 401) { token = null; throw new Error("expired"); }
      if (!r.ok) throw new Error("http " + r.status);
      return r;
    });
  }
  function findFile() {
    if (fileId) return Promise.resolve(fileId);
    var q = encodeURIComponent("name='" + FILE_NAME + "'");
    return req("https://www.googleapis.com/drive/v3/files?spaces=appDataFolder&fields=files(id)&q=" + q)
      .then(function (r) { return r.json(); })
      .then(function (j) { fileId = j.files && j.files[0] ? j.files[0].id : null; return fileId; });
  }
  function pull() {
    setStatus("正在讀取 Google 雲端的紀錄…");
    return findFile().then(function (id) {
      if (!id) return {};
      return req("https://www.googleapis.com/drive/v3/files/" + id + "?alt=media", { cache: "no-store" }).then(function (r) { return r.json(); });
    }).then(function (remote) {
      return remote && typeof remote === "object" && !Array.isArray(remote) ? remote : {};
    });
  }
  function doUpload() {
    if (!valid()) { fail(new Error("expired")); return Promise.resolve(); }
    var json = JSON.stringify(snapshot());
    setStatus("正在同步到 Google 雲端…");
    return findFile().then(function (id) {
      if (id) {
        return req("https://www.googleapis.com/upload/drive/v3/files/" + id + "?uploadType=media", {
          method: "PATCH", headers: { "Content-Type": "application/json" }, body: json
        });
      }
      var b = "jn" + Date.now();
      var meta = JSON.stringify({ name: FILE_NAME, parents: ["appDataFolder"] });
      var body = "--" + b + "\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n" + meta +
        "\r\n--" + b + "\r\nContent-Type: application/json\r\n\r\n" + json + "\r\n--" + b + "--";
      return req("https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id", {
        method: "POST", headers: { "Content-Type": "multipart/related; boundary=" + b }, body: body
      }).then(function (r) { return r.json(); }).then(function (j) { fileId = j.id; });
    }).then(function () {
      setStatus("已與 Google 雲端同步");
    }).catch(fail);
  }
  function upload() { chain = chain.then(doUpload, doUpload); return chain; }
  function schedule() { clearTimeout(timer); timer = setTimeout(upload, 1000); }
  function fail(e) {
    if (e && e.message === "expired") {
      setBtn("重新連線 Google");
      setStatus("連線已過期，紀錄仍保存在這支手機，請重新連線");
    } else {
      setStatus("雲端同步失敗，紀錄仍保存在這支手機");
    }
  }
  function reloadOnce() {
    try {
      var last = +sessionStorage.getItem(S_RELOAD) || 0;
      if (Date.now() - last < 15000) return;
      sessionStorage.setItem(S_RELOAD, String(Date.now()));
    } catch (e) { return; }
    setStatus("已合併雲端紀錄，重新載入…");
    location.reload();
  }
  function sync() {
    return pull().then(function (remote) {
      var changed = merge(remote);
      return upload().then(function () { if (changed) reloadOnce(); });
    }).catch(fail);
  }

  /* ---------- 啟動 ---------- */
  loadToken();
  document.querySelectorAll("[data-cloud-btn]").forEach(function (btn) {
    btn.addEventListener("click", function () { if (valid()) disconnect(); else connect(); });
  });
  if (enabled() && valid()) setBtn("停止 Google 備份");
  else setBtn(enabled() ? "重新連線 Google" : "用 Google 備份");
  if (enabled() && valid()) sync();
  else if (enabled()) setStatus("尚未連線 Google 雲端，請按「重新連線 Google」");

  api.sync = sync; api.connect = connect; api.disconnect = disconnect;
  api._merge = merge; api._snapshot = snapshot;   // 供測試使用
  window.JustNoteCloud = api;
})();
