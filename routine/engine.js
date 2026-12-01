/* 이도 하루 일과표 · 계산 엔진
 * 5개월 아기 기준: 수유 5회(텀 180~195분), 낮잠 4회(총 160~180분), 깨시 120~135분,
 * 막수 20:00 고정, 밤잠 20:30 목표. 모든 값은 '자정부터 지난 분' 정수로 계산한다.
 * 브라우저(window.RoutineEngine)와 Node(require) 양쪽에서 쓸 수 있다.
 */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.RoutineEngine = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var DEFAULTS = {
    feedCount: 5,
    feedGapMin: 180,
    feedGapMax: 195,
    lastFeed: '20:00',
    night: '20:30',
    wwMin: 120,
    wwMax: 135,
    napCount: 4,
    napTargetMin: 160,
    napTargetMax: 180,
    napBase: [50, 60, 35, 20],      // 낮잠1~4 기본 길이(합 165분)
    napMin: [20, 20, 20, 15],
    napMax: [95, 95, 95, 25],
    bathDur: 20,
    bathBuffer: 15
  };

  /* ---------- 작은 도구 ---------- */
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }
  function clampInt(v, lo, hi, dflt) {
    var n = Number(v);
    if (!isFinite(n)) return dflt;
    return Math.round(clamp(n, lo, hi));
  }
  function sumArr(a) { var t = 0; for (var i = 0; i < a.length; i++) t += a[i]; return t; }

  function parseTime(v) {
    if (v === null || v === undefined) return null;
    var s = String(v).trim();
    if (!s) return null;
    var m = /^(\d{1,2})\s*[:.]?\s*(\d{2})$/.exec(s);
    if (!m) return null;
    var h = parseInt(m[1], 10), mi = parseInt(m[2], 10);
    if (!(h >= 0 && h <= 23 && mi >= 0 && mi <= 59)) return null;
    return h * 60 + mi;
  }

  function fmt(min) {
    if (min === null || min === undefined || !isFinite(min)) return '--:--';
    var v = Math.round(min) % 1440;
    if (v < 0) v += 1440;
    return pad2(Math.floor(v / 60)) + ':' + pad2(v % 60);
  }

  function fmtDur(min) {
    if (min === null || min === undefined || !isFinite(min)) return '-';
    var v = Math.round(Math.abs(min));
    var h = Math.floor(v / 60), m = v % 60;
    if (h && m) return h + '시간 ' + m + '분';
    if (h) return h + '시간';
    return m + '분';
  }

  function normSettings(raw) {
    var r = raw || {};
    var s = {};
    s.feedCount = clampInt(r.feedCount, 3, 7, DEFAULTS.feedCount);
    s.feedGapMin = clampInt(r.feedGapMin, 90, 300, DEFAULTS.feedGapMin);
    s.feedGapMax = Math.max(s.feedGapMin + 5, clampInt(r.feedGapMax, 100, 360, DEFAULTS.feedGapMax));
    s.lastFeed = parseTime(r.lastFeed);
    if (s.lastFeed === null) s.lastFeed = parseTime(DEFAULTS.lastFeed);
    s.night = parseTime(r.night);
    if (s.night === null) s.night = parseTime(DEFAULTS.night);
    s.wwMin = clampInt(r.wwMin, 60, 300, DEFAULTS.wwMin);
    s.wwMax = Math.max(s.wwMin + 10, clampInt(r.wwMax, 70, 360, DEFAULTS.wwMax));
    s.napCount = clampInt(r.napCount, 2, 5, DEFAULTS.napCount);
    s.napTargetMin = DEFAULTS.napTargetMin;
    s.napTargetMax = DEFAULTS.napTargetMax;
    s.napBase = DEFAULTS.napBase.slice();
    s.napMin = DEFAULTS.napMin.slice();
    s.napMax = DEFAULTS.napMax.slice();
    s.bathDur = clampInt(r.bathDur, 5, 40, DEFAULTS.bathDur);
    s.bathBuffer = clampInt(r.bathBuffer, 0, 60, DEFAULTS.bathBuffer);
    if (s.night <= s.lastFeed) s.night = s.lastFeed + 30;
    return s;
  }

  function normFeedLocks(raw, n) {
    var out = new Array(n).fill(null);
    if (!raw) return out;
    for (var i = 0; i < n; i++) {
      var v = Array.isArray(raw) ? raw[i] : raw[i];
      var m = parseTime(v);
      if (m !== null) out[i] = m;
    }
    return out;
  }

  function normNapLocks(raw, n) {
    var out = new Array(n).fill(null);
    if (!raw) return out;
    for (var i = 0; i < n; i++) {
      var l = raw[i];
      if (!l) continue;
      var s = parseTime(l.start), e = parseTime(l.end);
      if (s !== null && e !== null && e > s) out[i] = { start: s, end: e };
    }
    return out;
  }

  /* 서로 모순되는 고정값(순서 뒤집힘 등)은 자동 계산으로 되돌리고 알린다. */
  function sanitizeNapLocks(locks, n, wake, night, nap1Start, warnings) {
    var out = new Array(n).fill(null);
    var prevEnd = wake;
    var prevIdx = -1;
    if (nap1Start !== null && nap1Start > wake + 20 && nap1Start < night - 180 && !locks[0]) {
      prevEnd = nap1Start + 20;
      prevIdx = 0;
    }
    for (var i = 0; i < n; i++) {
      var l = locks[i];
      if (!l) continue;
      var need = (i - prevIdx - 1) * 60;
      if (l.start < prevEnd + need + 5) {
        warnings.push({ level: 'warn', text: '낮잠 ' + (i + 1) + '을 ' + fmt(l.start) + '으로 고정했는데 앞 일과(' + fmt(prevEnd) + ')와 순서·간격이 맞지 않아 그 값은 빼고 자동으로 계산했어요.' });
        continue;
      }
      if (l.end > night - 10) {
        warnings.push({ level: 'warn', text: '낮잠 ' + (i + 1) + ' 종료(' + fmt(l.end) + ')가 밤잠 시간과 너무 가까워 그 값은 빼고 자동으로 계산했어요.' });
        continue;
      }
      out[i] = l;
      prevEnd = l.end;
      prevIdx = i;
    }
    return out;
  }

  function sanitizeFeedLocks(locks, n, wake, lastFeed, night, warnings) {
    var out = new Array(n).fill(null);
    var earliest0 = wake - 240;
    var latest0 = lastFeed - (n - 1) * 60;
    var prev = null;
    for (var i = 0; i < n; i++) {
      var v = locks[i];
      if (v === null || v === undefined) continue;
      if (i === 0) {
        if (v < earliest0 || v > latest0) {
          warnings.push({ level: 'warn', text: '첫수 ' + fmt(v) + '가 기상·막수와 너무 떨어져 있어 그 값은 빼고 계산했어요.' });
          continue;
        }
        out[0] = v; prev = v; continue;
      }
      if (i === n - 1) {
        if (prev === null) prev = wake;
        if (v < wake + 240 || v > night + 90) {
          warnings.push({ level: 'warn', text: '막수 ' + fmt(v) + '은 하루 일과를 벗어나 그 값은 빼고 계산했어요.' });
          continue;
        }
        if (v <= prev + 30) {
          warnings.push({ level: 'warn', text: '막수를 ' + fmt(v) + '으로 고정했는데 앞 수유와 너무 가까워 그 값은 빼고 계산했어요.' });
          continue;
        }
        out[n - 1] = v; continue;
      }
      if (prev === null) prev = wake;
      if (v <= prev + 20) {
        warnings.push({ level: 'warn', text: (i + 1) + '회 수유 ' + fmt(v) + '가 앞 수유보다 빠르거나 너무 가까워 그 값은 빼고 계산했어요.' });
        continue;
      }
      if (v >= lastFeed - 20) {
        warnings.push({ level: 'warn', text: (i + 1) + '회 수유 ' + fmt(v) + '가 막수와 너무 가까워 그 값은 빼고 계산했어요.' });
        continue;
      }
      out[i] = v; prev = v;
    }
    return out;
  }

  /* 낮잠 길이를 합계 target에 맞춰 늘리거나 줄인다(개별 최소·최대 안에서). */
  function scaleDurs(idxs, d, desired, mn, mx) {
    var lo = idxs.map(function (k) { return mn[k]; });
    var hi = idxs.map(function (k) { return mx[k]; });
    var minSum = sumArr(lo), maxSum = sumArr(hi);
    var target = Math.round(clamp(desired, minSum, maxSum));
    var cur = sumArr(d);
    if (cur === target) return d.slice();
    var scaled = cur > 0
      ? d.map(function (v, k) { return clamp(Math.round(v * target / cur), lo[k], hi[k]); })
      : lo.slice();
    var diff = target - sumArr(scaled);
    var guard = 0;
    while (diff !== 0 && guard++ < 800) {
      var best = -1, bestRoom = 0;
      for (var k = 0; k < scaled.length; k++) {
        var room = diff > 0 ? (hi[k] - scaled[k]) : (scaled[k] - lo[k]);
        if (room > bestRoom) { bestRoom = room; best = k; }
      }
      if (best < 0) break;
      scaled[best] += diff > 0 ? 1 : -1;
      diff += diff > 0 ? -1 : 1;
    }
    return scaled;
  }

  /* 한 구간(기상 또는 기상 직후 ~ 다음 고정 낮잠 시작/밤잠)에 낮잠들을 배치 */
  function fitSegment(startTime, endTime, idxs, ctx) {
    var base = ctx.base, mn = ctx.mn, mx = ctx.mx, S = ctx.S, warnings = ctx.warnings;
    var m = idxs.length;
    var windows = m + 1;
    var free = endTime - startTime;
    var degenerate = false;
    if (!(free > 0)) { free = windows * 30 + m * 15; degenerate = true; }

    var d = idxs.map(function (k) { return base[k]; });
    var dSum = sumArr(d);
    var ww = (free - dSum) / windows;
    var targetWW = clamp(ww, S.wwMin, S.wwMax);
    if (Math.abs(targetWW - ww) > 0.001) {
      d = scaleDurs(idxs, d, free - windows * targetWW, mn, mx);
      dSum = sumArr(d);
      ww = (free - dSum) / windows;
    }
    if (!isFinite(ww) || ww < 5) {
      d = idxs.map(function (k) { return mn[k]; });
      dSum = sumArr(d);
      ww = Math.max(1, (free - dSum) / windows);
      warnings.push({ level: 'warn', text: '고정한 시간이 서로 너무 가까워 깨시가 아주 짧게 계산됐어요. 고정을 몇 개 풀어 주세요.' });
    }
    if (degenerate) {
      warnings.push({ level: 'warn', text: '고정한 시간이 순서와 맞지 않아 일부 낮잠을 임시로 배치했어요.' });
    }

    var totalW = free - dSum;
    function cum(k) { return Math.round(totalW * k / windows); }
    var res = [];
    var t = startTime;
    for (var j = 0; j < m; j++) {
      t += cum(j + 1) - cum(j);
      var s = t, e = t + d[j];
      res.push({ start: s, end: e });
      t = e;
    }
    return res;
  }

  /* ---------- 수유 ---------- */
  function planFeeds(args) {
    var wake = args.wake, firstFeed = args.firstFeed, S = args.S, locks = args.locks, warnings = args.warnings;
    var n = S.feedCount;
    var lastFeed = S.lastFeed;
    var fixed = new Array(n).fill(null);

    fixed[0] = locks[0] !== null && locks[0] !== undefined ? locks[0] : (firstFeed !== null ? firstFeed : wake);
    fixed[n - 1] = locks[n - 1] !== null && locks[n - 1] !== undefined ? locks[n - 1] : lastFeed;
    for (var i = 1; i < n - 1; i++) {
      fixed[i] = locks[i] !== null && locks[i] !== undefined ? locks[i] : null;
    }

    if (fixed[0] >= fixed[n - 1] - 100) {
      warnings.push({ level: 'warn', text: '첫수가 막수와 너무 가까워 기상 직후로 다시 계산했어요.' });
      fixed[0] = Math.min(fixed[0], fixed[n - 1] - (n - 1) * 90);
      if (fixed[0] < 0) fixed[0] = 0;
      if (fixed[0] >= fixed[n - 1] - 100) fixed[0] = Math.max(0, fixed[n - 1] - (n - 1) * 60);
    }

    var times = new Array(n).fill(null);
    times[0] = fixed[0];
    var prevFixed = 0;
    for (var k = 1; k < n; k++) {
      if (fixed[k] === null) continue;
      var span = k - prevFixed;
      var total = fixed[k] - fixed[prevFixed];
      if (span > 1) {
        for (var j = 1; j < span; j++) {
          times[prevFixed + j] = fixed[prevFixed] + Math.round(total * j / span);
        }
      }
      times[k] = fixed[k];
      prevFixed = k;
    }
    for (var z = 0; z < n; z++) if (times[z] === null) times[z] = times[z - 1];

    // 순서 보정(입력이 뒤집힌 경우)
    var nudged = false;
    for (var q = 1; q < n; q++) {
      if (times[q] < times[q - 1] + 10) { times[q] = times[q - 1] + 10; nudged = true; }
    }
    if (nudged) {
      warnings.push({ level: 'warn', text: '수유 시간 순서가 뒤집혀 있어 앞뒤 순서대로 다시 맞췄어요.' });
    }

    var feeds = [];
    for (var f = 0; f < n; f++) {
      feeds.push({
        n: f + 1,
        time: times[f],
        gap: f === 0 ? null : times[f] - times[f - 1],
        locked: locks[f] !== null && locks[f] !== undefined,
        kind: f === 0 ? 'first' : (f === n - 1 ? 'last' : null)
      });
    }
    return feeds;
  }

  /* ---------- 낮잠 ---------- */
  var MIN_AWAKE = 10;   // 낮잠 사이 최소 깨시(분) — 0분 깨시가 생기지 않게

  function planNaps(args) {
    var locks = args.locks.slice();
    var attempts = 0;
    while (true) {
      var res = placeNapsOnce({ wake: args.wake, night: args.night, nap1Start: args.nap1Start, S: args.S, locks: locks, warnings: args.warnings });
      var bad = -1;
      for (var i = 1; i < res.length; i++) {
        if (res[i].start < res[i - 1].end + MIN_AWAKE) { bad = i; break; }
      }
      if (bad < 0) return res;
      attempts++;
      if (attempts > res.length + 3) {
        // 마지막 안전망: 순서만 강제
        for (var k = 1; k < res.length; k++) {
          if (res[k].start < res[k - 1].end + MIN_AWAKE) res[k].start = res[k - 1].end + MIN_AWAKE;
          if (res[k].end <= res[k].start) res[k].end = res[k].start + 10;
          res[k].dur = res[k].end - res[k].start;
        }
        return res;
      }
      if (locks[bad]) {
        args.warnings.push({ level: 'warn', text: '낮잠 ' + (bad + 1) + ' 고정값이 앞 일과와 겹쳐 그 값은 빼고 자동으로 계산했어요.' });
        locks[bad] = null;
        continue;
      }
      if (locks[bad - 1]) {
        args.warnings.push({ level: 'warn', text: '낮잠 ' + bad + ' 고정값이 뒤 낮잠과 겹쳐 그 값을 빼고 자동으로 계산했어요.' });
        locks[bad - 1] = null;
        continue;
      }
      // 둘 다 자동 계산인데 겹쳤다면 뒤 낮잠을 밀어낸다
      args.warnings.push({ level: 'warn', text: '낮잠 시간이 서로 겹쳐 뒤 낮잠을 조금 밀었어요.' });
      res[bad].start = res[bad - 1].end + MIN_AWAKE;
      if (res[bad].end <= res[bad].start) res[bad].end = res[bad].start + 10;
      for (var z = bad; z < res.length; z++) res[z].dur = res[z].end - res[z].start;
      return res;
    }
  }

  function placeNapsOnce(args) {
    var wake = args.wake, night = args.night, nap1Start = args.nap1Start, S = args.S,
      locks = args.locks, warnings = args.warnings;
    var n = S.napCount;
    var base = [], mn = [], mx = [];
    for (var i = 0; i < n; i++) {
      base.push(S.napBase[i] !== undefined ? S.napBase[i] : 40);
      mn.push(S.napMin[i] !== undefined ? S.napMin[i] : 20);
      mx.push(S.napMax[i] !== undefined ? S.napMax[i] : 90);
    }

    var out = new Array(n).fill(null);
    var locked = new Array(n).fill(false);
    for (var l = 0; l < n; l++) {
      if (locks[l]) { out[l] = { start: locks[l].start, end: locks[l].end }; locked[l] = true; }
    }

    var startIdx = 0, t = wake;
    if (!locked[0] && nap1Start !== null) {
      var ok = nap1Start > wake + 20 && nap1Start < night - 180;
      if (!ok) {
        warnings.push({ level: 'info', text: '첫 낮잠 시간(' + fmt(nap1Start) + ')이 기상·밤잠과 너무 가까워 자동 계산으로 바꿨어요.' });
      } else {
        var otherSum = 0;
        for (var o = 1; o < n; o++) otherSum += locked[o] ? (out[o].end - out[o].start) : base[o];
        var wwIdeal = clamp((night - wake - sumArr(base)) / (n + 1), S.wwMin, S.wwMax);
        var d1 = clamp(Math.round(night - nap1Start - otherSum - n * wwIdeal), mn[0], mx[0]);
        // 뒤에 고정된 낮잠이 있으면 그 전에 끝나게
        for (var nx = 1; nx < n; nx++) {
          if (locked[nx]) { d1 = Math.min(d1, out[nx].start - nap1Start - 5); break; }
        }
        d1 = Math.max(mn[0], d1);
        out[0] = { start: nap1Start, end: nap1Start + d1 };
        startIdx = 1;
        t = out[0].end;
      }
    } else if (locked[0] && nap1Start !== null) {
      warnings.push({ level: 'info', text: '낮잠 1은 고정한 실제 시간을 그대로 썼어요.' });
    }

    var idx = startIdx;
    while (idx < n) {
      if (locked[idx]) { t = out[idx].end; idx++; continue; }
      var j = idx;
      while (j < n && !locked[j]) j++;
      var idxs = [];
      for (var k = idx; k < j; k++) idxs.push(k);
      var segEnd = j < n ? out[j].start : night;
      var placed = fitSegment(t, segEnd, idxs, { base: base, mn: mn, mx: mx, S: S, warnings: warnings });
      for (var q = 0; q < idxs.length; q++) out[idxs[q]] = placed[q];
      t = placed[placed.length - 1].end;
      idx = j;
    }

    // 안전 보정: 길이 0 방지, 고정 낮잠끼리 겹침 방지
    for (var a = 0; a < n; a++) {
      if (!out[a]) continue;
      if (out[a].end <= out[a].start) out[a].end = out[a].start + (mn[a] || 10);
    }
    for (var b = 1; b < n; b++) {
      if (!out[b - 1] || !out[b]) continue;
      if (out[b].start < out[b - 1].end + MIN_AWAKE) {
        if (!locked[b]) {
          out[b].start = out[b - 1].end + MIN_AWAKE;
          if (out[b].end <= out[b].start) out[b].end = out[b].start + 10;
        } else if (!locked[b - 1]) {
          out[b - 1].end = Math.max(out[b - 1].start + 10, out[b].start - MIN_AWAKE);
        }
      }
    }

    var naps = [];
    for (var r = 0; r < n; r++) {
      naps.push({
        n: r + 1,
        start: out[r].start,
        end: out[r].end,
        dur: out[r].end - out[r].start,
        locked: locked[r]
      });
    }
    return naps;
  }

  /* ---------- 전체 ---------- */
  function buildPlan(input) {
    var inp = input || {};
    var S = normSettings(inp.settings);
    var warnings = [];
    var notes = [];

    var wakeRaw = parseTime(inp.wake);
    var wake = wakeRaw === null ? 7 * 60 + 30 : wakeRaw;
    if (inp.wake && wakeRaw === null) {
      warnings.push({ level: 'info', text: '기상 시간을 읽지 못해 07:30으로 계산했어요.' });
    }
    var nap1StartRaw = parseTime(inp.nap1Start);
    // 하루 길이가 말이 되지 않는 기상 시간은 07:30 기준으로 되돌린다
    if (S.night - wake < 540 || S.night - wake > 990) {
      warnings.push({ level: 'warn', text: '기상 ' + fmt(wake) + '은 밤잠 ' + fmt(S.night) + '과 하루로 이어지지 않아 기상 07:30 기준으로 계산했어요.' });
      wake = S.night - 780;
      if (wake < 0) wake += 1440;
    }

    var firstFeed = parseTime(inp.firstFeed);
    var nap1Start = nap1StartRaw;
    var feedLocks = sanitizeFeedLocks(normFeedLocks(inp.feedLocks, S.feedCount), S.feedCount, wake, S.lastFeed, S.night, warnings);
    var napLocks = sanitizeNapLocks(normNapLocks(inp.napLocks, S.napCount), S.napCount, wake, S.night, nap1Start, warnings);

    // 1) 수유
    var feeds = planFeeds({ wake: wake, firstFeed: firstFeed, S: S, locks: feedLocks, warnings: warnings });

    // 2) 낮잠 (밤잠 목표를 끝점으로 배치)
    var naps = planNaps({ wake: wake, night: S.night, nap1Start: nap1Start, S: S, locks: napLocks, warnings: warnings });

    // 3) 밤잠: 목표 시각을 지키되 막수·마지막 낮잠과 겹치면 뒤로 민다
    var nightStart = S.night;
    var lastFeed = feeds[feeds.length - 1].time;
    if (nightStart < lastFeed + 10) {
      nightStart = lastFeed + 10;
      warnings.push({ level: 'warn', text: '막수(' + fmt(lastFeed) + ')와 밤잠이 너무 가까워 밤잠을 ' + fmt(nightStart) + '으로 미뤘어요.' });
    }
    var lastNap = naps[naps.length - 1];
    if (lastNap && nightStart < lastNap.end + 15) {
      nightStart = lastNap.end + 15;
      warnings.push({ level: 'warn', text: '마지막 낮잠이 늦게 끝나 밤잠을 ' + fmt(nightStart) + '으로 미뤘어요.' });
    }
    if (nightStart >= 1440) nightStart -= 1440;

    // 4) 깨시
    var windows = [];
    var prev = wake;
    for (var i = 0; i < naps.length; i++) {
      windows.push({
        label: i === 0 ? '기상 → 낮잠 1' : ('낮잠 ' + i + ' → 낮잠 ' + (i + 1)),
        minutes: naps[i].start - prev
      });
      prev = naps[i].end;
    }
    windows.push({ label: '낮잠 ' + naps.length + ' → 밤잠', minutes: nightStart - prev });

    // 5) 목욕
    var bath = null;
    var napEnd = lastNap ? lastNap.end : wake;
    var bStart = lastFeed - S.bathBuffer - S.bathDur;
    if (bStart < napEnd + 5) bStart = napEnd + 5;
    var bEnd = Math.min(bStart + S.bathDur, lastFeed - 5);
    if (bEnd - bStart >= 10) {
      bath = { start: bStart, end: bEnd, dur: bEnd - bStart };
    } else {
      warnings.push({ level: 'warn', text: '목욕할 시간이 모자라요. 오늘은 목욕을 건너뛰거나 막수를 10~20분 늦춰 주세요.' });
    }

    // 6) 수유가 낮잠 한가운데 걸리면 낮잠 끝으로 살짝 당긴다
    for (var f = 1; f < feeds.length - 1; f++) {
      if (feeds[f].locked) continue;
      var ft = feeds[f].time;
      var hit = null;
      for (var z = 0; z < naps.length; z++) {
        if (ft > naps[z].start + 8 && ft < naps[z].end - 8) { hit = naps[z]; break; }
      }
      if (!hit) continue;
      var cand = hit.end;
      var prevT = feeds[f - 1].time;
      var nextT = feeds[f + 1].time;
      if (cand - prevT >= 150 && cand - prevT <= 215 && nextT - cand >= 150 && cand < nextT - 60) {
        feeds[f].time = cand;
        feeds[f].gap = cand - prevT;
        if (feeds[f + 1]) feeds[f + 1].gap = nextT - cand;
        notes.push(feeds[f].n + '회 수유를 낮잠 ' + hit.n + '이 끝난 ' + fmt(cand) + '에 맞췄어요.');
      }
    }
    // 노트 반영 후 앞뒤 간격 재계산
    for (var g = 0; g < feeds.length; g++) {
      feeds[g].gap = g === 0 ? null : feeds[g].time - feeds[g - 1].time;
    }

    // 7) 하루 총정리
    var totalNap = 0;
    for (var p = 0; p < naps.length; p++) totalNap += naps[p].dur;
    var totalAwake = nightStart - wake - totalNap;
    if (totalAwake < 0) totalAwake = 0;
    var nightLen = (1440 - nightStart) + wake;
    var totalSleep = nightLen + totalNap;

    var gaps = [];
    for (var h = 1; h < feeds.length; h++) gaps.push(feeds[h].gap);
    var gapAvg = gaps.length ? Math.round(sumArr(gaps) / gaps.length) : 0;
    var gapMin = gaps.length ? Math.min.apply(null, gaps) : 0;
    var gapMax = gaps.length ? Math.max.apply(null, gaps) : 0;

    var summary = {
      totalNap: totalNap,
      totalAwake: totalAwake,
      nightLen: nightLen,
      totalSleep: totalSleep,
      feedCount: feeds.length,
      feedGaps: { list: gaps, avg: gapAvg, min: gapMin, max: gapMax },
      napDurList: naps.map(function (x) { return x.dur; }),
      daySpan: nightStart - wake
    };

    // 8) 조건 검사 알림
    for (var w = 0; w < windows.length; w++) {
      var mm = windows[w].minutes;
      if (mm < S.wwMin - 1) {
        warnings.push({ level: 'info', text: windows[w].label + ' 깨시가 ' + fmtDur(mm) + '으로 짧아요(권장 2시간~2시간 15분). 짧은 낮잠 보충으로 괜찮아요.' });
      } else if (mm > S.wwMax + 1) {
        warnings.push({ level: 'info', text: windows[w].label + ' 깨시가 ' + fmtDur(mm) + '으로 길어요. 과피로 신호가 보이면 10분 먼저 재워 주세요.' });
      }
    }
    if (gaps.length) {
      var shortGaps = gaps.filter(function (x) { return x < S.feedGapMin - 1; }).length;
      var longGaps = gaps.filter(function (x) { return x > S.feedGapMax + 1; }).length;
      if (longGaps) {
        warnings.push({ level: 'info', text: '수유텀이 ' + fmtDur(gapMax) + '까지 벌어졌어요. 첫수를 조금 늦추거나 오늘은 4회로 줄여도 괜찮아요.' });
      }
      if (shortGaps) {
        warnings.push({ level: 'info', text: '수유텀이 ' + fmtDur(gapMin) + '으로 짧은 구간이 있어요. 막수 20:00은 지키고 중간 수유를 조금씩 나눠 주세요.' });
      }
    }
    if (totalNap < S.napTargetMin - 1) {
      warnings.push({ level: 'info', text: '총 낮잠이 ' + fmtDur(totalNap) + '으로 목표(2시간 40분~3시간)보다 짧아요. 기상을 조금 당기거나 밤잠을 15분 늦추면 늘릴 수 있어요.' });
    } else if (totalNap > S.napTargetMax + 1) {
      warnings.push({ level: 'info', text: '총 낮잠이 ' + fmtDur(totalNap) + '으로 목표보다 길어요. 마지막 쪽잠을 15분으로 줄이면 밤잠이 편해져요.' });
    }
    if (lastNap && (lastNap.dur < 12 || lastNap.dur > 25)) {
      warnings.push({ level: 'info', text: '마지막 낮잠은 15~20분 쪽잠이 좋아요(지금 ' + lastNap.dur + '분). 길면 밤잠이 늦어져요.' });
    }

    var plan = {
      ok: true,
      settings: S,
      wake: wake,
      firstFeed: firstFeed,
      nap1Start: nap1Start,
      feeds: feeds,
      naps: naps,
      bath: bath,
      night: { start: nightStart, len: nightLen },
      windows: windows,
      summary: summary,
      warnings: warnings,
      notes: notes,
      tags: Array.isArray(inp.tags) ? inp.tags.slice() : [],
      memo: typeof inp.memo === 'string' ? inp.memo : ''
    };
    plan.strip = buildStrip(plan);
    return plan;
  }

  /* 24시간 띠: 밤잠 / 깨시 / 낮잠 */
  function buildStrip(plan) {
    var segs = [];
    segs.push({ type: 'night', min: plan.wake });
    var cursor = plan.wake;
    for (var i = 0; i < plan.naps.length; i++) {
      var np = plan.naps[i];
      segs.push({ type: 'awake', min: np.start - cursor });
      segs.push({ type: 'nap', min: np.dur });
      cursor = np.end;
    }
    segs.push({ type: 'awake', min: plan.night.start - cursor });
    segs.push({ type: 'night', min: 1440 - plan.night.start });
    return segs.filter(function (s) { return s.min > 0; });
  }

  /* 복사용 텍스트 */
  function toText(plan, opts) {
    var o = opts || {};
    var L = [];
    var dateStr = o.dateLabel || '';
    L.push('🍼 이도 하루 일과표' + (dateStr ? ' · ' + dateStr : ''));
    L.push('기상 ' + fmt(plan.wake) + ' · 첫수 ' + fmt(plan.feeds[0].time) + ' · 첫 낮잠 ' + (plan.nap1Start !== null ? fmt(plan.nap1Start) + '(고정)' : '자동'));
    if (plan.memo) L.push('특이사항: ' + plan.memo);
    if (plan.tags && plan.tags.length) L.push('태그: ' + plan.tags.join(', '));
    L.push('');
    L.push('[일과]');
    var rows = flattenRows(plan);
    for (var i = 0; i < rows.length; i++) {
      var r = rows[i];
      L.push(r.timeText + '  ' + r.name + (r.badge ? ' (' + r.badge + ')' : '') + (r.right ? '  · ' + r.right : ''));
    }
    L.push('');
    L.push('[깨시]');
    for (var w = 0; w < plan.windows.length; w++) {
      L.push(plan.windows[w].label + ' ' + plan.windows[w].minutes + '분 (' + fmtDur(plan.windows[w].minutes) + ')');
    }
    L.push('');
    L.push('[하루 총정리]');
    L.push('총 낮잠 ' + fmtDur(plan.summary.totalNap) + ' (낮잠 ' + plan.summary.napDurList.join('·') + '분)');
    L.push('총 깨시 ' + fmtDur(plan.summary.totalAwake));
    L.push('예상 밤잠 ' + fmtDur(plan.summary.nightLen) + ' (' + fmt(plan.night.start) + '~' + fmt(plan.wake) + ', 다음날 기상 기준)');
    L.push('하루 총 수면 ' + fmtDur(plan.summary.totalSleep));
    L.push('총 수유 ' + plan.summary.feedCount + '회');
    L.push('수유텀 ' + plan.summary.feedGaps.list.join('·') + '분 (평균 ' + fmtDur(plan.summary.feedGaps.avg) + ', ' + fmtDur(plan.summary.feedGaps.min) + '~' + fmtDur(plan.summary.feedGaps.max) + ')');
    return L.join('\n');
  }

  function flattenRows(plan) {
    var rows = [];
    var lastFeedIdx = plan.feeds.length - 1;
    rows.push({ t: plan.wake, pri: 0, name: '기상', timeText: fmt(plan.wake), right: '밤잠 ' + fmtDur(plan.summary.nightLen) + ' 마치고' });
    for (var i = 0; i < plan.feeds.length; i++) {
      var f = plan.feeds[i];
      rows.push({
        t: f.time, pri: 1,
        name: f.n + '회 수유',
        badge: i === 0 ? '첫수' : (i === lastFeedIdx ? '막수' : ''),
        timeText: fmt(f.time),
        right: f.gap === null ? '' : '수유텀 ' + fmtDur(f.gap)
      });
    }
    for (var j = 0; j < plan.naps.length; j++) {
      var np = plan.naps[j];
      rows.push({
        t: np.start, pri: 2,
        name: '낮잠 ' + np.n + (np.locked ? ' (고정)' : ''),
        timeText: fmt(np.start) + '~' + fmt(np.end),
        right: np.dur + '분'
      });
    }
    if (plan.bath) {
      rows.push({
        t: plan.bath.start, pri: 3, name: '목욕',
        timeText: fmt(plan.bath.start) + '~' + fmt(plan.bath.end),
        right: plan.bath.dur + '분'
      });
    }
    rows.push({
      t: plan.night.start, pri: 4, name: '밤잠',
      timeText: fmt(plan.night.start),
      right: '밤잠 ' + fmtDur(plan.summary.nightLen)
    });
    rows.sort(function (a, b) { return a.t - b.t || a.pri - b.pri; });
    return rows;
  }

  return {
    buildPlan: buildPlan,
    toText: toText,
    flattenRows: flattenRows,
    parseTime: parseTime,
    fmt: fmt,
    fmtDur: fmtDur,
    normalizeSettings: normSettings,
    DEFAULTS: DEFAULTS,
    version: '1.0.0'
  };
});
