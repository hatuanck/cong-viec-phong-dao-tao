/*
 * LÕI NGHIỆP VỤ - App Quản lý công việc Phòng Đào tạo
 * Dùng chung cho: (1) bản web ở chế độ dùng thử (lưu trên máy) và
 *                 (2) máy chủ Google Apps Script (lưu trên Google Sheet).
 * Không sửa riêng một nơi: sửa ở đây rồi chép sang apps-script/core.gs.
 */
var PDT = (function () {
  'use strict';
  var VERSION = '1.23.0';

  /* ---------- Cấu trúc dữ liệu (mỗi bảng = một trang tính) ---------- */
  var SCHEMA = {
    Users: {
      fields: ['id', 'username', 'passHash', 'salt', 'name', 'role', 'team', 'title', 'birthday', 'phone', 'email', 'active', 'mustChange', 'sort', 'createdAt', 'badge', 'pending', 'zaloId'],
      num: ['sort'], bool: ['active', 'mustChange', 'pending'], json: []
    },
    Tasks: {
      fields: ['id', 'code', 'title', 'desc', 'assigneeId', 'collaborators', 'creatorId', 'team', 'priority', 'category', 'status', 'progress', 'startDate', 'dueDate', 'doneDate', 'submittedAt', 'approvedBy', 'score', 'planItem', 'evidence', 'createdAt', 'updatedAt', 'attachments', 'giverId', 'handlers', 'pendingApprover', 'directorIds', 'ccIds', 'watcherIds', 'parentId', 'innerDue'],
      num: ['progress', 'score'], bool: [], json: ['collaborators', 'evidence', 'attachments', 'handlers', 'directorIds', 'ccIds', 'watcherIds']
    },
    Logs: { fields: ['id', 'taskId', 'userId', 'kind', 'text', 'at', 'meta'], num: [], bool: [], json: ['meta'] },
    Notes: {
      fields: ['id', 'userId', 'kind', 'title', 'date', 'lunar', 'yearly', 'remindDays', 'createdAt'],
      num: ['remindDays'], bool: ['lunar', 'yearly'], json: []
    },
    Plans: {
      fields: ['id', 'kind', 'year', 'month', 'status', 'goal', 'items', 'createdBy', 'updatedAt'],
      num: [], bool: [], json: ['items']
    },
    Notifs: { fields: ['id', 'userId', 'text', 'taskId', 'read', 'at', 'kind'], num: [], bool: ['read'], json: [] },
    Devices: { fields: ['id', 'userId', 'token', 'ua', 'at'], num: [], bool: [], json: [] },
    Settings: { fields: ['id', 'value'], num: [], bool: [], json: ['value'] }
  };

  var ROLES = { lanh_dao: 'Lãnh đạo Phòng', to_truong: 'Tổ trưởng', to_pho: 'Tổ phó', chuyen_vien: 'Chuyên viên' };
  var TEAMS = {
    to1: 'Tổ Quản lý chương trình và Đào tạo từ xa',
    to2: 'Tổ Quản lý kế hoạch và Hợp tác doanh nghiệp'
  };
  var STATUS = {
    de_xuat: 'Đề xuất', chua: 'Chưa bắt đầu', dang: 'Đang làm', cho_duyet: 'Chờ duyệt',
    xong: 'Hoàn thành', huy: 'Đã hủy', qua_han: 'Quá hạn'
  };
  var PRIORITY = { thuong: 'Thường', cao: 'Cao', khan: 'Khẩn cấp' };

  var DEFAULT_SETTINGS = {
    tenPhong: 'Phòng Đào tạo',
    categories: ['Kế hoạch, thời khóa biểu', 'CTĐT và chuẩn đầu ra', 'Giáo vụ', 'Văn bằng, chứng chỉ', 'Kiểm định, tự đánh giá',
      'Hợp tác doanh nghiệp, thực tập', 'Sau đại học', 'Đào tạo từ xa', 'Văn bản, báo cáo', 'Khác'],
    truMoiNgayTre: 2,   // điểm trừ cho mỗi ngày nộp trễ hạn
    truToiDa: 30,       // trừ tối đa cho một việc trễ
    truQuaHan: 5,       // điểm trừ cho mỗi việc đang quá hạn trong kỳ đánh giá
    matKhauMacDinh: '1111',
    zaloSang: true,     // nhắc việc qua Zalo đầu giờ sáng
    zaloChieu: true,    // nhắc việc qua Zalo cuối giờ chiều
    zaloGioSang: '07:30',
    zaloGioChieu: '16:30',
    zaloNghiCuoiTuan: true, // không nhắc thứ Bảy, Chủ nhật
    zaloNhom: true,     // hai lượt nhắc có gửi danh sách cả Phòng vào nhóm
    zaloGiao: true      // báo việc mới giao vào nhóm Zalo
  };
  var DOMAIN = 'uneti.edu.vn';
  /* Chuẩn hóa email đăng nhập: chữ thường; gõ thiếu đuôi thì tự thêm @uneti.edu.vn */
  function normEmail(s) {
    s = String(s || '').trim().toLowerCase();
    if (s && s.indexOf('@') < 0) s += '@' + DOMAIN;
    return s;
  }
  function validEmail(s) { return /^[a-z0-9._-]+@uneti\.edu\.vn$/.test(s); }

  /* ---------- SHA-256 thuần JS (chạy cả trình duyệt và Apps Script) ---------- */
  function sha256(str) {
    var ascii = unescape(encodeURIComponent(String(str)));
    function rr(v, a) { return (v >>> a) | (v << (32 - a)); }
    var maxWord = Math.pow(2, 32), i, j, result = '';
    var words = [], bitLen = ascii.length * 8;
    var hash = [], k = [], pc = 0, isComp = {};
    for (var cand = 2; pc < 64; cand++) {
      if (!isComp[cand]) {
        for (i = 0; i < 313; i += cand) isComp[i] = cand;
        hash[pc] = (Math.pow(cand, 0.5) * maxWord) | 0;
        k[pc++] = (Math.pow(cand, 1 / 3) * maxWord) | 0;
      }
    }
    hash = hash.slice(0, 8);
    ascii += '\x80';
    while (ascii.length % 64 - 56) ascii += '\x00';
    for (i = 0; i < ascii.length; i++) { j = ascii.charCodeAt(i); words[i >> 2] |= j << ((3 - i) % 4) * 8; }
    words[words.length] = ((bitLen / maxWord) | 0);
    words[words.length] = bitLen;
    for (j = 0; j < words.length;) {
      var w = words.slice(j, j += 16), old = hash;
      hash = hash.slice(0, 8);
      for (i = 0; i < 64; i++) {
        var w15 = w[i - 15], w2 = w[i - 2], a = hash[0], e = hash[4];
        var t1 = hash[7] + (rr(e, 6) ^ rr(e, 11) ^ rr(e, 25)) + ((e & hash[5]) ^ ((~e) & hash[6])) + k[i] +
          (w[i] = (i < 16) ? w[i] : (w[i - 16] + (rr(w15, 7) ^ rr(w15, 18) ^ (w15 >>> 3)) + w[i - 7] + (rr(w2, 17) ^ rr(w2, 19) ^ (w2 >>> 10))) | 0);
        var t2 = (rr(a, 2) ^ rr(a, 13) ^ rr(a, 22)) + ((a & hash[1]) ^ (a & hash[2]) ^ (hash[1] & hash[2]));
        hash = [(t1 + t2) | 0].concat(hash);
        hash[4] = (hash[4] + t1) | 0;
      }
      for (i = 0; i < 8; i++) hash[i] = (hash[i] + old[i]) | 0;
    }
    for (i = 0; i < 8; i++) for (j = 3; j + 1; j--) { var b = (hash[i] >> (j * 8)) & 255; result += ((b < 16) ? '0' : '') + b.toString(16); }
    return result;
  }
  function hashPass(pass, salt) {
    var h = salt + '|' + pass;
    for (var i = 0; i < 500; i++) h = sha256(h + '|' + salt);
    return h;
  }
  function sign(msg, secret) { return sha256(secret + '|' + msg + '|' + secret).slice(0, 40); }

  /* ---------- Chuyển dòng trang tính <-> đối tượng ---------- */
  function toRow(table, o) {
    var s = SCHEMA[table];
    return s.fields.map(function (f) {
      var v = o[f];
      if (s.json.indexOf(f) >= 0) return JSON.stringify(v == null ? (f === 'value' ? null : []) : v);
      if (v == null) return '';
      if (s.bool.indexOf(f) >= 0) return v ? 'TRUE' : 'FALSE';
      return String(v);
    });
  }
  function fromRow(table, r) {
    var s = SCHEMA[table], o = {};
    s.fields.forEach(function (f, i) {
      var v = r[i];
      if (s.json.indexOf(f) >= 0) {
        try { o[f] = (v === '' || v == null) ? (f === 'value' ? null : []) : JSON.parse(v); } catch (e) { o[f] = f === 'value' ? v : []; }
      } else if (s.num.indexOf(f) >= 0) {
        o[f] = (v === '' || v == null) ? null : Number(v);
      } else if (s.bool.indexOf(f) >= 0) {
        o[f] = v === true || String(v).toUpperCase() === 'TRUE';
      } else if (v instanceof Date) {
        o[f] = isoDate(v);
      } else {
        o[f] = v == null ? '' : String(v);
      }
    });
    return o;
  }
  function isoDate(d) {
    var m = d.getMonth() + 1, dd = d.getDate();
    return d.getFullYear() + '-' + (m < 10 ? '0' : '') + m + '-' + (dd < 10 ? '0' : '') + dd;
  }
  function dayDiff(a, b) { // số ngày từ a đến b (chuỗi yyyy-mm-dd)
    if (!a || !b) return 0;
    var pa = a.split('-'), pb = b.split('-');
    return Math.round((Date.UTC(+pb[0], +pb[1] - 1, +pb[2]) - Date.UTC(+pa[0], +pa[1] - 1, +pa[2])) / 86400000);
  }
  function clone(o) { return JSON.parse(JSON.stringify(o)); }

  /* ---------- Phân quyền ---------- */
  function isLead(u) { return u && u.role === 'lanh_dao'; }
  /* Tổ trưởng, Tổ phó: giao, duyệt việc của cán bộ trong tổ mình */
  function isTeamLead(u) { return !!u && (u.role === 'to_truong' || u.role === 'to_pho'); }
  function canAssignTo(u, assignee) {
    if (!u || !assignee) return false;
    if (isLead(u)) return true;
    if (isTeamLead(u)) return assignee.id === u.id || assignee.team === u.team;
    return false;
  }
  function canManage(u, t) { // sửa nội dung, hủy việc
    if (!u || !t) return false;
    /* Người đề xuất chỉ sửa, rút đề xuất khi chưa được duyệt */
    return isLead(u) || (t.creatorId === u.id && (t.status === 'de_xuat' || isTeamLead(u))) || (isTeamLead(u) && t.team === u.team);
  }
  /* creator (không bắt buộc): người tạo việc; đề xuất của Tổ trưởng, Tổ phó do lãnh đạo Phòng duyệt */
  function canApprove(u, t, creator) {
    if (!u || !t) return false;
    /* Duyệt theo cấp: việc đang chờ đúng một người duyệt */
    if (t.status === 'cho_duyet' && t.pendingApprover) return u.id === t.pendingApprover;
    if (t.status === 'de_xuat' && t.creatorId === u.id) return false;
    if (isLead(u)) return true;
    if (t.status === 'de_xuat' && creator && (isTeamLead(creator) || isLead(creator))) return false;
    return isTeamLead(u) && t.team === u.team && t.assigneeId !== u.id;
  }
  /* Quyền xem chi tiết một việc: lãnh đạo Phòng xem tất cả; Tổ trưởng, Tổ phó xem việc của tổ mình;
     cán bộ xem việc mình phụ trách, phối hợp, đã giao, đã đề xuất hoặc phải duyệt.
     creator, assignee (không bắt buộc): người tạo, người phụ trách của việc */
  function canView(u, t, creator, assignee) {
    if (!u || !t) return false;
    if (isLead(u)) return true;
    if (t.assigneeId === u.id || t.creatorId === u.id || t.giverId === u.id || t.pendingApprover === u.id) return true;
    var lists = [t.collaborators, t.handlers, t.directorIds, t.ccIds, t.watcherIds];
    for (var i = 0; i < lists.length; i++) if ((lists[i] || []).indexOf(u.id) >= 0) return true;
    /* Việc riêng của lãnh đạo Phòng (người chủ trì là lãnh đạo): chỉ người có tên trong việc xem được */
    if (assignee && isLead(assignee)) return false;
    if (isTeamLead(u) && u.team && (t.team === u.team || (assignee && assignee.team === u.team))) return true;
    return canApprove(u, t, creator);
  }
  /* Thứ tự duyệt khi người chủ trì báo hoàn thành: người đã chuyển xử lý gần nhất duyệt trước,
     ngược lên đến người giao việc (duyệt cuối). lookup(id) trả về cán bộ. */
  function approvalLadder(t, lookup) {
    var raw = (t.handlers || []).slice().reverse().concat([t.giverId || t.creatorId]), out = [];
    raw.forEach(function (id) {
      if (!id || id === t.assigneeId || out.indexOf(id) >= 0) return;
      var u = lookup(id);
      if (!u || u.active === false || !(isLead(u) || isTeamLead(u))) return;
      out.push(id);
    });
    return out;
  }
  function normTitle(s) {
    return String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd')
      .replace(/[^a-z0-9]+/g, ' ').trim();
  }
  /* Đầu việc: phần người không có quyền xem chi tiết vẫn thấy */
  var HEAD_FIELDS = ['id', 'code', 'title', 'assigneeId', 'team', 'status', 'priority', 'startDate', 'dueDate', 'progress', 'submittedAt', 'doneDate', 'createdAt', 'updatedAt'];
  function headOnly(t) { var o = { limited: true }; HEAD_FIELDS.forEach(function (f) { o[f] = t[f]; }); return o; }
  function canWork(u, t) { return u && t && (t.assigneeId === u.id || canManage(u, t)); }
  function effStatus(t, today) {
    if ((t.status === 'chua' || t.status === 'dang') && t.dueDate && t.dueDate < today) return 'qua_han';
    /* Việc đã giao và đã tới ngày bắt đầu thì là Đang làm, không cần bấm Bắt đầu */
    if (t.status === 'chua' && (!t.startDate || t.startDate <= today)) return 'dang';
    return t.status;
  }
  function defaultScore(t, settings) {
    var late = Math.max(0, dayDiff(t.dueDate, t.submittedAt || t.doneDate));
    var tru = Math.min(Number(settings.truToiDa || 30), late * Number(settings.truMoiNgayTre || 2));
    return Math.max(0, 100 - tru);
  }

  /* ---------- Bộ xử lý yêu cầu ---------- */
  function createCore(rawStore, env) {
    /* Nhớ bảng nhân sự trong một yêu cầu: tra tên cán bộ không phải chép lại cả bảng mỗi lần */
    var uMemo = null;
    var store = {
      all: function (t) { return rawStore.all(t); },
      put: function (t, o) { if (t === 'Users') uMemo = null; return rawStore.put(t, o); },
      del: function (t, id) { if (t === 'Users') uMemo = null; return rawStore.del(t, id); }
    };
    /* Thêm dòng mới không cần đọc cả bảng (lịch sử, thông báo) */
    store.add = function (t, o) { return rawStore.add ? rawStore.add(t, o) : store.put(t, o); };
    if (rawStore.delMany) store.delMany = function (t, ids) { if (t === 'Users') uMemo = null; return rawStore.delMany(t, ids); };
    if (rawStore.flush) store.flush = function () { return rawStore.flush(); };
    function err(m) { var e = new Error(m); e.userError = true; throw e; }
    function settings() {
      var o = clone(DEFAULT_SETTINGS);
      store.all('Settings').forEach(function (r) { if (r.id !== 'secret' && r.id !== 'nhacCuoi' && r.id.indexOf('seq_') !== 0) o[r.id] = r.value; });
      return o;
    }
    function getSetting(k) { var r = store.all('Settings').filter(function (x) { return x.id === k; })[0]; return r ? r.value : null; }
    function setSetting(k, v) { store.put('Settings', { id: k, value: v }); }
    function secret() {
      var s = getSetting('secret');
      if (!s) { s = sha256(env.uuid() + env.uuid() + env.nowIso()); setSetting('secret', s); }
      return s;
    }
    function users() { return uMemo || (uMemo = store.all('Users')); }
    function userById(id) { return users().filter(function (u) { return u.id === id; })[0]; }
    function pubUser(u, me) {
      var o = { id: u.id, name: u.name, role: u.role, team: u.team, title: u.title, badge: u.badge, birthday: u.birthday, active: u.active, sort: u.sort };
      if (isLead(me) || (me && me.id === u.id)) { o.username = u.username; o.phone = u.phone; o.email = u.email; o.pending = !!u.pending; o.createdAt = u.createdAt; o.zalo = !!u.zaloId; }
      return o;
    }
    function task(id) { var t = store.all('Tasks').filter(function (x) { return x.id === id; })[0]; if (!t) err('Không tìm thấy công việc.'); return t; }
    function log(taskId, userId, kind, text, meta) { store.add('Logs', { id: env.uuid(), taskId: taskId, userId: userId, kind: kind, text: text, at: env.nowIso(), meta: meta || null }); }
    /* Một dòng của bảng Luồng xử lý: thao tác và người nhận theo vai */
    function flow(op, to) { var o = {}; Object.keys(to || {}).forEach(function (k) { var v = (to[k] || []).filter(Boolean); if (v.length) o[k] = v; }); return { op: op, to: o }; }
    function validIds(a) { var out = []; (a || []).forEach(function (id) { var u = userById(id); if (u && u.active && out.indexOf(id) < 0) out.push(id); }); return out; }
    function followers(t) { return (t.directorIds || []).concat(t.watcherIds || []); }
    /* kind: giao_viec, theo_doi, de_xuat, sap_han, qua_han, cho_duyet, duyet, tra_lai, trao_doi, doi_han, huy, nhan_su, he_thong */
    function notify(ids, text, taskId, exceptId, kind) {
      var seen = {};
      ids.forEach(function (id) {
        if (!id || id === exceptId || seen[id]) return; seen[id] = 1;
        store.add('Notifs', { id: env.uuid(), userId: id, text: text, taskId: taskId || '', read: false, at: env.nowIso(), kind: kind || '' });
        pushQueue.push({ userId: id, text: text, taskId: taskId || '', kind: kind || '' });
      });
    }
    /* Gửi thông báo đẩy (Firebase) tới điện thoại, máy tính đã đăng ký của người nhận */
    var pushQueue = [], A_zalo = {};
    function flushPush() {
      /* Máy chủ thật: chỉ xếp hàng, gửi ở lượt gọi sau để người dùng không phải chờ */
      if (pushQueue.length && env.queue) { var q0 = pushQueue; pushQueue = []; env.queue(q0); return q0.length; }
      if (!pushQueue.length || !env.push) return 0;
      var devs = store.all('Devices'), msgs = [];
      pushQueue.forEach(function (q) {
        devs.forEach(function (d) {
          if (d.userId === q.userId) msgs.push({ token: d.token, title: KIND_TITLE[q.kind] || 'Công việc Phòng Đào tạo', body: q.text, taskId: q.taskId });
        });
      });
      pushQueue = [];
      if (!msgs.length) return 0;
      var bad = env.push(msgs) || [];
      devs.forEach(function (d) { if (bad.indexOf(d.token) >= 0) store.del('Devices', d.id); });
      return msgs.length - bad.length;
    }
    /* ---------- Gửi tin đã xếp hàng: Firebase và Zalo ---------- */
    function deliver(items) {
      uMemo = null;
      var out = { bad: [], fcm: 0, zalo: 0 };
      if (env.push) {
        var devs = store.all('Devices'), msgs = [];
        items.forEach(function (q) {
          devs.forEach(function (d) { if (d.userId === q.userId) msgs.push({ token: d.token, title: KIND_TITLE[q.kind] || 'Công việc Phòng Đào tạo', body: q.text, taskId: q.taskId }); });
        });
        if (msgs.length) { try { out.bad = env.push(msgs) || []; out.fcm = msgs.length - out.bad.length; } catch (e) { out.loi = String(e && e.message || e); } }
      }
      if (env.zalo) {
        /* Vào nhóm: chỉ việc mới giao, mỗi việc một tin; không đưa việc riêng của lãnh đạo Phòng */
        var grp = env.zalo.group();
        if (grp && settings().zaloGiao !== false) {
          var by = {}, order = [], tasks = null;
          items.forEach(function (q) {
            if (q.kind !== 'giao_viec' || !q.taskId) return;
            tasks = tasks || store.all('Tasks');
            var t = tasks.filter(function (x) { return x.id === q.taskId; })[0];
            if (!t || isLead(userById(t.assigneeId))) return;
            var k = q.taskId + '|' + q.text; if (!by[k]) { by[k] = { text: q.text, code: t.code, who: [] }; order.push(k); }
            var u = userById(q.userId); if (u) by[k].who.push(u.name);
          });
          if (order.length) {
            var body = '📌 VIỆC MỚI\n' + order.map(function (k) { return '• ' + by[k].text + ' [' + by[k].code + ']\n   Người nhận: ' + by[k].who.join(', '); }).join('\n');
            zaloParts(body).forEach(function (p) { if (env.zalo.send(grp, p)) out.zalo++; });
          }
        }
        /* Riêng từng người: gộp mọi tin của một lượt thành một tin nhắn. Việc sắp hạn, quá hạn nhắc theo giờ ở zaloNhac */
        var RIENG = { giao_viec: 1, de_xuat: 1, cho_duyet: 1, duyet: 1, tra_lai: 1, doi_han: 1, huy: 1 }, per = {};
        items.forEach(function (q) { if (RIENG[q.kind]) (per[q.userId] = per[q.userId] || []).push(q); });
        Object.keys(per).forEach(function (id) {
          var u = userById(id); if (!u || !u.active || !u.zaloId) return;
          var b2 = '🔔 Công việc Phòng Đào tạo\n' + per[id].map(function (q) { return '• ' + q.text; }).join('\n');
          zaloParts(b2).forEach(function (p) { if (env.zalo.send(u.zaloId, p)) out.zalo++; });
        });
      }
      return out;
    }
    function dropDevices(tokens) {
      store.all('Devices').forEach(function (d) { if (tokens.indexOf(d.token) >= 0) store.del('Devices', d.id); });
      if (store.flush) store.flush();
    }
    /* Zalo giới hạn 2.000 ký tự một tin: cắt theo dòng */
    function zaloParts(text) {
      var out = [], cur = '';
      String(text).split('\n').forEach(function (l) {
        l = l.slice(0, 1800);
        if (cur && cur.length + l.length + 1 > 1800) { out.push(cur); cur = ''; }
        cur = cur ? cur + '\n' + l : l;
      });
      if (cur) out.push(cur);
      return out;
    }
    function dm(iso_) { var p = String(iso_).split('-'); return p[2] + '/' + p[1]; }
    /* Việc đang mở của một người, xếp theo hạn; soNgay: chỉ lấy việc quá hạn và đến hạn trong số ngày này */
    function openOf(tasks, uid, today, soNgay) {
      return tasks.filter(function (t) { return t.assigneeId === uid && (t.status === 'chua' || t.status === 'dang') && t.dueDate; })
        .map(function (t) { return { t: t, d: dayDiff(today, t.innerDue || t.dueDate) }; })
        .filter(function (x) { return soNgay == null || x.d <= soNgay; })
        .sort(function (a, b) { return a.d - b.d; });
    }
    function dueLine(x) {
      var due = x.t.innerDue || x.t.dueDate;
      return (x.d < 0 ? '🔴 Quá hạn ' + (-x.d) + ' ngày' : x.d === 0 ? '🟠 Hạn hôm nay' : x.d === 1 ? '🟡 Hạn ngày mai' : '🟢 Còn ' + x.d + ' ngày') + ' (' + dm(due) + '): ' + x.t.title + ' [' + x.t.code + ']';
    }
    function thu(day) { return new Date(day + 'T00:00:00Z').getUTCDay(); } // 0: Chủ nhật
    /* Buổi sáng: quá hạn và 3 ngày tới. Buổi chiều: quá hạn, hôm nay, ngày mai (thứ Sáu tính đến hết thứ Hai) */
    function soNgayNhac(buoi) { return buoi === 'chieu' && thu(env.today()) !== 5 ? 1 : 3; }
    function dauTin(buoi) { return (buoi === 'chieu' ? '🔔 NHẮC VIỆC CUỐI NGÀY ' : '🔔 NHẮC VIỆC NGÀY ') + env.today().split('-').reverse().join('/') + '\n'; }
    /* Bản nhắc việc của cả Phòng cho nhóm Zalo: theo từng cán bộ; không có việc của Trưởng phòng, Phó Trưởng phòng.
       Buổi chiều không còn việc nào cần nhắc thì trả danh sách rỗng (không gửi tin) */
    function groupDigest(buoi) {
      uMemo = null;
      var today = env.today(), tasks = store.all('Tasks'), blocks = [], q = 0, h = 0, s = 0, i = 0, n = soNgayNhac(buoi);
      users().filter(function (u) { return u.active && !isLead(u); }).sort(function (a, b) { return (a.sort || 99) - (b.sort || 99); }).forEach(function (u) {
        var l = openOf(tasks, u.id, today, n); if (!l.length) return;
        l.forEach(function (x) { if (x.d < 0) q++; else if (x.d === 0) h++; else s++; });
        i++;
        blocks.push('\n' + i + '. ' + u.name + '\n' + l.slice(0, 8).map(function (x) { return '   ' + dueLine(x); }).join('\n') + (l.length > 8 ? '\n   … và ' + (l.length - 8) + ' việc khác' : ''));
      });
      if (!blocks.length) return buoi === 'chieu' ? [] : [dauTin(buoi) + 'Không có việc quá hạn hoặc đến hạn trong 3 ngày tới.'];
      return zaloParts(dauTin(buoi) + 'Quá hạn: ' + q + ' · Hôm nay: ' + h + ' · ' + (n === 1 ? 'Ngày mai: ' : 'Trong 3 ngày tới: ') + s + blocks.join('\n'));
    }
    /* Đến giờ nhắc nào chưa? now: 'HH:mm'. Trễ quá 60 phút thì bỏ, không nhắc muộn */
    function zaloDenGio(now) {
      var st = settings(), d = thu(env.today());
      if (st.zaloNghiCuoiTuan !== false && (d === 0 || d === 6)) return '';
      function ph(g) { var p = String(g).split(':'); return +p[0] * 60 + +p[1]; }
      function dung(bat, g) { var k = ph(now) - ph(g); return bat !== false && k >= 0 && k < 60; }
      return dung(st.zaloSang, st.zaloGioSang) ? 'sang' : dung(st.zaloChieu, st.zaloGioChieu) ? 'chieu' : '';
    }
    /* Nhắc riêng cán bộ đã ghép nối; không nhắc lãnh đạo Phòng */
    function zaloRieng(buoi) {
      uMemo = null;
      var tasks = store.all('Tasks'), today = env.today(), n = soNgayNhac(buoi), out = [];
      users().forEach(function (u) {
        if (!u.active || !u.zaloId || isLead(u)) return;
        var l = openOf(tasks, u.id, today, n); if (!l.length) return;
        zaloParts(dauTin(buoi) + u.name + '\n' + l.map(function (x) { return '• ' + dueLine(x); }).join('\n')).forEach(function (p) { out.push({ chat: u.zaloId, text: p }); });
      });
      return out;
    }
    function myDigest(u) {
      var l = openOf(store.all('Tasks'), u.id, env.today(), null);
      if (!l.length) return u.name + ' không có việc nào đang mở.';
      return 'Việc đang mở của ' + u.name + ' (' + l.length + '):\n' + l.slice(0, 15).map(dueLine).join('\n') + (l.length > 15 ? '\n… và ' + (l.length - 15) + ' việc khác, xem trong app.' : '');
    }
    /* Mã ghép nối 6 số, đổi mỗi ngày; không lưu ở đâu */
    function zaloCode(id, day) {
      var n = parseInt(sha256(secret() + '|zalo|' + id + '|' + day).slice(0, 12), 16) % 1000000;
      return ('000000' + n).slice(-6);
    }
    var ZALO_HELP = 'Anh/chị nhắn cho bot:\n• việc: xem các việc đang mở của mình\n• ngắt: ngừng nhận nhắc việc qua Zalo';
    /* Ghép một tài khoản với Zalo bằng mã 6 số. Nhắn trong nhóm: gửi thử tin riêng cho người nhắn, gửi được mới ghép.
       Mã nhắn trong nhóm ai cũng thấy, nên tài khoản đã ghép thì mã không dùng lại được. */
    function ghepRieng(c, id, nhom) {
      if (!id) return 'Zalo chưa cho bot biết người nhắn là ai nên chưa kết nối được.';
      var k = 'zl_' + sha256(id).slice(0, 16), tries = Number(env.cache && env.cache.get(k) || 0);
      if (tries >= 10) return 'Nhập sai quá nhiều lần. Thử lại sau 1 giờ.';
      var hit = users().filter(function (u) { return u.active && zaloCode(u.id, env.today()) === c; })[0];
      if (!hit) { if (env.cache) env.cache.put(k, String(tries + 1), 3600); return 'Mã không đúng hoặc đã hết hạn. Mở app, vào Thêm › Nhắc việc qua Zalo để lấy mã hôm nay.'; }
      if (hit.zaloId && hit.zaloId !== id) return 'Tài khoản này đã kết nối với một Zalo khác. Muốn đổi, vào app bấm Ngừng nhận qua Zalo rồi nhắn lại mã.';
      var loi = 'Đã ghép nối với tài khoản ' + hit.name + '. Từ giờ bot nhắc việc cho anh/chị qua Zalo.\n\n' + ZALO_HELP;
      if (nhom && !env.zalo.send(id, loi)) return 'Đúng mã, nhưng Zalo chưa cho bot nhắn riêng cho ' + hit.name + ' nên chưa kết nối được.\nZalo báo: ' + (env.zalo.info().loi || 'không rõ lý do');
      users().slice().forEach(function (u) { if (u.zaloId === id && u.id !== hit.id) { u.zaloId = ''; store.put('Users', u); } });
      hit.zaloId = id; store.put('Users', hit); if (store.flush) store.flush();
      return nhom ? 'Đã kết nối ' + hit.name + '. Bot vừa gửi tin riêng, anh/chị xem trong danh sách trò chuyện (có thể nằm ở mục tin nhắn từ người lạ).' : loi;
    }
    /* Xử lý một tin nhắn gửi tới bot; trả về nội dung trả lời hoặc null */
    function zaloMessage(m) {
      uMemo = null;
      if (!env.zalo || !m || !m.chat) return null;
      var raw = String(m.text || ''), low = ' ' + normTitle(raw) + ' ', today = env.today();
      var codes = raw.match(/(?:^|\D)(\d{6})(?!\d)/g) || [], c = codes.length ? codes[0].replace(/\D/g, '') : '';
      if (m.group) {
        if (c && c === zaloCode('NHOM', today)) { env.zalo.setGroup(m.chat); return 'Đã ghép nhóm với app Công việc Phòng Đào tạo. Đầu giờ sáng và cuối giờ chiều bot nhắc việc của từng cán bộ tại đây.\nMuốn được nhắc riêng: mở app, vào Thêm › Nhắc việc qua Zalo lấy mã 6 số rồi gọi tên bot và nhắn mã đó tại đây.'; }
        if (m.chat !== env.zalo.group()) return null;
        /* Trong nhóm không bao giờ trả danh sách của người khác theo lệnh. Tên bot có thể chứa chữ "nhắc việc" nên phải bỏ tên bot trước khi hiểu lệnh */
        if (c) return ghepRieng(c, m.from, true);
        var ten = normTitle(env.zalo.info().bot), lenh = ten ? low.split(' ' + ten + ' ').join(' ') : low;
        var ai = m.from && users().filter(function (u) { return u.active && u.zaloId && u.zaloId === m.from; })[0];
        if (ai && !isLead(ai) && / (viec|nhac|han) /.test(lenh)) return myDigest(ai);
        return 'Để được nhắc riêng, anh/chị mở app, vào Thêm › Nhắc việc qua Zalo lấy mã 6 số của mình, rồi gọi tên bot và nhắn mã đó tại đây. Bot sẽ gửi tin riêng cho anh/chị.';
      }
      var mine = users().filter(function (u) { return u.zaloId === m.chat && u.active; })[0];
      if (c) return ghepRieng(c, m.chat, false);
      if (!mine) return 'Bot nhắc việc Phòng Đào tạo. Để nhận nhắc việc, mở app Công việc, vào Thêm › Nhắc việc qua Zalo và nhắn mã 6 số ở đó cho bot.';
      if (/ (ngat|huy|dung) /.test(low)) { mine.zaloId = ''; store.put('Users', mine); if (store.flush) store.flush(); return 'Đã ngắt. Anh/chị không nhận nhắc việc qua Zalo nữa.'; }
      if (/ (viec|nhac|han) /.test(low)) return myDigest(mine);
      return ZALO_HELP;
    }
    A_zalo = {
      zaloInfo: function (d, me) {
        var z = env.zalo, o = { on: !!z, linked: !!me.zaloId };
        if (!z) return o;
        var i = z.info(); o.bot = i.bot; o.group = !!z.group();
        if (!o.linked) o.code = zaloCode(me.id, env.today());
        if (isLead(me)) { o.groupCode = zaloCode('NHOM', env.today()); o.dem = i.dem; o.loi = i.loi; o.linkedCount = users().filter(function (u) { return u.active && u.zaloId; }).length; }
        return o;
      },
      zaloUnlink: function (d, me) { me.zaloId = ''; store.put('Users', me); return {}; },
      zaloTest: function (d, me) {
        if (!isLead(me)) err('Chỉ lãnh đạo Phòng gửi thử vào nhóm.');
        if (!env.zalo || !env.zalo.group()) err('Chưa ghép nhóm Zalo.');
        var ps = groupDigest(), okc = 0; ps.forEach(function (p) { if (env.zalo.send(env.zalo.group(), p)) okc++; });
        if (!okc) err('Zalo không nhận tin: ' + (env.zalo.info().loi || 'không rõ lý do'));
        return { sent: okc };
      }
    };
    function leadsOf(team) {
      return users().filter(function (u) { return u.active && (isLead(u) || (isTeamLead(u) && u.team === team)); }).map(function (u) { return u.id; });
    }
    function approversOf(t) {
      var ids = [];
      var cr = userById(t.creatorId);
      if (cr && (isLead(cr) || isTeamLead(cr)) && cr.id !== t.assigneeId) ids.push(cr.id);
      users().forEach(function (u) { if (u.active && isTeamLead(u) && u.team === t.team && u.id !== t.assigneeId) ids.push(u.id); });
      if (!ids.length) users().forEach(function (u) { if (u.active && isLead(u)) ids.push(u.id); });
      return ids;
    }
    /* Người duyệt đề xuất: đề xuất của chuyên viên do Tổ trưởng, Tổ phó cùng tổ và lãnh đạo Phòng duyệt;
       đề xuất của Tổ trưởng, Tổ phó do lãnh đạo Phòng duyệt */
    function proposalApprovers(t) {
      var cr = userById(t.creatorId);
      return users().filter(function (u) { return u.active && u.id !== t.creatorId && canApprove(u, t, cr); }).map(function (u) { return u.id; });
    }
    function childEvent(c, me, op) {
      if (!c.parentId) return;
      var p = store.all('Tasks').filter(function (o) { return o.id === c.parentId; })[0]; if (!p) return;
      var kids = store.all('Tasks').filter(function (o) { return o.parentId === p.id && o.id !== c.id && o.status !== 'huy'; });
      if (c.status !== 'huy') kids.push(c);
      var done = kids.filter(function (o) { return o.status === 'xong'; }).length;
      if ((p.status === 'chua' || p.status === 'dang') && kids.length) {
        p.progress = Math.max(p.progress || 0, Math.round(done / kids.length * 90)); if (p.progress > 0) p.status = 'dang';
        p.updatedAt = env.nowIso(); store.put('Tasks', p);
      }
      var cu = userById(c.assigneeId);
      log(p.id, me.id, 'status', op + ': ' + c.title, flow(op + ': ' + c.title + (cu ? ' (' + cu.name + ')' : '') + ' – đã xong ' + done + '/' + kids.length + ' phần việc', {}));
      if (done === kids.length && kids.length && c.status === 'xong')
        notify([p.assigneeId], 'Đủ ' + done + '/' + kids.length + ' phần việc của "' + p.title + '". Anh/chị tổng hợp sản phẩm cuối, nộp minh chứng và báo hoàn thành.', p.id, null, 'theo_doi');
    }
    /* Vị trí lưu tệp trên Drive: Tháng giao việc / Mã - Tên việc [/ Phần việc] / Minh chứng | Tài liệu kèm theo; tên tệp có ngày */
    function placeOf(t, target) {
      var p = t.parentId ? store.all('Tasks').filter(function (o) { return o.id === t.parentId; })[0] : null;
      return { id: t.id, code: t.code, title: t.title, month: String((p || t).createdAt || env.nowIso()).slice(0, 7),
        parent: p ? { id: p.id, code: p.code, title: p.title } : null,
        kind: target === 'attachment' ? 'Tài liệu kèm theo' : 'Minh chứng', date: env.today() };
    }
    function involved(t) { return [t.assigneeId, t.creatorId, t.giverId].concat(t.collaborators || [], t.handlers || []); }
    function nextCode() {
      var yy = env.today().slice(2, 4), key = 'seq_' + yy;
      var n = Number(getSetting(key) || 0) + 1; setSetting(key, n);
      return 'CV' + yy + '-' + (n < 10 ? '00' : n < 100 ? '0' : '') + n;
    }
    function auth(token) {
      if (!token) err('AUTH');
      var p = String(token).split('.');
      if (p.length !== 3 || sign(p[0] + '.' + p[1], secret()) !== p[2]) err('AUTH');
      if (Number(p[1]) < Date.now()) err('AUTH');
      var u = userById(p[0]);
      if (!u || !u.active) err('AUTH');
      return u;
    }
    function makeToken(u) {
      var exp = Date.now() + 30 * 86400000;
      var body = u.id + '.' + exp;
      return body + '.' + sign(body, secret());
    }

    var A = {};

    A.login = function (d) {
      var name = normEmail(d.username);
      var u = users().filter(function (x) { return String(x.username).toLowerCase() === name; })[0];
      if (!u || hashPass(String(d.password || ''), u.salt) !== u.passHash) err('Sai email hoặc mật khẩu.');
      if (u.pending) err('Tài khoản đang chờ lãnh đạo Phòng duyệt. Vui lòng đăng nhập lại sau khi được duyệt.');
      if (!u.active) err('Tài khoản đã ngừng sử dụng. Liên hệ lãnh đạo Phòng.');
      return { token: makeToken(u), mustChange: !!u.mustChange };
    };

    /* Cán bộ tự đăng ký bằng email trường; tài khoản chờ lãnh đạo Phòng duyệt mới dùng được */
    A.register = function (d) {
      var name = String(d.name || '').trim().replace(/\s+/g, ' ');
      var mail = normEmail(d.email), pass = String(d.password || '');
      if (name.length < 4) err('Nhập đầy đủ họ và tên.');
      if (!validEmail(mail)) err('Chỉ đăng ký bằng email của Trường, dạng ten@uneti.edu.vn.');
      if (pass.length < 6) err('Mật khẩu cần ít nhất 6 ký tự.');
      var ex = users().filter(function (u) { return String(u.username).toLowerCase() === mail; })[0];
      if (ex) err(ex.pending ? 'Email này đã đăng ký, đang chờ duyệt.' : 'Email này đã có tài khoản. Hãy đăng nhập.');
      if (users().filter(function (u) { return u.pending; }).length >= 30) err('Đang có quá nhiều đăng ký chờ duyệt. Vui lòng liên hệ lãnh đạo Phòng.');
      var salt = env.uuid();
      var u = { id: env.uuid(), username: mail, email: mail, salt: salt, passHash: hashPass(pass, salt), name: name, role: 'chuyen_vien',
        team: TEAMS[d.team] ? d.team : '', title: 'Chuyên viên', birthday: '', phone: '', active: false, pending: true, mustChange: false,
        sort: 99, badge: '', createdAt: env.nowIso() };
      store.put('Users', u);
      notify(users().filter(function (x) { return x.active && isLead(x); }).map(function (x) { return x.id; }),
        name + ' (' + mail + ') đăng ký tài khoản, chờ duyệt', '', u.id, 'nhan_su');
      return { ok: 1 };
    };
    A.approveUser = function (d, me) {
      if (!isLead(me)) err('Chỉ lãnh đạo Phòng duyệt tài khoản.');
      var u = userById(d.id); if (!u || !u.pending) err('Không tìm thấy đăng ký chờ duyệt.');
      u.pending = false; u.active = true;
      if (d.role) u.role = d.role;
      if (d.team != null) u.team = TEAMS[d.team] ? d.team : '';
      if (d.title != null) u.title = String(d.title || '');
      if (d.badge != null) u.badge = String(d.badge || '').trim().slice(0, 12);
      store.put('Users', u);
      notify([u.id], 'Chào mừng ' + u.name + '. Tài khoản đã được duyệt.', '', me.id, 'nhan_su');
      return { user: pubUser(u, me) };
    };
    A.rejectUser = function (d, me) {
      if (!isLead(me)) err('Chỉ lãnh đạo Phòng xử lý đăng ký.');
      var u = userById(d.id); if (!u || !u.pending) err('Không tìm thấy đăng ký chờ duyệt.');
      store.del('Users', u.id);
      return {};
    };
    /* Thêm nhiều cán bộ một lần: mỗi dòng "Họ và tên, email" (có thể thêm ", tổ 1/2") */
    A.addUsers = function (d, me) {
      if (!isLead(me)) err('Chỉ lãnh đạo Phòng thêm cán bộ.');
      var temp = String(settings().matKhauMacDinh || '1111'), created = [], skipped = [];
      (d.rows || []).slice(0, 100).forEach(function (r) {
        var name = String(r.name || '').trim(), mail = normEmail(r.email);
        if (!name || !validEmail(mail)) { skipped.push((name || '?') + ': email không hợp lệ'); return; }
        if (users().filter(function (u) { return String(u.username).toLowerCase() === mail; })[0]) { skipped.push(name + ': đã có tài khoản'); return; }
        var salt = env.uuid();
        store.put('Users', { id: env.uuid(), username: mail, email: mail, salt: salt, passHash: hashPass(temp, salt), name: name, role: 'chuyen_vien',
          team: TEAMS[r.team] ? r.team : '', title: 'Chuyên viên', birthday: '', phone: '', active: true, pending: false, mustChange: true,
          sort: 99, badge: '', createdAt: env.nowIso() });
        created.push(mail);
      });
      return { created: created, skipped: skipped, tempPassword: temp };
    };

    A.bootstrap = function (d, me) {
      var today = env.today();
      return {
        me: pubUser(me, me), today: today, version: VERSION,
        users: users().map(function (u) { return pubUser(u, me); }),
        tasks: store.all('Tasks').map(function (t) {
          var asg = userById(t.assigneeId);
          if (canView(me, t, userById(t.creatorId), asg)) return t;
          if (t.status === 'de_xuat') return null; /* đề xuất của người khác chưa duyệt thì không hiện */
          if (isLead(asg)) return null; /* việc riêng của lãnh đạo Phòng: người không liên quan không thấy cả đầu việc */
          return headOnly(t);
        }).filter(Boolean),
        plans: store.all('Plans'),
        notes: store.all('Notes').filter(function (n) { return n.userId === me.id; }),
        notifs: store.all('Notifs').filter(function (n) { return n.userId === me.id; })
          .sort(function (a, b) { return a.at < b.at ? 1 : -1; }).slice(0, 80),
        settings: settings()
      };
    };

    function mustView(me, t) { if (!canView(me, t, userById(t.creatorId), userById(t.assigneeId))) err('Anh/chị chỉ xem được thông tin chung của việc này.'); }
    A.taskDetail = function (d, me) {
      var t = task(d.id);
      if (me) mustView(me, t);
      return { task: t, logs: store.all('Logs').filter(function (l) { return l.taskId === t.id; }).sort(function (a, b) { return a.at < b.at ? -1 : 1; }) };
    };

    A.saveTask = function (d, me) {
      var x = d.task || {};
      if (!String(x.title || '').trim()) err('Chưa nhập tên công việc.');
      if (!x.dueDate) err('Chưa chọn hạn hoàn thành.');
      var assignee = userById(x.assigneeId || me.id);
      if (!assignee) err('Người phụ trách không hợp lệ.');
      var fields = ['title', 'desc', 'priority', 'category', 'startDate', 'dueDate', 'planItem'];
      var now = env.nowIso();
      var parent = null;
      if (!x.id && x.parentId) { /* Chia việc: người chủ trì việc chính giao từng phần cho cán bộ, hạn sớm hơn hạn chính */
        parent = task(x.parentId);
        if (parent.parentId) err('Phần việc không chia tiếp được.');
        if (!(parent.assigneeId === me.id || canManage(me, parent))) err('Chỉ người chủ trì việc chính chia việc.');
        if (parent.status !== 'chua' && parent.status !== 'dang') err('Việc chính không ở trạng thái đang thực hiện.');
        if (x.dueDate > parent.dueDate) err('Hạn phần việc phải trước hoặc bằng hạn việc chính (' + parent.dueDate.split('-').reverse().join('/') + ').');
        if (assignee.id !== me.id && !canAssignTo(me, assignee)) err('Không có quyền giao phần việc cho người này.');
        x.propose = false; x.allowDup = true; x.team = parent.team;
      }
      if (!x.id && !x.allowDup) {
        var nt = normTitle(x.title), dup = store.all('Tasks').filter(function (o) {
          if (o.status === 'huy' || o.status === 'xong' || normTitle(o.title) !== nt) return false;
          var oa = userById(o.assigneeId);
          return canView(me, o, userById(o.creatorId), oa) || (o.status !== 'de_xuat' && !isLead(oa));
        })[0];
        if (dup) { var da = userById(dup.assigneeId); err('Công việc đã có: ' + dup.code + ' – ' + dup.title + (da ? ' (' + da.name + ' phụ trách)' : '') + '. Mở việc đó để phối hợp, hoặc đặt tên khác nếu là việc mới.'); }
      }
      if (!x.id) {
        var t = { id: env.uuid(), code: nextCode(), creatorId: me.id, progress: 0, evidence: [], createdAt: now, updatedAt: now };
        t.attachments = (x.attachments || []).slice(0, 20).filter(function (a) { return /^https?:\/\//i.test(String(a.url || '')); })
          .map(function (a) { return { id: env.uuid(), name: String(a.name || a.url).slice(0, 200), url: String(a.url), by: me.id, at: now }; });
        fields.forEach(function (f) { t[f] = x[f] || ''; });
        t.title = String(t.title).trim();
        t.priority = t.priority || 'thuong';
        t.startDate = t.startDate || today0();
        t.assigneeId = assignee.id;
        t.collaborators = (x.collaborators || []).filter(function (id) { return id !== assignee.id; });
        t.team = x.team || assignee.team || me.team || '';
        var direct = parent ? true : canAssignTo(me, assignee) && !x.propose;
        t.status = direct ? (t.startDate <= today0() ? 'dang' : 'chua') : 'de_xuat'; /* giao xong là Đang làm, không cần bấm Bắt đầu */
        t.handlers = []; t.pendingApprover = '';
        t.directorIds = validIds(x.directorIds).filter(function (id) { return isLead(userById(id)); });
        t.ccIds = validIds(x.ccIds); t.watcherIds = validIds(x.watcherIds);
        t.giverId = direct ? me.id : '';
        t.parentId = parent ? parent.id : '';
        store.put('Tasks', t);
        if (parent) log(parent.id, me.id, 'status', 'Giao phần việc cho ' + assignee.name + ': ' + t.title,
          flow('Giao phần việc: ' + t.title + ' (hạn ' + t.dueDate.split('-').reverse().join('/') + ')', { chu_tri: [t.assigneeId], phoi_hop: t.collaborators }));
        if (direct) {
          log(t.id, me.id, 'create', 'Giao việc cho ' + assignee.name, flow('Giao việc', { chi_dao: t.directorIds, chu_tri: [t.assigneeId], phoi_hop: t.collaborators, de_biet: t.ccIds, theo_doi: t.watcherIds }));
          notify([t.assigneeId].concat(t.collaborators), me.name + ' giao việc: ' + t.title + ' (hạn ' + t.dueDate.split('-').reverse().join('/') + ')', t.id, me.id, 'giao_viec');
          notify(t.directorIds.concat(t.ccIds, t.watcherIds), me.name + ' giao ' + assignee.name + ' chủ trì: ' + t.title + ' (để biết, theo dõi)', t.id, me.id, 'theo_doi');
        } else {
          log(t.id, me.id, 'create', 'Đề xuất công việc' + (x.reason ? ': ' + String(x.reason).slice(0, 500) : ''), flow('Đề xuất', { duyet: proposalApprovers(t) }));
          notify(proposalApprovers(t), me.name + ' đề xuất việc: ' + t.title, t.id, me.id, 'de_xuat');
        }
        return { task: t };
      }
      var cur = task(x.id);
      if (!canManage(me, cur)) err('Anh/chị không có quyền sửa công việc này.');
      if (assignee.id !== cur.assigneeId && !canAssignTo(me, assignee)) err('Không có quyền giao cho người này.');
      var changed = [];
      fields.forEach(function (f) { if (x[f] != null && x[f] !== cur[f]) { cur[f] = x[f]; changed.push(f); } });
      if (assignee.id !== cur.assigneeId) {
        /* Người đang chủ trì là Tổ trưởng, Tổ phó (hoặc lãnh đạo) được giao lại cho người khác bằng nút Sửa:
           coi như chuyển xử lý, người cũ vẫn ở chuỗi duyệt (duyệt bước 1 trước khi trình người giao).
           Riêng người giao việc tự đổi người phụ trách thì không thêm bước duyệt. */
        var oldA = userById(cur.assigneeId), giver = cur.giverId || cur.creatorId;
        if (cur.status !== 'de_xuat' && oldA && (isTeamLead(oldA) || isLead(oldA)) && oldA.id !== giver && me.id !== giver && (cur.handlers || []).indexOf(oldA.id) < 0) {
          cur.handlers = (cur.handlers || []).concat([oldA.id]);
          if (!cur.giverId) cur.giverId = cur.creatorId;
          log(cur.id, me.id, 'status', 'Chuyển xử lý cho ' + assignee.name, flow('Chuyển xử lý', { chu_tri: [assignee.id] }));
        }
        cur.assigneeId = assignee.id; changed.push('assignee');
        notify([assignee.id], me.name + ' giao việc: ' + cur.title, cur.id, me.id, 'giao_viec');
      }
      if (x.collaborators) cur.collaborators = x.collaborators.filter(function (id) { return id !== cur.assigneeId; });
      ['directorIds', 'ccIds', 'watcherIds'].forEach(function (f) {
        if (!x[f]) return;
        var nv = validIds(x[f]); if (f === 'directorIds') nv = nv.filter(function (id) { return isLead(userById(id)); });
        var added = nv.filter(function (id) { return (cur[f] || []).indexOf(id) < 0; });
        cur[f] = nv;
        if (added.length) notify(added, me.name + ' thêm anh/chị vào việc "' + cur.title + '" (' + { directorIds: 'chỉ đạo', ccIds: 'để biết', watcherIds: 'theo dõi' }[f] + ')', cur.id, me.id, 'theo_doi');
      });
      if (x.team) cur.team = x.team;
      cur.updatedAt = now;
      store.put('Tasks', cur);
      if (cur.status === 'de_xuat') {
        log(cur.id, me.id, 'edit', 'Chỉnh sửa đề xuất');
        if (cur.creatorId === me.id) notify(proposalApprovers(cur), me.name + ' đã chỉnh sửa đề xuất: ' + cur.title, cur.id, me.id, 'de_xuat');
        return { task: cur };
      }
      if (changed.indexOf('dueDate') >= 0) notify(involved(cur), 'Đổi hạn "' + cur.title + '" sang ' + cur.dueDate.split('-').reverse().join('/'), cur.id, me.id, 'doi_han');
      log(cur.id, me.id, 'edit', 'Cập nhật thông tin công việc');
      return { task: cur };
    };
    function today0() { return env.today(); }

    A.taskAction = function (d, me) {
      var t = task(d.id), op = d.op, st = settings(), now = env.nowIso(), today = env.today();
      var who = me.name;
      switch (op) {
        case 'progress':
          if (!canWork(me, t)) err('Chỉ người phụ trách cập nhật tiến độ.');
          if (t.status !== 'chua' && t.status !== 'dang') err('Công việc không ở trạng thái đang làm.');
          t.progress = Math.max(0, Math.min(100, Math.round(Number(d.progress) || 0)));
          if (t.progress > 0) t.status = 'dang';
          log(t.id, me.id, 'progress', 'Tiến độ ' + t.progress + '%' + (d.note ? ': ' + d.note : ''));
          break;
        case 'start':
          if (!canWork(me, t) || t.status !== 'chua') err('Không thể bắt đầu công việc này.');
          t.status = 'dang';
          log(t.id, me.id, 'status', 'Bắt đầu thực hiện');
          break;
        case 'forward': /* Chuyển xử lý xuống cấp dưới, việc vẫn là một */
          if (t.assigneeId !== me.id) err('Chỉ người đang chủ trì chuyển xử lý được.');
          if (t.status !== 'chua' && t.status !== 'dang') err('Việc không ở trạng thái đang thực hiện.');
          var to = userById(d.toId);
          if (!to || !to.active || to.id === me.id) err('Chưa chọn người nhận xử lý.');
          if (!canAssignTo(me, to)) err('Không có quyền chuyển xử lý cho người này.');
          var col = validIds(d.collaborators).filter(function (id) { return id !== to.id && id !== me.id; });
          if (d.innerDue) {
            if (d.innerDue > t.dueDate) err('Hạn cho người nhận phải trước hoặc bằng hạn của việc (' + t.dueDate.split('-').reverse().join('/') + ').');
            t.innerDue = d.innerDue;
          }
          t.handlers = (t.handlers || []).concat([me.id]);
          if (!t.giverId) t.giverId = t.creatorId;
          t.assigneeId = to.id;
          if (t.status === 'chua' && (!t.startDate || t.startDate <= today)) t.status = 'dang';
          t.collaborators = validIds((t.collaborators || []).concat(col)).filter(function (id) { return id !== to.id; });
          var wat = validIds(d.watcherIds).filter(function (id) { return (t.watcherIds || []).indexOf(id) < 0; });
          var cc = validIds(d.ccIds).filter(function (id) { return (t.ccIds || []).indexOf(id) < 0; });
          t.watcherIds = (t.watcherIds || []).concat(wat); t.ccIds = (t.ccIds || []).concat(cc);
          if (wat.length || cc.length) notify(wat.concat(cc), who + ' chuyển xử lý "' + t.title + '" cho ' + to.name + ' (anh/chị ' + (wat.length ? 'theo dõi' : 'để biết') + ')', t.id, me.id, 'theo_doi');
          log(t.id, me.id, 'status', 'Chuyển xử lý cho ' + to.name + (d.note ? '. Ý kiến: ' + d.note : ''), flow('Chuyển xử lý' + (t.innerDue ? ' (hạn ' + t.innerDue.split('-').reverse().join('/') + ')' : ''), { chu_tri: [to.id], phoi_hop: col, de_biet: cc, theo_doi: wat }));
          notify([to.id].concat(col), who + ' chuyển xử lý: ' + t.title + ' (hạn ' + (t.innerDue || t.dueDate).split('-').reverse().join('/') + ')' + (d.note ? ' – ' + d.note : ''), t.id, me.id, 'giao_viec');
          notify(followers(t).concat([t.giverId]), who + ' chuyển xử lý "' + t.title + '" cho ' + to.name, t.id, me.id, 'theo_doi');
          break;
        case 'submit':
          if (t.assigneeId !== me.id) err('Chỉ người chủ trì xử lý báo hoàn thành. Tổ trưởng, lãnh đạo Phòng duyệt kết quả khi người chủ trì báo.');
          if (t.status !== 'chua' && t.status !== 'dang') err('Không thể báo hoàn thành.');
          var openKids = store.all('Tasks').filter(function (o) { return o.parentId === t.id && o.status !== 'xong' && o.status !== 'huy'; });
          if (openKids.length) err('Còn ' + openKids.length + ' phần việc chưa hoàn thành (' + openKids.map(function (o) { return o.code; }).join(', ') + '). Duyệt xong các phần việc, tổng hợp sản phẩm rồi mới báo hoàn thành việc chính.');
          t.progress = 100; t.submittedAt = today;
          var selfPart = t.parentId && (t.giverId || t.creatorId) === me.id;
          var ladder = approvalLadder(t, userById).filter(function (id) { return id !== me.id; });
          var approvers = ladder.length ? [ladder[0]] : approversOf(t).filter(function (id) { return id !== me.id; });
          if (selfPart || !approvers.length || (!ladder.length && isLead(me))) {
            t.status = 'xong'; t.doneDate = today; t.approvedBy = me.id; t.score = defaultScore(t, st); t.pendingApprover = '';
            log(t.id, me.id, 'status', 'Hoàn thành' + (d.note ? ': ' + d.note : ''), flow('Hoàn thành', {}));
            notify(followers(t), who + ' đã hoàn thành: ' + t.title, t.id, me.id, 'theo_doi');
            childEvent(t, me, 'Hoàn thành phần việc');
          } else {
            t.status = 'cho_duyet'; t.pendingApprover = ladder.length ? ladder[0] : '';
            log(t.id, me.id, 'status', 'Báo hoàn thành, chờ duyệt' + (d.note ? ': ' + d.note : ''), flow('Báo cáo kết quả', { duyet: approvers }));
            notify(approvers, who + ' báo hoàn thành: ' + t.title, t.id, me.id, 'cho_duyet');
            notify(followers(t), who + ' báo hoàn thành: ' + t.title, t.id, me.id, 'theo_doi');
            childEvent(t, me, 'Báo cáo phần việc');
          }
          break;
        case 'approve':
          if (!canApprove(me, t, userById(t.creatorId)) || t.status !== 'cho_duyet') err('Không có quyền duyệt việc này.');
          var lad = approvalLadder(t, userById), pos = lad.indexOf(me.id), nxt = t.pendingApprover && pos >= 0 ? lad[pos + 1] : null;
          if (nxt) { /* Duyệt cấp trung gian, trình cấp trên */
            t.pendingApprover = nxt;
            var nu = userById(nxt);
            log(t.id, me.id, 'status', 'Duyệt, trình ' + (nu ? nu.name : '') + (d.note ? ': ' + d.note : ''), flow('Duyệt, trình lên', { duyet: [nxt] }));
            notify([nxt], who + ' đã duyệt, trình anh/chị duyệt: ' + t.title, t.id, me.id, 'cho_duyet');
            notify([t.assigneeId].concat(followers(t)), who + ' đã duyệt kết quả, trình ' + (nu ? nu.name : 'cấp trên') + ': ' + t.title, t.id, me.id, 'theo_doi');
            break;
          }
          t.status = 'xong'; t.doneDate = t.submittedAt || today; t.approvedBy = me.id; t.pendingApprover = '';
          t.score = d.score != null && d.score !== '' ? Math.max(0, Math.min(100, Number(d.score))) : defaultScore(t, st);
          log(t.id, me.id, 'status', 'Duyệt hoàn thành, điểm ' + t.score + (d.note ? ': ' + d.note : ''), flow('Duyệt hoàn thành (' + t.score + ' điểm)', { chu_tri: [t.assigneeId] }));
          notify(involved(t).concat(followers(t)), who + ' đã duyệt hoàn thành: ' + t.title + ' (' + t.score + ' điểm)', t.id, me.id, 'duyet');
          childEvent(t, me, 'Duyệt phần việc');
          break;
        case 'return':
          if (!canApprove(me, t, userById(t.creatorId)) || t.status !== 'cho_duyet') err('Không có quyền trả lại việc này.');
          t.status = 'dang'; t.progress = Math.min(t.progress || 0, 90); t.submittedAt = ''; t.pendingApprover = '';
          log(t.id, me.id, 'status', 'Trả lại để hoàn thiện' + (d.note ? ': ' + d.note : ''), flow('Trả lại', { chu_tri: [t.assigneeId], de_biet: (t.handlers || []).filter(function (id) { return id !== me.id; }) }));
          notify([t.assigneeId], who + ' trả lại: ' + t.title + (d.note ? ' – ' + d.note : ''), t.id, me.id, 'tra_lai');
          notify((t.handlers || []).concat(followers(t)), who + ' trả lại "' + t.title + '" để hoàn thiện' + (d.note ? ': ' + d.note : ''), t.id, me.id, 'theo_doi');
          childEvent(t, me, 'Trả lại phần việc');
          break;
        case 'reopen':
          if (!canApprove(me, t) || t.status !== 'xong') err('Không thể mở lại.');
          t.status = 'dang'; t.doneDate = ''; t.submittedAt = ''; t.score = null; t.progress = 90; t.pendingApprover = '';
          log(t.id, me.id, 'status', 'Mở lại công việc' + (d.note ? ': ' + d.note : ''));
          notify([t.assigneeId], who + ' mở lại: ' + t.title, t.id, me.id, 'tra_lai');
          break;
        case 'accept': /* Duyệt đề xuất: việc tự chuyển sang triển khai */
          if (t.status !== 'de_xuat') err('Việc không ở trạng thái đề xuất.');
          if (!canApprove(me, t, userById(t.creatorId))) err('Không có quyền duyệt đề xuất này.');
          var asg = userById(d.assigneeId || t.assigneeId);
          if (!asg || !asg.active) err('Người thực hiện không hợp lệ.');
          if (asg.id !== t.assigneeId && !canAssignTo(me, asg)) err('Không có quyền giao việc cho người này.');
          t.assigneeId = asg.id;
          t.collaborators = (t.collaborators || []).filter(function (id) { return id !== asg.id; });
          if (d.dueDate) t.dueDate = d.dueDate;
          if (d.priority) t.priority = d.priority;
          if (!t.startDate || t.startDate < today) t.startDate = today;
          if (t.dueDate < t.startDate) err('Hạn hoàn thành phải từ hôm nay trở đi.');
          t.status = t.startDate <= today ? 'dang' : 'chua';
          t.giverId = me.id;
          log(t.id, me.id, 'status', 'Duyệt đề xuất, triển khai: ' + asg.name + ' thực hiện, hạn ' + t.dueDate.split('-').reverse().join('/') + (d.note ? '. Ý kiến: ' + d.note : ''), flow('Duyệt đề xuất, giao việc', { chu_tri: [t.assigneeId], phoi_hop: t.collaborators }));
          notify([t.creatorId], who + ' đã duyệt đề xuất "' + t.title + '". Việc đã chuyển sang triển khai' + (asg.id !== t.creatorId ? ', giao ' + asg.name + ' thực hiện' : '') + ', hạn ' + t.dueDate.split('-').reverse().join('/') + '.', t.id, me.id, 'duyet');
          notify([t.assigneeId].concat(t.collaborators || []).filter(function (id) { return id !== t.creatorId; }), who + ' giao việc: ' + t.title + ' (hạn ' + t.dueDate.split('-').reverse().join('/') + ')', t.id, me.id, 'giao_viec');
          break;
        case 'revise': /* Yêu cầu người đề xuất chỉnh sửa, đề xuất vẫn chờ duyệt */
          if (t.status !== 'de_xuat' || !canApprove(me, t, userById(t.creatorId))) err('Không có quyền với đề xuất này.');
          if (!String(d.note || '').trim()) err('Chưa nhập nội dung cần chỉnh sửa.');
          log(t.id, me.id, 'status', 'Yêu cầu chỉnh sửa đề xuất: ' + d.note);
          notify([t.creatorId], who + ' đề nghị chỉnh sửa đề xuất "' + t.title + '": ' + d.note, t.id, me.id, 'tra_lai');
          break;
        case 'reject':
          if (t.status !== 'de_xuat' || !canApprove(me, t, userById(t.creatorId))) err('Không có quyền với đề xuất này.');
          if (!String(d.note || '').trim()) err('Chưa nhập lý do không duyệt.');
          t.status = 'huy';
          log(t.id, me.id, 'status', 'Không duyệt đề xuất: ' + d.note);
          notify([t.creatorId], who + ' không duyệt đề xuất "' + t.title + '": ' + d.note, t.id, me.id, 'tra_lai');
          break;
        case 'withdraw':
          if (t.status !== 'de_xuat' || t.creatorId !== me.id) err('Chỉ người đề xuất rút được đề xuất chưa duyệt.');
          t.status = 'huy';
          log(t.id, me.id, 'status', 'Rút đề xuất' + (d.note ? ': ' + d.note : ''));
          break;
        case 'cancel':
          if (!canManage(me, t) && !(t.status === 'de_xuat' && canApprove(me, t, userById(t.creatorId)))) err('Không có quyền hủy việc này.');
          t.status = 'huy';
          log(t.id, me.id, 'status', (d.note ? 'Hủy: ' + d.note : 'Hủy công việc'));
          notify(involved(t), who + ' đã hủy: ' + t.title, t.id, me.id, 'huy');
          break;
        case 'restore':
          if (!canManage(me, t) || t.status !== 'huy') err('Không thể khôi phục.');
          t.status = t.progress > 0 || !t.startDate || t.startDate <= today ? 'dang' : 'chua';
          log(t.id, me.id, 'status', 'Khôi phục công việc');
          break;
        default: err('Thao tác không hợp lệ.');
      }
      t.updatedAt = now;
      store.put('Tasks', t);
      return { task: t };
    };

    A.addComment = function (d, me) {
      var t = task(d.taskId), text = String(d.text || '').trim();
      mustView(me, t);
      if (!text) err('Chưa nhập nội dung.');
      log(t.id, me.id, 'comment', text.slice(0, 2000));
      notify(involved(t).concat(approversOf(t)), me.name + ' trao đổi ở "' + t.title + '": ' + text.slice(0, 80), t.id, me.id, 'trao_doi');
      return A.taskDetail({ id: t.id }, me);
    };

    A.addEvidence = function (d, me) {
      var t = task(d.taskId);
      if (!canWork(me, t) && (t.collaborators || []).indexOf(me.id) < 0) err('Không có quyền thêm minh chứng.');
      var url = String(d.url || '').trim(), name = String(d.name || '').trim();
      if (d.base64) {
        if (!env.saveFile) err('Bản dùng thử chưa tải tệp lên được; hãy dán đường dẫn.');
        url = env.saveFile(name || 'minh-chung', d.mime || 'application/octet-stream', d.base64, placeOf(t, 'evidence'));
      }
      if (!/^https?:\/\//i.test(url)) err('Đường dẫn minh chứng phải bắt đầu bằng http:// hoặc https://');
      t.evidence = (t.evidence || []).concat([{ id: env.uuid(), name: name || url, url: url, by: me.id, at: env.nowIso() }]);
      t.updatedAt = env.nowIso();
      store.put('Tasks', t);
      log(t.id, me.id, 'evidence', 'Thêm minh chứng: ' + (name || url));
      return { task: t };
    };

    /* Tài liệu kèm theo khi giao việc (công văn, biểu mẫu, dữ liệu gốc): người giao, lãnh đạo, tổ trưởng/tổ phó thêm */
    A.addAttachment = function (d, me) {
      var t = task(d.taskId);
      if (!canManage(me, t)) err('Chỉ người giao việc, lãnh đạo Phòng, tổ trưởng, tổ phó thêm tài liệu kèm theo.');
      var url = String(d.url || '').trim(), name = String(d.name || '').trim();
      if (d.base64) {
        if (!env.saveFile) err('Bản dùng thử chưa tải tệp lên được; hãy dán đường dẫn.');
        url = env.saveFile(name || 'tai-lieu', d.mime || 'application/octet-stream', d.base64, placeOf(t, 'attachment'));
      }
      if (!/^https?:\/\//i.test(url)) err('Đường dẫn phải bắt đầu bằng http:// hoặc https://');
      t.attachments = (t.attachments || []).concat([{ id: env.uuid(), name: name || url, url: url, by: me.id, at: env.nowIso() }]);
      t.updatedAt = env.nowIso();
      store.put('Tasks', t);
      log(t.id, me.id, 'evidence', 'Thêm tài liệu kèm theo: ' + (name || url));
      return { task: t };
    };
    A.removeAttachment = function (d, me) {
      var t = task(d.taskId);
      if (!canManage(me, t)) err('Không có quyền gỡ tài liệu này.');
      var a = (t.attachments || []).filter(function (e) { return e.id === d.id; })[0];
      if (!a) err('Không tìm thấy tài liệu.');
      t.attachments = t.attachments.filter(function (e) { return e.id !== d.id; });
      store.put('Tasks', t);
      log(t.id, me.id, 'evidence', 'Gỡ tài liệu kèm theo: ' + a.name);
      return { task: t };
    };

    A.removeEvidence = function (d, me) {
      var t = task(d.taskId);
      var ev = (t.evidence || []).filter(function (e) { return e.id === d.id; })[0];
      if (!ev) err('Không tìm thấy minh chứng.');
      if (ev.by !== me.id && !canManage(me, t)) err('Không có quyền gỡ minh chứng này.');
      t.evidence = t.evidence.filter(function (e) { return e.id !== d.id; });
      store.put('Tasks', t);
      log(t.id, me.id, 'evidence', 'Gỡ minh chứng: ' + ev.name);
      return { task: t };
    };

    A.saveNote = function (d, me) {
      var n = d.note || {};
      if (!String(n.title || '').trim() || !n.date) err('Nhập tiêu đề và ngày.');
      var cur = n.id ? store.all('Notes').filter(function (x) { return x.id === n.id && x.userId === me.id; })[0] : null;
      var o = cur || { id: env.uuid(), userId: me.id, createdAt: env.nowIso() };
      o.kind = n.kind || 'nhac_viec'; o.title = String(n.title).trim(); o.date = n.date;
      o.lunar = !!n.lunar; o.yearly = !!n.yearly; o.remindDays = n.remindDays == null ? 7 : Number(n.remindDays);
      store.put('Notes', o);
      return { note: o };
    };
    /* Lãnh đạo Phòng xóa hẳn công việc giao thử, giao trùng: xóa cả phần việc, lịch sử, trao đổi, thông báo.
       Tệp trên Google Drive giữ nguyên. */
    A.deleteTask = function (d, me) {
      if (!isLead(me)) err('Chỉ lãnh đạo Phòng xóa được công việc.');
      var t = task(d.id);
      var ids = [t.id].concat(store.all('Tasks').filter(function (o) { return o.parentId === t.id; }).map(function (o) { return o.id; }));
      function delAll(table, pick) {
        var rm = store.all(table).filter(pick).map(function (o) { return o.id; });
        if (store.delMany) store.delMany(table, rm); else rm.forEach(function (id) { store.del(table, id); });
        return rm.length;
      }
      delAll('Logs', function (o) { return ids.indexOf(o.taskId) >= 0; });
      delAll('Notifs', function (o) { return ids.indexOf(o.taskId) >= 0; });
      delAll('Tasks', function (o) { return ids.indexOf(o.id) >= 0; });
      if (t.parentId) { var p = store.all('Tasks').filter(function (o) { return o.id === t.parentId; })[0]; if (p) log(p.id, me.id, 'status', 'Xóa phần việc: ' + t.title, flow('Xóa phần việc: ' + t.title, {})); }
      return { deleted: ids };
    };
    A.deleteNote = function (d, me) {
      var n = store.all('Notes').filter(function (x) { return x.id === d.id && x.userId === me.id; })[0];
      if (!n) err('Không tìm thấy ghi chú.');
      store.del('Notes', n.id);
      return {};
    };

    A.savePlan = function (d, me) {
      if (!isLead(me) && !isTeamLead(me)) err('Chỉ lãnh đạo Phòng, tổ trưởng lập kế hoạch.');
      var p = d.plan || {};
      var cur = p.id ? store.all('Plans').filter(function (x) { return x.id === p.id; })[0] : null;
      if (cur && cur.kind === 'nam' && !isLead(me)) err('Chỉ lãnh đạo Phòng sửa kế hoạch năm học.');
      if (!cur && p.kind === 'nam' && !isLead(me)) err('Chỉ lãnh đạo Phòng lập kế hoạch năm học.');
      var o = cur || { id: env.uuid(), kind: p.kind, year: p.year, month: p.month || '', createdBy: me.id };
      if (p.status === 'ban_hanh' && !isLead(me)) err('Chỉ lãnh đạo Phòng ban hành kế hoạch.');
      o.status = p.status || o.status || 'du_thao';
      o.goal = p.goal != null ? p.goal : (o.goal || '');
      o.items = (p.items || o.items || []).map(function (it) { if (!it.id) it.id = env.uuid().slice(0, 8); return it; });
      o.updatedAt = env.nowIso();
      store.put('Plans', o);
      return { plan: o };
    };

    A.saveUser = function (d, me) {
      if (!isLead(me)) err('Chỉ lãnh đạo Phòng quản lý nhân sự.');
      var x = d.user || {};
      var uname = normEmail(x.username);
      if (!String(x.name || '').trim()) err('Chưa nhập họ và tên.');
      if (!validEmail(uname)) err('Email đăng nhập phải là email của Trường, dạng ten@uneti.edu.vn.');
      var dup = users().filter(function (u) { return String(u.username).toLowerCase() === uname && u.id !== x.id; })[0];
      if (dup) err('Email này đã có tài khoản.');
      var u = x.id ? userById(x.id) : null, temp = null;
      if (!u) {
        temp = String(settings().matKhauMacDinh || '1111');
        var salt = env.uuid();
        u = { id: env.uuid(), salt: salt, passHash: hashPass(temp, salt), mustChange: true, createdAt: env.nowIso() };
      }
      if (u.id === me.id && x.role && x.role !== 'lanh_dao') err('Không tự hạ quyền của chính mình.');
      u.username = uname; u.name = String(x.name).trim(); u.role = x.role || 'chuyen_vien'; u.team = x.team || '';
      u.title = x.title || ''; u.phone = x.phone || ''; u.email = uname;
      if (x.birthday != null) u.birthday = x.birthday;
      u.active = x.active !== false; u.sort = x.sort == null ? 99 : Number(x.sort);
      u.badge = String(x.badge || '').trim().slice(0, 12);
      store.put('Users', u);
      return { user: pubUser(u, me), tempPassword: temp };
    };
    A.resetPassword = function (d, me) {
      if (!isLead(me)) err('Chỉ lãnh đạo Phòng đặt lại mật khẩu.');
      var u = userById(d.id); if (!u) err('Không tìm thấy cán bộ.');
      var temp = String(settings().matKhauMacDinh || '1111');
      u.salt = env.uuid(); u.passHash = hashPass(temp, u.salt); u.mustChange = true;
      store.put('Users', u);
      return { tempPassword: temp };
    };
    A.changePassword = function (d, me) {
      var u = userById(me.id);
      if (hashPass(String(d.old || ''), u.salt) !== u.passHash) err('Mật khẩu hiện tại không đúng.');
      var nw = String(d.password || '');
      if (nw.length < 6) err('Mật khẩu mới cần ít nhất 6 ký tự.');
      if (nw === String(settings().matKhauMacDinh || '1111')) err('Mật khẩu mới phải khác mật khẩu ban đầu.');
      u.salt = env.uuid(); u.passHash = hashPass(nw, u.salt); u.mustChange = false;
      store.put('Users', u);
      return { token: makeToken(u) };
    };
    A.updateProfile = function (d, me) {
      var u = userById(me.id);
      if (d.birthday != null) u.birthday = d.birthday;
      if (d.phone != null) u.phone = d.phone;
      if (d.email != null) u.email = d.email;
      store.put('Users', u);
      return { user: pubUser(u, u) };
    };
    A.readNotifs = function (d, me) {
      store.all('Notifs').forEach(function (n) {
        if (n.userId === me.id && !n.read && (!d.ids || d.ids.indexOf(n.id) >= 0)) { n.read = true; store.put('Notifs', n); }
      });
      return {};
    };
    A.saveSettings = function (d, me) {
      if (!isLead(me)) err('Chỉ lãnh đạo Phòng đổi cài đặt.');
      var s = d.settings || {};
      if (s.logo != null) {
        var lg = String(s.logo);
        if (lg && !/^data:image\/(png|webp|jpeg);base64,/.test(lg)) err('Logo phải là ảnh PNG, JPG hoặc WEBP.');
        if (lg.length > 45000) err('Ảnh logo quá lớn, hãy chọn ảnh khác.');
        setSetting('logo', lg);
      }
      ['tenPhong', 'categories', 'truMoiNgayTre', 'truToiDa', 'truQuaHan', 'matKhauMacDinh', 'zaloSang', 'zaloChieu', 'zaloNghiCuoiTuan', 'zaloNhom', 'zaloGiao'].forEach(function (k) {
        if (s[k] != null) setSetting(k, s[k]);
      });
      ['zaloGioSang', 'zaloGioChieu'].forEach(function (k) {
        if (s[k] == null) return;
        var g = String(s[k]), sang = k === 'zaloGioSang';
        if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(g)) err('Giờ nhắc không hợp lệ.');
        if (sang ? (g < '05:00' || g > '11:59') : (g < '12:00' || g > '21:00')) err(sang ? 'Giờ nhắc buổi sáng: từ 05:00 đến 11:59.' : 'Giờ nhắc buổi chiều: từ 12:00 đến 21:00.');
        setSetting(k, g);
      });
      return { settings: settings() };
    };

    A.registerDevice = function (d, me) {
      var tok = String(d.token || '').trim();
      if (tok.length < 20) err('Mã thiết bị không hợp lệ.');
      var id = sha256(tok).slice(0, 32);
      store.put('Devices', { id: id, userId: me.id, token: tok, ua: String(d.ua || '').slice(0, 120), at: env.nowIso() });
      return { ok: 1 };
    };
    A.unregisterDevice = function (d, me) {
      var id = sha256(String(d.token || '').trim()).slice(0, 32);
      var dv = store.all('Devices').filter(function (x) { return x.id === id && x.userId === me.id; })[0];
      if (dv) store.del('Devices', dv.id);
      return { ok: 1 };
    };
    A.testPush = function (d, me) {
      if (!env.push) err('Máy chủ chưa cấu hình Firebase.');
      var devs = store.all('Devices').filter(function (x) { return x.userId === me.id; });
      if (!devs.length) err('Thiết bị này chưa đăng ký nhận thông báo. Hãy bật Thông báo trên thiết bị trước.');
      pushQueue.push({ userId: me.id, text: 'Thông báo thử: thiết bị đã nhận được thông báo từ máy chủ.', taskId: '', kind: 'he_thong' });
      return { devices: devs.length };
    };

    /* Ghi tệp đã tải vào việc: tài liệu kèm theo hoặc minh chứng */
    function canFile(me, t, target) {
      if (target === 'attachment') return canManage(me, t);
      return canWork(me, t) || (t.collaborators || []).indexOf(me.id) >= 0;
    }
    function addFileEntry(t, target, name, url, me) {
      var e = { id: env.uuid(), name: name || url, url: url, by: me.id, at: env.nowIso() };
      if (target === 'attachment') t.attachments = (t.attachments || []).concat([e]); else t.evidence = (t.evidence || []).concat([e]);
      t.updatedAt = env.nowIso();
      store.put('Tasks', t);
      log(t.id, me.id, 'evidence', (target === 'attachment' ? 'Thêm tài liệu kèm theo: ' : 'Thêm minh chứng: ') + (name || url));
    }
    var MAX_FILE = 50 * 1024 * 1024, CHUNK = 4 * 1024 * 1024;
    /* Tải tệp lớn: mở phiên tải lên Drive, gửi từng phần 4 MB */
    A.uploadStart = function (d, me) {
      if (!env.uploadStart) err('Bản dùng thử chưa tải tệp lên được; hãy dán đường dẫn.');
      var t = task(d.taskId), target = d.target === 'attachment' ? 'attachment' : 'evidence';
      if (!canFile(me, t, target)) err('Không có quyền thêm tệp vào việc này.');
      var size = Number(d.size) || 0, name = String(d.name || 'tep').slice(0, 200), mime = d.mime || 'application/octet-stream';
      if (size <= 0) err('Tệp rỗng.');
      if (size > MAX_FILE) err('Tệp lớn hơn 50 MB; hãy đưa lên Google Drive rồi dán link.');
      var session = env.uploadStart(name, mime, size, placeOf(t, target));
      var id = env.uuid();
      env.cache.put('up_' + id, JSON.stringify({ u: me.id, t: t.id, g: target, n: name, m: mime, z: size, s: session }));
      return { uploadId: id, chunk: CHUNK };
    };
    A.uploadChunk = function (d, me) {
      var raw = env.cache && env.cache.get('up_' + d.uploadId);
      if (!raw) err('Phiên tải tệp đã hết hạn, hãy tải lại.');
      var m = JSON.parse(raw);
      if (m.u !== me.id) err('Phiên tải tệp không hợp lệ.');
      var r = env.uploadChunk(m.s, Number(d.offset) || 0, d.data, m.z, m.m);
      if (!r.done) return { done: false };
      env.cache.remove('up_' + d.uploadId);
      var t = task(m.t);
      addFileEntry(t, m.g, m.n, r.url, me);
      return { done: true, task: t };
    };

    /* Nhắc hạn hằng ngày: sắp đến hạn (còn 2, 1, 0 ngày), quá hạn (ngày đầu và mỗi 3 ngày), chờ duyệt lâu */
    function remind(today) {
      uMemo = null;
      today = today || env.today();
      if (getSetting('nhacCuoi') === today) return { skipped: true, count: 0 };
      var n = 0;
      store.all('Tasks').forEach(function (t) {
        if (t.status === 'chua' && (!t.startDate || t.startDate <= today)) { t.status = 'dang'; store.put('Tasks', t); }
        if (!t.dueDate) return;
        var who = [t.assigneeId].concat(t.collaborators || []);
        if (t.status === 'chua' || t.status === 'dang') {
          var dd = dayDiff(today, t.innerDue || t.dueDate);
          if (t.innerDue && t.innerDue < t.dueDate) {
            var dm = dayDiff(today, t.dueDate);
            if (dm < 0 && (dm === -1 || (-dm) % 3 === 0)) { notify([t.giverId || t.creatorId], 'Quá hạn ' + (-dm) + ' ngày: ' + t.title + ' (' + t.progress + '%)', t.id, null, 'qua_han'); n++; }
          }
          if (dd >= 0 && dd <= 3) {
            notify(who, (dd === 0 ? 'Hôm nay đến hạn: ' : dd === 1 ? 'Ngày mai đến hạn: ' : 'Còn ' + dd + ' ngày đến hạn: ') + t.title + ' (' + t.progress + '%)', t.id, null, 'sap_han'); n++;
          } else if (dd < 0 && (dd === -1 || (-dd) % 3 === 0)) {
            notify(who.concat(t.innerDue ? [] : [t.giverId || t.creatorId], t.handlers || []), 'Quá hạn ' + (-dd) + ' ngày: ' + t.title + ' (' + t.progress + '%)', t.id, null, 'qua_han'); n++;
          }
        } else if (t.status === 'de_xuat' && t.createdAt) {
          var wd = dayDiff(String(t.createdAt).slice(0, 10), today);
          if (wd >= 2 && wd % 2 === 0) { notify(proposalApprovers(t), 'Đề xuất chờ bạn duyệt đã ' + wd + ' ngày: ' + t.title, t.id, null, 'de_xuat'); n++; }
        } else if (t.status === 'cho_duyet' && t.submittedAt) {
          var w = dayDiff(t.submittedAt, today);
          if (w >= 2 && w % 2 === 0) { notify(t.pendingApprover ? [t.pendingApprover] : approversOf(t), 'Việc chờ bạn duyệt đã ' + w + ' ngày: ' + t.title, t.id, null, 'cho_duyet'); n++; }
        }
      });
      setSetting('nhacCuoi', today);
      try { flushPush(); } catch (e) { }
      if (store.flush) store.flush();
      return { skipped: false, count: n };
    }

    Object.keys(A_zalo).forEach(function (k) { A[k] = A_zalo[k]; });
    var PUBLIC = { login: 1, register: 1 };
    function handle(req) {
      try {
        uMemo = null;
        var fn = A[req && req.action];
        if (!fn) err('Thao tác không hợp lệ.');
        var me = PUBLIC[req.action] ? null : auth(req.token);
        pushQueue = [];
        var out = fn(req.data || {}, me);
        try { var sent = flushPush(); if (req.action === 'testPush') out.sent = sent; }
        catch (pe) { if (req.action === 'testPush') err('Gửi qua Firebase lỗi: ' + (pe && pe.message || pe)); }
        if (store.flush) store.flush();
        return { ok: true, data: out };
      } catch (e) {
        if (e && e.message === 'AUTH') return { ok: false, auth: true, error: 'Phiên đăng nhập đã hết, vui lòng đăng nhập lại.' };
        return { ok: false, error: e && e.userError ? e.message : 'Lỗi máy chủ: ' + (e && e.message || e) };
      }
    }

    /* Khởi tạo dữ liệu ban đầu: tài khoản lãnh đạo Phòng + kế hoạch năm học có 09 nhiệm vụ trọng tâm */
    function seed(opts) {
      opts = opts || {};
      secret();
      var created = null;
      if (!users().length) {
        var salt = env.uuid();
        var pass = opts.password || '1111';
        var mail = normEmail(opts.username || 'truongphong');
        store.put('Users', {
          id: env.uuid(), username: mail, salt: salt, passHash: hashPass(pass, salt),
          name: opts.name || 'Trưởng phòng Đào tạo', role: 'lanh_dao', team: '', title: 'Trưởng phòng',
          birthday: '', phone: '', email: mail, active: true, mustChange: true, sort: 1, createdAt: env.nowIso()
        });
        created = { username: mail, password: pass };
      }
      if (!store.all('Plans').length) {
        store.put('Plans', {
          id: env.uuid(), kind: 'nam', year: '2026-2027', month: '', status: 'du_thao', createdBy: '',
          goal: 'Đổi mới toàn diện, chuyển đổi số để đáp ứng nhu cầu xã hội; trọng tâm công tác đào tạo là chuẩn hóa và số hóa.',
          items: NHIEM_VU_2026.map(function (x) { return clone(x); }), updatedAt: env.nowIso()
        });
      }
      return created;
    }

    return { handle: handle, seed: seed, remind: remind, actions: A, deliver: deliver, dropDevices: dropDevices, groupDigest: groupDigest, zaloDenGio: zaloDenGio, zaloRieng: zaloRieng, zaloMessage: zaloMessage, settings: settings };
  }

  var KIND_TITLE = { giao_viec: 'Việc mới', theo_doi: 'Theo dõi công việc', de_xuat: 'Đề xuất việc', sap_han: 'Sắp đến hạn', qua_han: 'Cảnh báo quá hạn', cho_duyet: 'Chờ duyệt',
    duyet: 'Đã duyệt', tra_lai: 'Bị trả lại', trao_doi: 'Trao đổi', doi_han: 'Đổi hạn', huy: 'Việc bị hủy', nhan_su: 'Tài khoản', he_thong: 'Công việc Phòng Đào tạo' };

  var NHIEM_VU_2026 = [
    { id: 'nv111', code: '1.1.1', team: 'to1', deadline: '2027-02-28', title: 'Mở các CTĐT lĩnh vực kỹ thuật; chuẩn bị điều kiện mở CTĐT Ngôn ngữ Trung Quốc',
      milestones: '30/9 rà soát nhu cầu, điều kiện; 31/10 tổ xây dựng CTĐT; 30/11 Khoa dự thảo mục tiêu, CĐR, cấu trúc, ma trận; 31/12 lấy ý kiến chuyên gia, doanh nghiệp, người học; 31/01 rà soát năng lực theo TT 54, thẩm định; 28/02 hoàn thiện hồ sơ, trình' },
    { id: 'nv112', code: '1.1.2', team: 'to1', deadline: '2027-05-24', title: 'Phương án thí điểm 2–3 CTĐT giảng dạy một số học phần chuyên môn bằng tiếng Anh',
      milestones: '30/9 tiêu chí lựa chọn; 31/10 Khoa Ngoại ngữ khảo sát năng lực; 31/12 chọn CTĐT, học phần, giảng viên; 28/02 đề cương, học liệu song ngữ, rubric; 31/3 góp ý, tập huấn, kiểm tra điều kiện; 24/5 trình phê duyệt' },
    { id: 'nv113', code: '1.1.3', team: 'to2', deadline: '2027-05-24', title: 'Phát triển 1–3 CTĐT hợp tác chuyên sâu với doanh nghiệp',
      milestones: '30/9 chọn CTĐT; 31/10 mô hình hợp tác từng CTĐT; 31/12 Khoa xác định học phần, dự án, thực tập tại doanh nghiệp; 28/02 kế hoạch chi tiết; 31/3 thỏa thuận, kế hoạch lớp thí điểm; 24/5 trình phê duyệt' },
    { id: 'nv121', code: '1.2.1', team: '', deadline: '2027-03-31', title: 'Rà soát, chuẩn hóa quy trình nghiệp vụ đào tạo; lộ trình số hóa quy trình lõi',
      milestones: '30/9 danh mục quy trình; 31/10 phân loại, điểm nghẽn; 30/11 chuẩn hóa theo mẫu thống nhất; 31/01 lấy ý kiến, trình ban hành, chuyển yêu cầu số hóa cho Phòng CNTT; 31/3 ban hành bộ quy trình' },
    { id: 'nv122', code: '1.2.2', team: 'to2', deadline: '2027-05-24', title: 'Chuẩn hóa cơ chế quản lý, dữ liệu và minh chứng hợp tác doanh nghiệp trong đào tạo',
      milestones: '30/9 rà soát hiện trạng; 31/10 chuẩn hóa CSDL doanh nghiệp; 31/12 quy trình quản lý HTDN; 28/02 bộ biểu mẫu dùng chung; 31/3 thí điểm; 24/5 tổng kết, bảng chỉ số HTDN' },
    { id: 'nv123', code: '1.2.3', team: 'to1', deadline: '2027-03-31', title: 'Đổi mới triển khai CĐR tiếng Anh: phân tầng, cảnh báo sớm, hỗ trợ đúng nhóm sinh viên',
      milestones: '30/9 rà soát quy định, dữ liệu; 31/10 phân nhóm sinh viên; 31/12 lộ trình hỗ trợ, kế hoạch mở lớp, cơ chế cảnh báo; 28/02 thí điểm cảnh báo, tư vấn; 31/3 áp dụng toàn bộ' },
    { id: 'nv131', code: '1.3.1', team: 'to1', deadline: '2027-04-30', title: 'Thí điểm phần mềm/module quản lý, tổng hợp, khai thác dữ liệu CĐR CTĐT',
      milestones: '31/10 phương án thiết kế, rà soát các file Excel đang dùng; 31/12 chuẩn hóa cấu trúc dữ liệu, mẫu import; 28/02 Phòng CNTT cấu hình, thử nghiệm; 31/3 chạy thử, so với Excel thủ công; 30/4 hoàn thiện, hướng dẫn vận hành' },
    { id: 'nv132', code: '1.3.2', team: 'to1', deadline: '2027-02-28', title: 'Công cụ dữ liệu, cảnh báo CĐR tiếng Anh phục vụ cơ chế phân tầng',
      milestones: '30/9 cấu trúc dữ liệu; 31/10 chuẩn hóa, đối chiếu dữ liệu các đơn vị; 31/12 Phòng CNTT thiết kế dashboard cảnh báo; 31/01 chạy thử dữ liệu thật; 28/02 công bố hướng dẫn khai thác' },
    { id: 'nv133', code: '1.3.3', team: 'to1', deadline: '2027-05-31', title: 'Số hóa dữ liệu sổ gốc văn bằng, chứng chỉ; thí điểm cấp văn bằng số',
      milestones: '30/9 số hóa, đối soát dữ liệu đến năm 2026; 30/11 dữ liệu từ năm 2015 trở về trước; 30/4 thí điểm cấp văn bằng số cho một đợt; 31/5 đánh giá, trình triển khai chính thức' }
  ];

  return {
    VERSION: VERSION, SCHEMA: SCHEMA, ROLES: ROLES, TEAMS: TEAMS, STATUS: STATUS, PRIORITY: PRIORITY,
    DEFAULT_SETTINGS: DEFAULT_SETTINGS, NHIEM_VU_2026: NHIEM_VU_2026,
    KIND_TITLE: KIND_TITLE, DOMAIN: DOMAIN, normEmail: normEmail, validEmail: validEmail,
    sha256: sha256, hashPass: hashPass, toRow: toRow, fromRow: fromRow, isoDate: isoDate, dayDiff: dayDiff,
    isLead: isLead, isTeamLead: isTeamLead, canAssignTo: canAssignTo, canManage: canManage, canApprove: canApprove, canView: canView, approvalLadder: approvalLadder, normTitle: normTitle,
    canWork: canWork, effStatus: effStatus, defaultScore: defaultScore, createCore: createCore
  };
})();
if (typeof module !== 'undefined') module.exports = PDT;
