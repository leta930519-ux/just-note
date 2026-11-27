/* Just Note — 第一版邏輯
   資料存在瀏覽器的 localStorage。之後要換成資料庫，只需要改 loadAll / saveAll。 */
(function () {
  "use strict";

  var TYPES = [
    { id: "idea", label: "靈感", tb: "var(--tag-idea-bg)", tf: "var(--tag-idea-fg)" },
    { id: "progress", label: "進度", tb: "var(--tag-progress-bg)", tf: "var(--tag-progress-fg)" },
    { id: "reflect", label: "心得", tb: "var(--tag-reflect-bg)", tf: "var(--tag-reflect-fg)" },
    { id: "material", label: "素材", tb: "var(--tag-material-bg)", tf: "var(--tag-material-fg)" }
  ];
  var TYPE_BY = {};
  TYPES.forEach(function (t) { TYPE_BY[t.id] = t; });
  var KEY = "just-note-v1";
  var OPTION_KEY = "just-note-quick-options-v1";
  var THEME_KEY = "just-note-theme-v1";
  var THEME_GUIDE_KEY = "just-note-theme-guide-seen-v1";
  var THEMES = [
    { id: "blue", name: "雲霧白", color: "#F4F6F8" },
    { id: "beige", name: "奶油米", color: "#F5EFE6" },
    { id: "slate", name: "霧岩藍", color: "#8E9BAE" },
    { id: "green", name: "原始綠色", color: "#ECEFEA", swatch: "linear-gradient(135deg, #ECEFEA 0 62%, #1F5F5B 62% 100%)", displayColor: "#ECEFEA · #1F5F5B" }
  ];
  var WEEK = ["日", "一", "二", "三", "四", "五", "六"];

  var entries = [];
  var quickOptions = { projects: [], tags: [] };
  var imageDrafts = { quick: [], entry: [] };
  var notifiedReminders = {};
  var ui = { fType: "all", fProj: "all", q: "", type: "idea", editing: null, confirm: null, addingOption: null };

  function $(id) { return document.getElementById(id); }
  function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function pad(n) { return String(n).padStart(2, "0"); }
  function dk(d) { var x = new Date(d); return x.getFullYear() + "-" + pad(x.getMonth() + 1) + "-" + pad(x.getDate()); }
  function fromKey(k) { var p = k.split("-"); return new Date(+p[0], +p[1] - 1, +p[2]); }
  function localDateTimeValue(date) {
    return date.getFullYear() + "-" + pad(date.getMonth() + 1) + "-" + pad(date.getDate()) + "T" + pad(date.getHours()) + ":" + pad(date.getMinutes());
  }
  function newId() { return "e" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }
  function toast(msg) {
    var t = $("toast"); t.textContent = msg; t.hidden = false;
    clearTimeout(toast.h); toast.h = setTimeout(function () { t.hidden = true; }, 2800);
  }

  function renderThemeOptions() {
    var selected = document.documentElement.getAttribute("data-theme");
    $("themeOptions").innerHTML = THEMES.map(function (theme) {
      return '<button class="theme-choice" type="button" data-theme-choice="' + theme.id + '" aria-pressed="' +
      (selected === theme.id) + '"><span class="theme-swatch" style="background:' + (theme.swatch || theme.color) +
        '" aria-hidden="true"></span><span class="theme-choice-copy"><span class="theme-choice-name">' +
        theme.name + '</span><span class="theme-choice-hex">' + (theme.displayColor || theme.color) +
        '</span></span><span class="theme-choice-check" aria-hidden="true">' +
        (selected === theme.id ? "✓" : "") + "</span></button>";
    }).join("");
  }
  function applyTheme(themeId, persist) {
    if (themeId === "mocha") themeId = "blue";
    var theme = THEMES.find(function (item) { return item.id === themeId; });
    if (!theme) return;
    document.documentElement.setAttribute("data-theme", theme.id);
    renderThemeOptions();
    if (persist) {
      try { localStorage.setItem(THEME_KEY, theme.id); }
      catch (error) { toast("主題已套用，但無法儲存設定，請確認瀏覽器允許網站資料"); return; }
      toast("已套用" + theme.name + "主題");
    }
  }
  function loadTheme() {
    var savedTheme;
    try { savedTheme = localStorage.getItem(THEME_KEY); }
    catch (error) { toast("無法讀取主題設定，請確認瀏覽器允許網站資料"); return; }
    if (savedTheme) {
      applyTheme(savedTheme, false);
      if (savedTheme === "mocha") {
        try { localStorage.setItem(THEME_KEY, "blue"); }
        catch (error) { toast("主題已載入，但無法更新儲存的主題設定"); }
      }
    }
  }
  function openThemePicker() {
    dismissThemeGuide();
    $("reminderOverlay").hidden = true;
    renderThemeOptions();
    $("themeOverlay").hidden = false;
    document.documentElement.classList.add("theme-open");
  }
  function closeThemePicker() {
    $("themeOverlay").hidden = true;
    document.documentElement.classList.remove("theme-open");
  }
  function dismissThemeGuide() {
    document.querySelectorAll("[data-theme-guide]").forEach(function (guide) { guide.hidden = true; });
    try { localStorage.setItem(THEME_GUIDE_KEY, "true"); }
    catch (error) { }
  }
  function showThemeGuide() {
    var seen = false;
    try { seen = localStorage.getItem(THEME_GUIDE_KEY) === "true"; }
    catch (error) { }
    if (!seen) document.querySelectorAll("[data-theme-guide]").forEach(function (guide) { guide.hidden = false; });
  }
  function registerServiceWorker() {
    if (!("serviceWorker" in navigator)) return;
    if (location.protocol !== "https:" && location.hostname !== "localhost" && location.hostname !== "127.0.0.1") {
      console.info("PWA 離線功能需透過 HTTPS 或 localhost 開啟。");
      return;
    }
    navigator.serviceWorker.register("./sw.js")
      .then(function () { console.info("Just Note PWA Service Worker 已註冊。"); })
      .catch(function (error) { console.error("Just Note PWA Service Worker 註冊失敗。", error); });
  }

  /* ---------- 儲存 ---------- */
  function loadAll() {
    try { var raw = localStorage.getItem(KEY); entries = raw ? JSON.parse(raw) : []; if (!Array.isArray(entries)) entries = []; }
    catch (e) { entries = []; }
    try {
      var savedOptions = JSON.parse(localStorage.getItem(OPTION_KEY) || "{}");
      quickOptions.projects = Array.isArray(savedOptions.projects) ? savedOptions.projects.filter(function (x) { return typeof x === "string"; }) : [];
      quickOptions.tags = Array.isArray(savedOptions.tags) ? savedOptions.tags.filter(function (x) { return typeof x === "string"; }) : [];
    } catch (e) { quickOptions = { projects: [], tags: [] }; }
  }
  function saveQuickOptions() {
    try { localStorage.setItem(OPTION_KEY, JSON.stringify(quickOptions)); }
    catch (e) { toast("無法儲存選項，請確認瀏覽器允許網站資料"); }
  }
  function saveAll() {
    try { localStorage.setItem(KEY, JSON.stringify(entries)); return true; }
    catch (e) { toast("無法儲存：空間可能已滿，請減少圖片或刪除舊紀錄"); return false; }
  }
  function upsert(e) {
    var i = entries.findIndex(function (x) { return x.id === e.id; });
    var before = entries.slice();
    if (i >= 0) entries[i] = e; else entries.push(e);
    if (saveAll()) return true;
    entries = before;
    return false;
  }
  function remove(id) { entries = entries.filter(function (x) { return x.id !== id; }); saveAll(); }

  /* ---------- 畫面切換（用網址 # 讓手機返回鍵可用） ---------- */
  function route() {
    var h = location.hash || "";
    var m = h.match(/^#\/edit\/(.+)$/);
    var view = "splash";
    if (h === "#/list") view = "list";
    else if (h === "#/quick") view = "quick";
    else if (h === "#/new" || m) view = "edit";

    if (view === "edit") {
      var id = m ? decodeURIComponent(m[1]) : null;
      if (id && !entries.some(function (x) { return x.id === id; })) { location.replace("#/list"); return; }
      openEditor(id);
    }
    $("v-splash").hidden = view !== "splash";
    $("v-list").hidden = view !== "list";
    $("v-edit").hidden = view !== "edit";
    $("v-quick").hidden = view !== "quick";
    if (view === "list") renderList();
    if (view === "quick") openQuickNote();
    window.scrollTo(0, 0);
  }

  /* ---------- 創作日誌（新增與編輯） ---------- */
  function renderComposerTypes() {
    $("composerTypes").innerHTML = TYPES.map(function (t) {
      return '<button type="button" class="pill" data-type="' + t.id + '" aria-pressed="' + (ui.type === t.id) + '"><span class="dot" aria-hidden="true"></span>' + t.label + "</button>";
    }).join("");
  }
  function uniqueProjects() {
    return Array.from(new Set(quickOptions.projects.concat(entries.map(function (e) { return e.project; }).filter(Boolean)))).sort();
  }
  function uniqueTags() {
    var labels = TYPES.map(function (t) { return t.label; });
    var saved = entries.reduce(function (all, e) { return all.concat(e.tags || []); }, []);
    var custom = quickOptions.tags.concat(saved);
    return labels.concat(Array.from(new Set(custom.filter(function (tag) { return labels.indexOf(tag) < 0; }))).sort());
  }
  function fillQuickSelect(id, options, placeholder) {
    $(id).innerHTML = '<option value="">' + placeholder + "</option>" + options.map(function (x) {
      return '<option value="' + esc(x) + '">' + esc(x) + "</option>";
    }).join("");
  }
  function openQuickNote() {
    $("quickBody").value = "";
    $("quickDate").value = dk(new Date());
    syncReminderControl("quick", "");
    imageDrafts.quick = [];
    renderImagePreviews("quick");
    ui.type = "idea";
    fillQuickSelect("quickProject", uniqueProjects(), "選擇專案");
    fillQuickSelect("quickTag", uniqueTags(), "選擇標籤");
    ui.addingOption = null;
    resetQuickOptionField("project");
    resetQuickOptionField("tag");
    window.setTimeout(function () { $("quickBody").focus(); }, 0);
  }
  function startQuickOption(kind) {
    if (ui.addingOption && ui.addingOption !== kind) resetQuickOptionField(ui.addingOption);
    ui.addingOption = kind;
    var input = $(kind === "project" ? "quickProjectInput" : "quickTagInput");
    var select = $(kind === "project" ? "quickProject" : "quickTag");
    var button = document.querySelector('[data-add-option="' + kind + '"]');
    input.value = "";
    select.hidden = true;
    input.hidden = false;
    button.setAttribute("aria-label", "確認新增選項");
    button.innerHTML = '<svg aria-hidden="true"><use href="#i-check"/></svg>';
    input.focus();
  }
  function resetQuickOptionField(kind) {
    var input = $(kind === "project" ? "quickProjectInput" : "quickTagInput");
    var select = $(kind === "project" ? "quickProject" : "quickTag");
    var button = document.querySelector('[data-add-option="' + kind + '"]');
    input.value = "";
    input.hidden = true;
    select.hidden = false;
    button.setAttribute("aria-label", kind === "project" ? "新增專案選項" : "新增標籤選項");
    button.innerHTML = '<svg aria-hidden="true"><use href="#i-plus"/></svg>';
  }
  function finishQuickOption() {
    var kind = ui.addingOption;
    if (!kind) return;
    var isProject = kind === "project";
    var input = $(isProject ? "quickProjectInput" : "quickTagInput");
    var value = input.value.trim();
    if (!value) { toast("請輸入選項名稱"); input.focus(); return; }
    var select = $(isProject ? "quickProject" : "quickTag");
    var exists = Array.from(select.options).some(function (option) { return option.value === value; });
    if (!exists) select.add(new Option(value, value));
    select.value = value;
    var options = isProject ? quickOptions.projects : quickOptions.tags;
    if (options.indexOf(value) < 0) options.push(value);
    saveQuickOptions();
    resetQuickOptionField(kind);
    ui.addingOption = null;
  }
  function onSaveQuick() {
    var body = $("quickBody").value.trim();
    if (!body) { toast("先寫下想法再儲存"); $("quickBody").focus(); return; }
    var dateKey = $("quickDate").value || dk(new Date());
    var reminderAt = $("quickReminder").value;
    var created;
    if (dateKey === dk(new Date())) created = new Date().toISOString();
    else { var d = fromKey(dateKey); d.setHours(12, 0, 0, 0); created = d.toISOString(); }
    var saved = upsert({
      id: newId(),
      type: ui.type,
      title: body.split(/\r?\n/)[0].trim().slice(0, 40) || "隨手記",
      body: body,
      project: $("quickProject").value,
      tags: $("quickTag").value ? [$("quickTag").value] : [],
      minutes: 0,
      pinned: false,
      createdAt: created,
      images: imageDrafts.quick.slice(),
      reminderAt: reminderAt,
      reminderDone: false
    });
    if (!saved) return;
    toast("速記已加入創作總覽");
    location.hash = "#/list";
  }
  function openEditor(id) {
    var e = id ? entries.find(function (x) { return x.id === id; }) : null;
    ui.editing = id;
    imageDrafts.entry = e && Array.isArray(e.images) ? e.images.slice(0, 3) : [];
    if (e) ui.type = e.type;
    $("title").value = e ? e.title || "" : "";
    $("body").value = e ? e.body || "" : "";
    $("project").value = e ? e.project || "" : "";
    $("tags").value = e ? (e.tags || []).join(" ") : "";
    $("minutes").value = e && e.minutes ? e.minutes : "";
    $("date").value = e ? dk(e.createdAt) : dk(new Date());
    syncReminderControl("entry", e ? e.reminderAt || "" : "");
    $("editTitle").textContent = e ? "編輯紀錄" : "創作日誌";
    $("saveLabel").textContent = e ? "更新紀錄" : "儲存紀錄";
    renderImagePreviews("entry");
    renderComposerTypes();
  }
  function renderImagePreviews(kind) {
    var container = $(kind === "quick" ? "quickImagePreviews" : "entryImagePreviews");
    container.innerHTML = imageDrafts[kind].map(function (src, index) {
      return '<div class="image-preview"><img src="' + src + '" alt="已選圖片 ' + (index + 1) + '"><button class="image-remove" type="button" data-image-remove="' + kind + '" data-index="' + index + '" aria-label="移除圖片">×</button></div>';
    }).join("");
  }
  function readResizedImage(file) {
    return new Promise(function (resolve, reject) {
      var reader = new FileReader();
      reader.onerror = function () { reject(new Error("圖片讀取失敗")); };
      reader.onload = function () {
        var image = new Image();
        image.onerror = function () { reject(new Error("無法辨識這張圖片")); };
        image.onload = function () {
          try {
            var scale = Math.min(1, 1200 / Math.max(image.naturalWidth, image.naturalHeight));
            var canvas = document.createElement("canvas");
            canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
            canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
            var context = canvas.getContext("2d");
            if (!context) { reject(new Error("無法處理這張圖片")); return; }
            context.drawImage(image, 0, 0, canvas.width, canvas.height);
            resolve(canvas.toDataURL("image/jpeg", 0.76));
          } catch (error) { reject(new Error("圖片處理失敗")); }
        };
        image.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
  }
  async function addImages(kind, files) {
    var drafts = imageDrafts[kind];
    var remaining = 3 - drafts.length;
    if (remaining <= 0) { toast("每筆紀錄最多加入 3 張圖片"); return; }
    var selected = Array.from(files);
    if (selected.length > remaining) toast("每筆紀錄最多加入 3 張圖片，已略過超出的檔案");
    for (var i = 0; i < selected.length && i < remaining; i++) {
      var file = selected[i];
      if (!file.type || file.type.indexOf("image/") !== 0) { toast("請選擇圖片檔案"); continue; }
      if (file.size > 12 * 1024 * 1024) { toast("圖片不可大於 12 MB"); continue; }
      try { drafts.push(await readResizedImage(file)); }
      catch (error) { toast(error.message); }
    }
    renderImagePreviews(kind);
  }
  function parseTags(s) {
    var out = [];
    s.split(/[\s,，、#]+/).forEach(function (x) { if (x && out.indexOf(x) < 0 && out.length < 8) out.push(x); });
    return out;
  }
  function onSave() {
    var body = $("body").value.trim();
    var title = $("title").value.trim();
    if (!body && !title) { toast("先寫點內容再儲存"); $("body").focus(); return; }
    var dateKey = $("date").value || dk(new Date());
    var reminderAt = $("entryReminder").value;
    var old = ui.editing ? entries.find(function (x) { return x.id === ui.editing; }) : null;
    var created;
    if (old && dk(old.createdAt) === dateKey) created = old.createdAt;
    else if (dateKey === dk(new Date())) created = new Date().toISOString();
    else { var d = fromKey(dateKey); d.setHours(12, 0, 0, 0); created = d.toISOString(); }
    var mins = parseInt($("minutes").value, 10);
    var e = {
      id: old ? old.id : newId(),
      type: ui.type,
      title: title,
      body: body,
      project: $("project").value.trim(),
      tags: parseTags($("tags").value),
      minutes: isNaN(mins) || mins < 0 ? 0 : Math.min(mins, 1440),
      pinned: old ? !!old.pinned : false,
      createdAt: created,
      images: imageDrafts.entry.slice(),
      reminderAt: reminderAt,
      reminderDone: !!(old && old.reminderAt === reminderAt && old.reminderDone)
    };
    if (old && old.sample) e.sample = true;
    if (!upsert(e)) return;
    toast(old ? "已更新" : "已記下");
    location.hash = "#/list";
  }

  /* ---------- 創作總覽 ---------- */
  function projects() {
    var m = {};
    entries.forEach(function (e) { if (e.project) m[e.project] = (m[e.project] || 0) + 1; });
    return m;
  }
  function visible() {
    var q = ui.q.trim().toLowerCase();
    return entries.filter(function (e) {
      if (ui.fType !== "all" && e.type !== ui.fType) return false;
      if (ui.fProj !== "all" && e.project !== ui.fProj) return false;
      if (q) {
        var hay = ((e.title || "") + " " + (e.body || "") + " " + (e.project || "") + " " + (e.tags || []).join(" ")).toLowerCase();
        if (hay.indexOf(q) < 0) return false;
      }
      return true;
    });
  }
  function renderFilters() {
    var cnt = {};
    entries.forEach(function (e) { cnt[e.type] = (cnt[e.type] || 0) + 1; });
    var h = '<button type="button" class="chip" data-ft="all" aria-pressed="' + (ui.fType === "all") + '">全部 ' + entries.length + "</button>";
    TYPES.forEach(function (t) {
      h += '<button type="button" class="chip" data-ft="' + t.id + '" aria-pressed="' + (ui.fType === t.id) + '">' + t.label + " " + (cnt[t.id] || 0) + "</button>";
    });
    $("typeFilter").innerHTML = h;

    var p = projects(), names = Object.keys(p).sort();
    if (ui.fProj !== "all" && names.indexOf(ui.fProj) < 0) ui.fProj = "all";
    $("projLine").hidden = names.length === 0;
    var ph = '<button type="button" class="chip" data-fp="" aria-pressed="' + (ui.fProj === "all") + '">全部</button>';
    names.forEach(function (n) {
      ph += '<button type="button" class="chip" data-fp="' + esc(n) + '" aria-pressed="' + (ui.fProj === n) + '">' + esc(n) + " " + p[n] + "</button>";
    });
    $("projFilter").innerHTML = ph;
    $("projectList").innerHTML = names.map(function (n) { return '<option value="' + esc(n) + '">'; }).join("");
  }
  function syncReminderControl(kind, value) {
    var input = $(kind === "quick" ? "quickReminder" : "entryReminder");
    var toggle = document.querySelector('[data-reminder-toggle="' + kind + '"]');
    var clear = document.querySelector('[data-reminder-clear="' + kind + '"]');
    input.value = value || "";
    input.hidden = !value;
    clear.hidden = !value;
    toggle.querySelector("span").textContent = value ? "提醒已設定" : "設定提醒";
  }
  function allReminders() {
    return entries.filter(function (e) { return e.reminderAt; }).sort(function (a, b) {
      return new Date(a.reminderAt) - new Date(b.reminderAt);
    });
  }
  function updateBellCounts() {
    var count = allReminders().filter(function (e) { return !e.reminderDone; }).length;
    document.querySelectorAll(".bell-count").forEach(function (badge) {
      badge.hidden = count === 0;
      badge.textContent = count > 99 ? "99+" : String(count);
    });
  }
  function renderReminders() {
    var list = $("reminderList");
    var reminders = allReminders();
    if (!reminders.length) {
      list.innerHTML = '<div class="reminder-empty">目前沒有提醒。可在紀錄日期旁設定提醒時間。</div>';
      return;
    }
    list.innerHTML = reminders.map(function (e) {
      var d = new Date(e.reminderAt);
      var when = isNaN(d.getTime()) ? "時間未設定" : d.toLocaleString("zh-TW", { year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false });
      var title = esc(e.title || (e.body || "隨手記").split(/\r?\n/)[0] || "未命名紀錄");
      var done = !!e.reminderDone;
      return '<article class="reminder-item' + (done ? " is-done" : "") + '">' +
        '<div><p class="reminder-title">' + title + '</p><span class="reminder-when">' + esc(when) + (e.project ? " · " + esc(e.project) : "") + '</span></div>' +
        '<span class="reminder-status">' + (done ? "已完成" : (d.getTime() <= Date.now() ? "時間到了" : "待完成")) + "</span>" +
        '<div class="reminder-actions"><button class="reminder-action" type="button" data-reminder-action="open" data-id="' + esc(e.id) + '">查看紀錄</button>' +
        '<button class="reminder-action done" type="button" data-reminder-action="toggle" data-id="' + esc(e.id) + '">' + (done ? "恢復提醒" : "標記完成") + "</button></div></article>";
    }).join("");
  }
  function checkDueReminders() {
    var now = Date.now();
    allReminders().forEach(function (e) {
      var key = e.id + ":" + e.reminderAt;
      if (!e.reminderDone && new Date(e.reminderAt).getTime() <= now && !notifiedReminders[key]) {
        notifiedReminders[key] = true;
        toast("提醒時間到了：" + (e.title || "隨手記"));
      }
    });
    updateBellCounts();
    if (!$("reminderOverlay").hidden) renderReminders();
  }
  function dayParts(k) {
    var d = fromKey(k), now = new Date(); now.setHours(0, 0, 0, 0);
    var diff = Math.round((now - d) / 86400000);
    var base = (d.getFullYear() === now.getFullYear() ? "" : d.getFullYear() + "年") + (d.getMonth() + 1) + "月" + d.getDate() + "日 週" + WEEK[d.getDay()];
    if (diff === 0) return { main: "今天", rest: "· " + base };
    if (diff === 1) return { main: "昨天", rest: "· " + base };
    return { main: base, rest: "" };
  }
  function entryHtml(e) {
    var t = TYPE_BY[e.type] || TYPES[0];
    var d = new Date(e.createdAt);
    var meta = [];
    if (e.project) meta.push(esc(e.project));
    if (e.tags && e.tags.length) meta.push(e.tags.map(function (g) { return "#" + esc(g); }).join(" "));
    if (e.minutes) meta.push(e.minutes + " 分鐘");
    meta.push(pad(d.getHours()) + ":" + pad(d.getMinutes()));
    if (e.sample) meta.push("範例");
    var acts = ui.confirm === e.id
      ? '<button class="act danger" data-act="del-yes" data-id="' + e.id + '">確定刪除</button><button class="act" data-act="del-no" data-id="' + e.id + '">保留</button>'
      : '<button class="act edit" data-act="edit" data-id="' + e.id + '">編輯</button>' +
        '<button class="act" data-act="pin" data-id="' + e.id + '">' + (e.pinned ? "取消置頂" : "置頂") + "</button>" +
        '<button class="act danger" data-act="del" data-id="' + e.id + '">刪除</button>';
    return '<article class="entry' + (e.pinned ? " pinned" : "") + '">' +
      '<div class="e-head"><span class="tag" style="--tb:' + t.tb + ";--tf:" + t.tf + '">' + t.label + "</span>" +
      (e.title ? '<h3 class="e-title">' + esc(e.title) + "</h3>" : "") + "</div>" +
      (e.body ? '<p class="e-body">' + esc(e.body) + "</p>" : "") +
      (e.images && e.images.length ? '<div class="entry-images">' + e.images.map(function (src, index) { return '<img src="' + src + '" alt="紀錄圖片 ' + (index + 1) + '">'; }).join("") + "</div>" : "") +
      '<div class="e-meta">' + meta.map(function (m, i) { return (i ? '<span class="sep"></span>' : "") + "<span>" + m + "</span>"; }).join("") + "</div>" +
      '<div class="e-act">' + acts + "</div></article>";
  }
  function renderFeed() {
    var list = visible().sort(function (a, b) { return a.createdAt < b.createdAt ? 1 : -1; });
    var feed = $("feed");
    if (!entries.length) {
      feed.innerHTML = '<div class="empty"><p>還沒有紀錄。點下方的「新增紀錄」，寫下第一筆靈感或進度。</p><button class="chip" id="loadSample" type="button">先看看範例紀錄</button></div>';
      return;
    }
    if (!list.length) { feed.innerHTML = '<div class="empty"><p>沒有符合條件的紀錄。換個類型、專案或關鍵字試試。</p></div>'; return; }
    var pinned = list.filter(function (e) { return e.pinned; });
    var rest = list.filter(function (e) { return !e.pinned; });
    var html = "";
    if (pinned.length) html += '<div class="group"><span class="g-main strong">置頂</span><span class="g-right">' + pinned.length + " 則</span></div>" + pinned.map(entryHtml).join("");
    var groups = [], idx = {};
    rest.forEach(function (e) {
      var k = dk(e.createdAt);
      if (!(k in idx)) { idx[k] = groups.length; groups.push({ k: k, items: [] }); }
      groups[idx[k]].items.push(e);
    });
    groups.forEach(function (g) {
      var p = dayParts(g.k);
      var mins = g.items.reduce(function (s, e) { return s + (e.minutes || 0); }, 0);
      html += '<div class="group"><span><span class="g-main">' + p.main + "</span>" + (p.rest ? '<span class="g-rest">' + p.rest + "</span>" : "") + "</span>" +
        '<span class="g-right">' + g.items.length + " 則" + (mins ? '<span class="sep"></span>' + mins + " 分" : "") + "</span></div>" + g.items.map(entryHtml).join("");
    });
    feed.innerHTML = html;
  }
  function renderList() {
    renderFilters(); renderFeed();
    $("clearSample").hidden = !entries.some(function (e) { return e.sample; });
    updateBellCounts();
  }

  /* ---------- 範例資料 ---------- */
  function loadSamples() {
    function ago(days, h, m) { var d = new Date(); d.setDate(d.getDate() - days); d.setHours(h, m, 0, 0); return d.toISOString(); }
    [
      { type: "idea", title: "副歌改成只留鼓與人聲", body: "第二段副歌拿掉吉他，只留鼓和疊好的和聲，應該會更有呼吸感。回頭試試把和聲錄成三層。", project: "第二張專輯", tags: ["編曲", "副歌"], minutes: 0, pinned: true, createdAt: ago(0, 9, 12) },
      { type: "progress", title: "完成《夜班公車》人聲錄音", body: "錄了四軌主唱，第三軌的情緒最好。下週要整理 comp，再決定要不要補一段氣音。", project: "第二張專輯", tags: ["錄音"], minutes: 90, createdAt: ago(1, 21, 40) },
      { type: "reflect", title: "", body: "先寫完一整段再回頭修，比邊寫邊改順得多。卡住的時候先離開電腦十分鐘有用。", project: "", tags: ["工作方式"], minutes: 0, createdAt: ago(2, 23, 5) },
      { type: "material", title: "海邊的環境錄音", body: "在淡水河口錄了二十分鐘浪聲和遠處的船笛，可以當作〈離岸〉的前奏底噪。", project: "第二張專輯", tags: ["採樣"], minutes: 30, createdAt: ago(4, 17, 25) },
      { type: "progress", title: "封面插畫草稿", body: "畫了三版構圖，傾向第二版：只有一扇亮著的窗。明天上色。", project: "專輯視覺", tags: ["插畫"], minutes: 120, createdAt: ago(5, 14, 0) }
    ].forEach(function (e) { e.id = newId(); e.sample = true; entries.push(e); });
    saveAll(); renderList(); toast("已載入範例，可從頁尾移除");
  }

  /* ---------- 事件 ---------- */
  document.addEventListener("click", function (ev) {
    var b = ev.target.closest("button");
    if (ui.addingOption && !ev.target.closest("#quick" + (ui.addingOption === "project" ? "Project" : "Tag") + "Input") &&
        !ev.target.closest('[data-add-option="' + ui.addingOption + '"]') &&
        !ev.target.closest("#" + (ui.addingOption === "project" ? "quickProject" : "quickTag"))) {
      resetQuickOptionField(ui.addingOption);
      ui.addingOption = null;
    }
    if (!b) return;
    if (b.hasAttribute("data-open-theme")) { openThemePicker(); return; }
    if (b.hasAttribute("data-dismiss-theme-guide")) { dismissThemeGuide(); return; }
    if (b.id === "closeTheme") { closeThemePicker(); return; }
    if (b.dataset.themeChoice) {
      applyTheme(b.dataset.themeChoice, true);
      closeThemePicker();
      return;
    }
    if (b.hasAttribute("data-open-reminders")) {
      renderReminders();
      $("reminderOverlay").hidden = false;
      return;
    }
    if (b.id === "closeReminders") { $("reminderOverlay").hidden = true; return; }
    if (b.dataset.reminderToggle) {
      var kind = b.dataset.reminderToggle;
      var reminderInput = $(kind === "quick" ? "quickReminder" : "entryReminder");
      if (reminderInput.hidden) {
        var initial = new Date(Date.now() + 60 * 60 * 1000);
        initial.setMinutes(Math.ceil(initial.getMinutes() / 5) * 5, 0, 0);
        syncReminderControl(kind, localDateTimeValue(initial));
        reminderInput.focus();
        if (reminderInput.showPicker) {
          try { reminderInput.showPicker(); } catch (error) { reminderInput.focus(); }
        }
      } else reminderInput.focus();
      return;
    }
    if (b.dataset.reminderClear) {
      syncReminderControl(b.dataset.reminderClear, "");
      return;
    }
    if (b.dataset.reminderAction) {
      var reminder = entries.find(function (x) { return x.id === b.dataset.id; });
      if (!reminder) return;
      if (b.dataset.reminderAction === "toggle") {
        reminder.reminderDone = !reminder.reminderDone;
        saveAll();
        renderReminders();
        updateBellCounts();
      } else if (b.dataset.reminderAction === "open") {
        $("reminderOverlay").hidden = true;
        location.hash = "#/edit/" + encodeURIComponent(reminder.id);
      }
      return;
    }
    if (b.dataset.imageRemove) {
      imageDrafts[b.dataset.imageRemove].splice(Number(b.dataset.index), 1);
      renderImagePreviews(b.dataset.imageRemove);
      return;
    }
    if (b.dataset.type) {
      ui.type = b.dataset.type;
      renderComposerTypes();
      return;
    }
    if (b.dataset.ft) { ui.fType = b.dataset.ft; renderList(); return; }
    if (b.dataset.fp !== undefined && b.closest("#projFilter")) { ui.fProj = b.dataset.fp === "" ? "all" : b.dataset.fp; renderList(); return; }
    var act = b.dataset.act, id = b.dataset.id;
    if (act === "edit") { location.hash = "#/edit/" + encodeURIComponent(id); }
    else if (act === "pin") {
      var e = entries.find(function (x) { return x.id === id; });
      if (e) { e.pinned = !e.pinned; saveAll(); renderList(); }
    }
    else if (act === "del") { ui.confirm = id; renderFeed(); }
    else if (act === "del-no") { ui.confirm = null; renderFeed(); }
    else if (act === "del-yes") { ui.confirm = null; remove(id); renderList(); toast("已刪除"); }
    else if (b.id === "loadSample") loadSamples();
    else if (b.id === "clearSample") {
      entries = entries.filter(function (x) { return !x.sample; }); saveAll(); renderList(); toast("已移除範例紀錄");
    }
    else if (b.id === "startBtn") location.hash = "#/list";
    else if (b.id === "quickStartBtn") location.hash = "#/quick";
    else if (b.id === "quickBackBtn") location.hash = "#/";
    else if (b.dataset.addOption && ui.addingOption === b.dataset.addOption) finishQuickOption();
    else if (b.dataset.addOption) startQuickOption(b.dataset.addOption);
    else if (b.id === "quickSaveBtn") onSaveQuick();
    else if (b.id === "addBtn") location.hash = "#/new";
    else if (b.id === "calBtn") {
      var di = $("date");
      try { if (di.showPicker) di.showPicker(); else di.focus(); } catch (err) { di.focus(); }
    }
    else if (b.id === "quickCalBtn") {
      var qi = $("quickDate");
      try { if (qi.showPicker) qi.showPicker(); else qi.focus(); } catch (err) { qi.focus(); }
    }
    else if (b.id === "saveBtn") onSave();
    else if (b.id === "cancelBtn") location.hash = "#/list";
    else if (b.id === "dateBtn") { var di = $("date"); if (di.showPicker) { try { di.showPicker(); } catch (err) { di.focus(); } } else di.focus(); }
  });
  $("q").addEventListener("input", function (e) { ui.q = e.target.value; renderFeed(); });
  $("quickImages").addEventListener("change", function (e) { addImages("quick", e.target.files); e.target.value = ""; });
  $("entryImages").addEventListener("change", function (e) { addImages("entry", e.target.files); e.target.value = ""; });
  $("reminderOverlay").addEventListener("click", function (e) { if (e.target === $("reminderOverlay")) $("reminderOverlay").hidden = true; });
  $("themeOverlay").addEventListener("click", function (e) { if (e.target === $("themeOverlay")) closeThemePicker(); });
  ["touchmove", "wheel"].forEach(function (eventName) {
    $("themeOverlay").addEventListener(eventName, function (e) {
      if (!e.target.closest(".theme-panel")) e.preventDefault();
    }, { passive: false });
  });
  document.addEventListener("keydown", function (e) {
    if (e.key !== "Escape") return;
    if (!$("themeOverlay").hidden) closeThemePicker();
    else if (!$("reminderOverlay").hidden) $("reminderOverlay").hidden = true;
  });
  ["quickProjectInput", "quickTagInput"].forEach(function (id) {
    $(id).addEventListener("keydown", function (e) {
      if (e.key === "Enter") { e.preventDefault(); finishQuickOption(); }
      else if (e.key === "Escape") {
        var kind = id === "quickProjectInput" ? "project" : "tag";
        ui.addingOption = null;
        resetQuickOptionField(kind);
      }
    });
  });
  $("body").addEventListener("keydown", function (e) { if ((e.ctrlKey || e.metaKey) && e.key === "Enter") onSave(); });
  $("title").addEventListener("keydown", function (e) { if (e.key === "Enter") { e.preventDefault(); $("body").focus(); } });
  window.addEventListener("hashchange", route);

  /* ---------- 啟動 ---------- */
  loadAll();
  loadTheme();
  showThemeGuide();
  registerServiceWorker();
  renderComposerTypes();
  route();
  checkDueReminders();
  window.setInterval(checkDueReminders, 15000);
})();
