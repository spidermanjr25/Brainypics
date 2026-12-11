/**
 * Brainy Pics guest photos – Cloud list (Google Apps Script web app), PhotoboothPro 0.17.1.
 *
 * What it does: the guest page on GitHub Pages asks this script which files belong to a session (or to the
 * whole event, when the event gallery is on). The script checks the secret code in the link first – the
 * same code the booth puts in its QR – and only then lists the files. It never shows the Drive folder link.
 *
 * Set-up (once; step by step in the brainypics README):
 *   1. Project Settings (gear) > Script properties > KEY = the key from the booth (Settings > Guest QR > Copy key).
 *   2. Deploy > New deployment > Web app > Execute as: Me > Who has access: Anyone > Deploy > allow access.
 *   3. Copy the Web app URL into the booth (Cloud list link) and into config.json of the brainypics repo.
 *
 * Reads only: the folder BrainyPics_web (events.json + theme pictures) and the event photo folders named in
 * events.json. Never changes, moves or deletes anything in Drive.
 */
var WEB_FOLDER = "BrainyPics_web";      // must match the booth's Web folder name
var LIST_CACHE_S = 15;                   // file lists are cached this long (many phones, one Drive read)
var EVENTS_CACHE_S = 30;

function doGet(e) {
  var p = (e && e.parameter) || {};
  var out;
  try {
    out = handle_(p);
  } catch (err) {
    out = {status: 500, error: "server", message: String(err && err.message || err)};
  }
  var text = JSON.stringify(out);
  if (p.cb && /^[A-Za-z0-9_]{1,64}$/.test(p.cb)) {          // JSONP fallback for old browsers
    return ContentService.createTextOutput(p.cb + "(" + text + ");").setMimeType(ContentService.MimeType.JAVASCRIPT);
  }
  return ContentService.createTextOutput(text).setMimeType(ContentService.MimeType.JSON);
}

function handle_(p) {
  var key = keyBytes_();
  var a = String(p.a || ""), eid = String(p.e || ""), k = String(p.k || "");
  if (!/^[0-9a-f]{8}$/.test(eid)) return {status: 404, error: "unknown"};
  if (a === "check") return check_(key, eid, k);
  if (!key) return {status: 503, error: "no_key"};
  var events = events_();
  var ev = events && events.events ? events.events[eid] : null;
  if (!ev) return {status: 404, error: "unknown"};
  var withPictures = p.look === "1";
  if (a === "s") {
    var n = parseInt(p.n, 10);
    if (!(n >= 0) || !same_(k, sessionCode(key, eid, n))) return {status: 403, error: "denied"};
    var files = listEvent_(ev);
    var data = {status: 200, look: look_(ev, withPictures), gallery: !!ev.gallery};
    if (ev.gallery) data.galleryKey = galleryCode(key, eid);
    data.session = sessionJson_(n, files[n] || []);
    return data;
  }
  if (a === "g") {
    if (!same_(k, galleryCode(key, eid))) return {status: 403, error: "denied"};
    if (!ev.gallery) return {status: 403, error: "gallery_off", look: look_(ev, withPictures)};
    var all = listEvent_(ev);
    var nums = Object.keys(all).map(Number).sort(function (x, y) { return y - x; });
    return {status: 200, look: look_(ev, withPictures), gallery: true,
            sessions: nums.map(function (m) { return sessionJson_(m, all[m]); })};
  }
  return {status: 404, error: "unknown"};
}

// ---- the booth's 'Test cloud' ------------------------------------------------------------
function check_(key, eid, k) {
  var r = {status: 200, version: "0.17.1", key: false, web: false, event: false, folder: false, files: 0};
  if (!key || !same_(k, code_(key, "c:" + eid))) return r;
  r.key = true;
  var web = webFolder_();
  if (!web) return r;
  r.web = true;
  var events = events_(true);
  var ev = events && events.events ? events.events[eid] : null;
  if (!ev) return r;
  r.event = true;
  var folder = eventFolder_(ev, true);
  if (!folder) return r;
  r.folder = true;
  try {
    var acc = folder.getSharingAccess();
    r.shared = acc === DriveApp.Access.ANYONE_WITH_LINK || acc === DriveApp.Access.ANYONE;
  } catch (err) { r.shared = null; }
  var files = listEvent_(ev, true);
  Object.keys(files).forEach(function (n) { r.files += files[n].length; });
  return r;
}

// ---- secret codes (same as pbooth/guestlinks.py) ---------------------------------------------
function keyBytes_() {
  var hex = PropertiesService.getScriptProperties().getProperty("KEY") || "";
  hex = hex.replace(/[^0-9a-fA-F]/g, "");
  if (hex.length < 32) return null;
  var out = [];
  for (var i = 0; i + 1 < hex.length; i += 2) {
    var v = parseInt(hex.substr(i, 2), 16);
    out.push(v > 127 ? v - 256 : v);                 // Apps Script byte arrays are signed
  }
  return out;
}

function base32_(bytes) {
  var abc = "abcdefghijklmnopqrstuvwxyz234567", bits = 0, val = 0, out = "";
  for (var i = 0; i < bytes.length; i++) {
    val = (val << 8) | (bytes[i] & 255); bits += 8;
    while (bits >= 5) { out += abc[(val >>> (bits - 5)) & 31]; bits -= 5; }
  }
  if (bits > 0) out += abc[(val << (5 - bits)) & 31];
  return out;
}

function code_(key, text) {
  var sig = Utilities.computeHmacSha256Signature(Utilities.newBlob(text).getBytes(), key);
  return base32_(sig.slice(0, 7)).substr(0, 10);
}
function sessionCode(key, eid, n) { return code_(key, "s:" + eid + ":" + n); }
function galleryCode(key, eid) { return code_(key, "g:" + eid); }

function same_(a, b) {
  a = String(a || ""); b = String(b || "");
  if (!a || !b || a.length !== b.length) return false;
  var d = 0;
  for (var i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

// ---- Drive (read only) ---------------------------------------------------------------------
function webFolder_() {
  var cache = CacheService.getScriptCache(), id = cache.get("web_id");
  if (id) { try { return DriveApp.getFolderById(id); } catch (err) {} }
  var it = DriveApp.getFoldersByName(WEB_FOLDER);
  while (it.hasNext()) {
    var f = it.next();
    if (!f.isTrashed()) { cache.put("web_id", f.getId(), 21600); return f; }
  }
  return null;
}

function events_(fresh) {
  var cache = CacheService.getScriptCache();
  if (!fresh) {
    var c = cache.get("events");
    if (c) return JSON.parse(c);
  }
  var web = webFolder_();
  if (!web) return null;
  var it = web.getFilesByName("events.json");
  if (!it.hasNext()) return null;
  var text = it.next().getBlob().getDataAsString("UTF-8");
  try { cache.put("events", text, EVENTS_CACHE_S); } catch (err) {}
  return JSON.parse(text);
}

function eventFolder_(ev, fresh) {
  var cache = CacheService.getScriptCache(), ck = "folder_" + (ev.path || []).join("/");
  if (!fresh) {
    var id = cache.get(ck);
    if (id) { try { return DriveApp.getFolderById(id); } catch (err) {} }
  }
  var web = webFolder_();
  if (!web) return null;
  var parents = web.getParents();
  if (!parents.hasNext()) return null;
  var f = parents.next();
  var path = ev.path || [];
  for (var i = 0; i < path.length; i++) {
    var it = f.getFoldersByName(path[i]), next = null;
    while (it.hasNext()) { var c = it.next(); if (!c.isTrashed()) { next = c; break; } }
    if (!next) return null;
    f = next;
  }
  cache.put(ck, f.getId(), 21600);
  return f;
}

// file name rules = pbooth/guestlinks.classify: <prefix>_<number>_<letters>.<ext>; WW / TT = template,
// VID .mp4 = video, GIF never, other letters = photo (.jpg/.jpeg/.png); '.partial' files are never shown
function classify_(prefix, name) {
  var esc = prefix.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  var m = new RegExp("^" + esc + "_(\\d{4,})_([A-Za-z]+)\\.[A-Za-z0-9]+$").exec(name);
  if (!m) return null;
  var n = parseInt(m[1], 10), tag = m[2].toUpperCase(), low = name.toLowerCase();
  if ((tag === "WW" || tag === "TT") && /\.(jpg|jpeg)$/.test(low)) return {n: n, kind: "template", tag: tag};
  if (tag === "VID" && /\.mp4$/.test(low)) return {n: n, kind: "video", tag: tag};
  if (tag === "GIF") return null;
  if (/\.(jpg|jpeg|png)$/.test(low) && low.indexOf(".partial") < 0) return {n: n, kind: "photo", tag: tag};
  return null;
}

function listEvent_(ev, fresh) {
  var folder = eventFolder_(ev, fresh);
  if (!folder) return {};
  var cache = CacheService.getScriptCache(), ck = "list_" + folder.getId();
  var rows = null;
  if (!fresh) { var c = cache.get(ck); if (c) rows = JSON.parse(c); }
  if (!rows) {
    rows = [];
    var it = folder.getFiles();
    while (it.hasNext()) {
      var f = it.next();
      var name = f.getName();
      if (!classify_(ev.prefix || "", name) || f.isTrashed()) continue;
      rows.push([name, f.getId(), f.getSize(), Math.round(f.getDateCreated().getTime() / 1000)]);
    }
    try { cache.put(ck, JSON.stringify(rows), LIST_CACHE_S); } catch (err) {}
  }
  var out = {}, order = {template: 0, photo: 1, video: 2};
  rows.forEach(function (r) {
    var c = classify_(ev.prefix || "", r[0]);
    if (!c) return;
    (out[c.n] = out[c.n] || []).push({name: r[0], id: r[1], size: r[2], time: r[3], kind: c.kind, tag: c.tag});
  });
  Object.keys(out).forEach(function (n) {
    out[n].sort(function (x, y) {
      return (order[x.kind] - order[y.kind]) || (x.tag.length - y.tag.length) || (x.tag < y.tag ? -1 : x.tag > y.tag ? 1 : 0);
    });
  });
  return out;
}

function label_(it) {
  if (it.kind === "template") return "Template";
  if (it.kind === "video") return "Video";
  return "Photo " + it.tag;
}

function sessionJson_(n, items) {
  var tpl = null;
  items.forEach(function (it) { if (!tpl && it.kind === "template") tpl = it; });
  var thumb = function (id, w) { return "https://drive.google.com/thumbnail?id=" + id + "&sz=w" + w; };
  var when = 0;
  items.forEach(function (it) { when = Math.max(when, it.time); });
  return {
    n: n, number: ("000" + n).slice(-Math.max(4, String(n).length)), time: tpl ? tpl.time : when,
    items: items.map(function (it) {
      var d = {name: it.name, id: it.id, kind: it.kind, label: label_(it), n: n, size: it.size,
               dl: "https://drive.google.com/uc?export=download&id=" + it.id};
      if (it.kind === "video") {
        d.thumb = tpl ? thumb(tpl.id, 640) : "";
        d.embed = "https://drive.google.com/file/d/" + it.id + "/preview";
        d.url = d.dl;
        d.ratio = 0.75;
      } else {
        d.thumb = thumb(it.id, 640);
        d.view = thumb(it.id, 2048);
        d.url = d.view;
      }
      return d;
    })
  };
}

function look_(ev, withPictures) {
  var look = {title: ev.title || "", date: ev.date || "", accent: ev.accent || ""};
  if (!withPictures) return look;
  look.pictures = [];
  var web = webFolder_();
  var theme = null;
  if (web) { var it = web.getFoldersByName("theme"); if (it.hasNext()) theme = it.next(); }
  (ev.pictures || []).forEach(function (pc) {
    if (!theme) return;
    var fi = theme.getFilesByName(pc[0]);
    if (!fi.hasNext()) return;
    var blob = fi.next().getBlob();
    look.pictures.push({url: "data:" + blob.getContentType() + ";base64," + Utilities.base64Encode(blob.getBytes()),
                        place: pc[1]});
  });
  return look;
}
