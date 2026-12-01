/* 계산 엔진 검증: 순서 역전·음수 간격·합계 불일치가 없는지 확인
 * 실행: node test/test.js
 */
const E = require('../engine.js');

let pass = 0, fail = 0;
const failures = [];

function ok(name, cond, extra) {
  if (cond) { pass++; return; }
  fail++;
  failures.push(name + (extra !== undefined ? ' :: ' + extra : ''));
}
function fmtT(m) { return E.fmt(m); }

function invariants(plan, label) {
  const p = plan;
  // 1) 수유: 오름차순, 5회, 마지막 20:00(고정 안 했을 때)
  for (let i = 1; i < p.feeds.length; i++) {
    ok(label + ' 수유 오름차순', p.feeds[i].time > p.feeds[i - 1].time,
      `F${i}=${fmtT(p.feeds[i - 1].time)} F${i + 1}=${fmtT(p.feeds[i].time)}`);
    ok(label + ' 수유텀 양수', p.feeds[i].gap > 0, `gap=${p.feeds[i].gap}`);
  }
  ok(label + ' 수유 5회', p.feeds.length === p.settings.feedCount, p.feeds.length);

  // 2) 낮잠: 4회, 각 start<end, 겹치지 않음, 기상 이후
  ok(label + ' 낮잠 4회', p.naps.length === 4, p.naps.length);
  let prevEnd = p.wake;
  for (let i = 0; i < p.naps.length; i++) {
    const n = p.naps[i];
    ok(label + ' 낮잠' + (i + 1) + ' 길이 양수', n.dur > 0, `dur=${n.dur}`);
    ok(label + ' 낮잠' + (i + 1) + ' 기상 이후', n.start >= p.wake, `${fmtT(n.start)}`);
    ok(label + ' 낮잠' + (i + 1) + ' 앞 낮잠과 안 겹침', n.start >= prevEnd, `${fmtT(prevEnd)} -> ${fmtT(n.start)}`);
    prevEnd = n.end;
  }

  // 3) 밤잠: 마지막 낮잠·막수 이후
  ok(label + ' 밤잠 > 막수', p.night.start > p.feeds[p.feeds.length - 1].time,
    `${fmtT(p.night.start)} vs ${fmtT(p.feeds[p.feeds.length - 1].time)}`);
  ok(label + ' 밤잠 > 마지막 낮잠', p.night.start >= p.naps[3].end, `${fmtT(p.night.start)} vs ${fmtT(p.naps[3].end)}`);

  // 4) 목욕: 마지막 낮잠 이후 ~ 막수 이전
  if (p.bath) {
    ok(label + ' 목욕 > 마지막 낮잠', p.bath.start >= p.naps[3].end, `${fmtT(p.bath.start)} vs ${fmtT(p.naps[3].end)}`);
    ok(label + ' 목욕 < 막수', p.bath.end <= p.feeds[p.feeds.length - 1].time, `${fmtT(p.bath.end)}`);
    ok(label + ' 목욕 길이 양수', p.bath.dur > 0, p.bath.dur);
  }

  // 5) 합계 일치
  const napSum = p.naps.reduce((a, b) => a + b.dur, 0);
  ok(label + ' 총 낮잠 = 낮잠합', p.summary.totalNap === napSum, `${p.summary.totalNap} vs ${napSum}`);
  const wwSum = p.windows.reduce((a, b) => a + b.minutes, 0);
  ok(label + ' 총 깨시 = 깨시합', p.summary.totalAwake === wwSum, `${p.summary.totalAwake} vs ${wwSum}`);
  ok(label + ' 깨시합 = 밤잠-기상-낮잠',
    wwSum === p.night.start - p.wake - napSum,
    `${wwSum} vs ${p.night.start - p.wake - napSum}`);
  ok(label + ' 총 수면 = 밤잠+낮잠', p.summary.totalSleep === p.summary.nightLen + p.summary.totalNap,
    `${p.summary.totalSleep}`);
  ok(label + ' 밤잠 길이 = 자정보정', p.night.len === (1440 - p.night.start) + p.wake,
    `${p.night.len} vs ${(1440 - p.night.start) + p.wake}`);
  ok(label + ' 깨시 전부 양수', p.windows.every(w => w.minutes > 0), JSON.stringify(p.windows.map(w => w.minutes)));

  // 6) 수유텀 합 = 첫수~막수
  const gapSum = p.summary.feedGaps.list.reduce((a, b) => a + b, 0);
  ok(label + ' 수유텀합 = 막수-첫수',
    gapSum === p.feeds[p.feeds.length - 1].time - p.feeds[0].time,
    `${gapSum} vs ${p.feeds[p.feeds.length - 1].time - p.feeds[0].time}`);

  // 7) 값 이상 없음
  const nums = [p.wake, p.night.start, p.summary.totalNap, p.summary.totalAwake];
  ok(label + ' NaN 없음', nums.every(n => isFinite(n)), JSON.stringify(nums));
  ok(label + ' 시각 범위', p.feeds.every(f => f.time >= 0 && f.time < 1440) &&
    p.naps.every(n => n.start >= 0 && n.end < 1440), 'range');
}

/* ---------- 케이스 ---------- */
console.log('=== 기본 케이스 ===');
let p = E.buildPlan({ wake: '07:30' });
invariants(p, '기본07:30');
ok('기본: 밤잠 20:30', p.night.start === 1230, fmtT(p.night.start));
ok('기본: 막수 20:00', p.feeds[4].time === 1200, fmtT(p.feeds[4].time));
ok('기본: 첫수 07:30', p.feeds[0].time === 450, fmtT(p.feeds[0].time));
ok('기본: 총 낮잠 160~180', p.summary.totalNap >= 160 && p.summary.totalNap <= 180, p.summary.totalNap);
ok('기본: 깨시 120~135', p.windows.every(w => w.minutes >= 119 && w.minutes <= 136), JSON.stringify(p.windows.map(w => w.minutes)));
ok('기본: 마지막 낮잠 15~20', p.naps[3].dur >= 15 && p.naps[3].dur <= 20, p.naps[3].dur);
ok('기본: 목욕 있음', !!p.bath, 'no bath');
ok('기본: 알림 없음(경고)', p.warnings.filter(w => w.level === 'warn').length === 0, JSON.stringify(p.warnings));
console.log(E.toText(p, { dateLabel: '2026-12-01 (화)' }));

console.log('\n=== 기상 시간 변화 ===');
['05:30', '06:00', '06:30', '07:00', '07:45', '08:00', '08:30', '09:00', '09:30', '10:00'].forEach(w => {
  const q = E.buildPlan({ wake: w });
  invariants(q, '기상' + w);
  ok('기상' + w + ': 크래시 없음', !!q.ok);
  console.log(`  ${w} → 낮잠 ${q.naps.map(n => n.dur).join('/')} 총${q.summary.totalNap}분 · 깨시 ${q.windows.map(x => x.minutes).join('/')} · 밤잠 ${fmtT(q.night.start)} · 텀 ${q.summary.feedGaps.list.join('/')}`);
});

console.log('\n=== 첫수 입력 ===');
[[{ wake: '07:30', firstFeed: '08:00' }, '첫수08:00'],
 [{ wake: '07:00', firstFeed: '07:20' }, '첫수07:20'],
 [{ wake: '06:30', firstFeed: '06:00' }, '첫수06:00(새벽)']].forEach(([inp, label]) => {
  const q = E.buildPlan(inp);
  invariants(q, label);
  ok(label + ': 첫수 반영', q.feeds[0].time === E.parseTime(inp.firstFeed), fmtT(q.feeds[0].time));
  console.log(`  ${label} → ${q.feeds.map(f => fmtT(f.time)).join(' ')} · 텀 ${q.summary.feedGaps.list.join('/')}`);
});

console.log('\n=== 첫 낮잠 고정 ===');
[['07:30', '09:15'], ['07:45', '09:15'], ['07:00', '08:50'], ['08:00', '10:30'], ['06:30', '08:40'], ['07:30', '09:00'], ['07:30', '08:30']].forEach(([w, s]) => {
  const q = E.buildPlan({ wake: w, nap1Start: s });
  invariants(q, '낮잠1고정' + w + '/' + s);
  ok('낮잠1고정' + s + ': 시작 유지', q.naps[0].start === E.parseTime(s), fmtT(q.naps[0].start));
  console.log(`  기상${w} 첫낮잠${s} → 낮잠 ${q.naps.map(n => fmtT(n.start) + '~' + fmtT(n.end)).join(' ')} · 총${q.summary.totalNap}분 · 깨시 ${q.windows.map(x => x.minutes).join('/')}`);
});

console.log('\n=== 이미 진행한 일과 고정 ===');
// 1) 낮잠1을 실제 09:20~10:05로 고정
let q1 = E.buildPlan({ wake: '07:30', napLocks: [{ start: '09:20', end: '10:05' }] });
invariants(q1, '낮잠1고정실제');
ok('낮잠1고정실제: 값 유지', q1.naps[0].start === E.parseTime('09:20') && q1.naps[0].end === E.parseTime('10:05'), JSON.stringify(q1.naps[0]));
console.log('  낮잠1 09:20~10:05 → ' + q1.naps.map(n => fmtT(n.start) + '~' + fmtT(n.end)).join(' '));

// 2) 수유2 실제 11:40 + 낮잠1 09:20~10:05
let q2 = E.buildPlan({
  wake: '07:30',
  feedLocks: [null, '11:40', null, null, null],
  napLocks: [{ start: '09:20', end: '10:05' }]
});
invariants(q2, '수유2+낮잠1고정');
ok('수유2+낮잠1고정: 수유2 유지', q2.feeds[1].time === E.parseTime('11:40'), fmtT(q2.feeds[1].time));
ok('수유2+낮잠1고정: 낮잠1 유지', q2.naps[0].start === E.parseTime('09:20'));
console.log('  ' + q2.feeds.map(f => fmtT(f.time)).join(' ') + ' | ' + q2.naps.map(n => fmtT(n.start) + '~' + fmtT(n.end)).join(' '));

// 3) 오후 3시, 낮잠1·2와 수유1·2·3까지 실제로 고정
let q3 = E.buildPlan({
  wake: '07:45',
  feedLocks: ['07:50', '11:10', '14:20', null, null],
  napLocks: [{ start: '09:10', end: '09:55' }, { start: '11:50', end: '13:05' }, null, null]
});
invariants(q3, '오후고정');
ok('오후고정: 수유 유지', q3.feeds[0].time === E.parseTime('07:50') && q3.feeds[2].time === E.parseTime('14:20'), JSON.stringify(q3.feeds.map(f => fmtT(f.time))));
ok('오후고정: 낮잠 유지', q3.naps[1].start === E.parseTime('11:50') && q3.naps[1].end === E.parseTime('13:05'));
console.log('  수유 ' + q3.feeds.map(f => fmtT(f.time)).join(' ') + '\n  낮잠 ' + q3.naps.map(n => fmtT(n.start) + '~' + fmtT(n.end)).join(' ') +
  '\n  깨시 ' + q3.windows.map(x => x.minutes).join('/') + ' · 텀 ' + q3.summary.feedGaps.list.join('/'));

// 4) 모든 낮잠·수유 고정 (하루 거의 다 지난 상황)
let q4 = E.buildPlan({
  wake: '07:30',
  feedLocks: ['07:30', '10:40', '13:50', '17:05', '19:55'],
  napLocks: [
    { start: '09:35', end: '10:20' },
    { start: '12:30', end: '13:30' },
    { start: '15:40', end: '16:10' },
    { start: '18:10', end: '18:30' }
  ]
});
invariants(q4, '전부고정');
ok('전부고정: 수유 유지', q4.feeds.map(f => f.time).join() === ['07:30', '10:40', '13:50', '17:05', '19:55'].map(E.parseTime).join(), 'feeds changed');
ok('전부고정: 낮잠 유지', q4.naps[3].start === E.parseTime('18:10') && q4.naps[3].end === E.parseTime('18:30'));

// 5) 낮잠이 아주 짧게 끊긴 경우 (20분)
let q5 = E.buildPlan({ wake: '07:30', napLocks: [{ start: '09:30', end: '09:50' }] });
invariants(q5, '짧은낮잠');
console.log('  짧은낮잠1 → ' + q5.naps.map(n => fmtT(n.start) + '~' + fmtT(n.end) + '(' + n.dur + ')').join(' ') + ' · 총' + q5.summary.totalNap);

// 6) 마지막 낮잠을 늦게 잔 경우
let q6 = E.buildPlan({ wake: '07:30', napLocks: [null, null, null, { start: '18:50', end: '19:15' }] });
invariants(q6, '늦은쪽잠');
ok('늦은쪽잠: 밤잠 뒤로', q6.night.start >= E.parseTime('19:15'), fmtT(q6.night.start));
console.log('  늦은쪽잠 → 밤잠 ' + fmtT(q6.night.start) + ' · 깨시 ' + q6.windows.map(x => x.minutes).join('/'));

// 7) 막수를 19:40에 실제로 먹인 경우
let q7 = E.buildPlan({ wake: '07:30', feedLocks: [null, null, null, null, '19:40'] });
invariants(q7, '막수19:40');
ok('막수19:40: 반영', q7.feeds[4].time === E.parseTime('19:40'), fmtT(q7.feeds[4].time));
console.log('  막수19:40 → ' + q7.feeds.map(f => fmtT(f.time)).join(' ') + ' · 목욕 ' + (q7.bath ? fmtT(q7.bath.start) : '없음'));

console.log('\n=== 설정 변경 ===');
let s1 = E.buildPlan({ wake: '07:30', settings: { lastFeed: '20:30', night: '21:00' } });
invariants(s1, '막수20:30/밤잠21:00');
ok('설정: 밤잠 21:00', s1.night.start === 1260, fmtT(s1.night.start));
let s2 = E.buildPlan({ wake: '07:30', settings: { feedCount: 4 } });
invariants(s2, '수유4회');
ok('설정: 수유 4회', s2.feeds.length === 4);
let s3 = E.buildPlan({ wake: '07:30', settings: { feedCount: 6 } });
invariants(s3, '수유6회');
ok('설정: 수유 6회', s3.feeds.length === 6);
let s4 = E.buildPlan({ wake: '07:30', settings: { wwMin: 100, wwMax: 115 } });
invariants(s4, '깨시100-115');
console.log('  깨시100-115 → ' + s4.windows.map(x => x.minutes).join('/') + ' 총낮잠' + s4.summary.totalNap);

console.log('\n=== 이상 입력 ===');
[['', '', ''], ['25:00', '', ''], ['07:30', '21:30', ''], ['07:30', '', '22:30'], ['07:30', '05:00', '06:00'], ['23:00', '', '']].forEach(([w, f, n1], i) => {
  const q = E.buildPlan({ wake: w, firstFeed: f, nap1Start: n1 });
  invariants(q, '이상입력' + i);
  ok('이상입력' + i + ': 유한값', isFinite(q.night.start) && q.feeds.every(x => isFinite(x.time)));
});

console.log('\n=== 낮잠 고정 겹침(깨시 0분) 방지 ===');
// 앞 낮잠과 0분 간격으로 붙는 고정이 들어와도 낮잠 사이 깨시는 반드시 양수여야 한다.
['08:44|11:21|11:56~12:44', '08:51|11:25|12:18~13:18', '07:30||09:30~09:50'].forEach((spec, i) => {
  const [w, n1, napSpec] = spec.split('|');
  const [s, e] = napSpec.split('~');
  const napLocks = new Array(4).fill(null);
  napLocks[i === 2 ? 0 : 2] = { start: s, end: e };
  const q = E.buildPlan({ wake: w, nap1Start: n1, napLocks: napLocks });
  invariants(q, '깨시0방지' + i);
  ok('깨시0방지' + i + ': 깨시 전부 양수', q.windows.every(x => x.minutes > 0), JSON.stringify(q.windows.map(x => x.minutes)));
  console.log('  ' + spec + ' → 깨시 ' + q.windows.map(x => x.minutes).join('/'));
});

console.log('\n=== 무작위 6,000회 ===');
function rnd(n) { return Math.floor(Math.random() * n); }
let randFail = 0;
for (let i = 0; i < 6000; i++) {
  const wake = 300 + rnd(300);                       // 05:00~10:00
  const firstFeed = Math.random() < 0.35 ? wake + rnd(90) - 30 : null;
  const nap1Start = Math.random() < 0.3 ? wake + 60 + rnd(150) : null;
  const feedLocks = new Array(5).fill(null);
  const napLocks = new Array(4).fill(null);
  for (let k = 0; k < 5; k++) {
    if (Math.random() < 0.3) {
      const t = wake + 60 + rnd(800);
      if (t > 0 && t < 1439) feedLocks[k] = E.fmt(t);
    }
  }
  for (let k = 0; k < 4; k++) {
    if (Math.random() < 0.25) {
      const s = wake + 60 + rnd(700);
      const d = 15 + rnd(70);
      if (s > 0 && s + d < 1430) napLocks[k] = { start: E.fmt(s), end: E.fmt(s + d) };
    }
  }
  const q = E.buildPlan({
    wake: E.fmt(wake), firstFeed: firstFeed ? E.fmt(firstFeed) : '', nap1Start: nap1Start ? E.fmt(nap1Start) : '',
    feedLocks: feedLocks, napLocks: napLocks
  });
  const before = failures.length;
  invariants(q, 'rand' + i);
  if (failures.length > before) {
    randFail++;
    if (randFail <= 5) {
      console.log('  실패 케이스:', JSON.stringify({ wake: E.fmt(wake), firstFeed, nap1Start, feedLocks, napLocks }));
      console.log('   ', failures.slice(before).join(' | '));
    }
    failures.length = before;   // 무작위 실패는 따로 집계
    fail = Math.max(0, fail - (failures.length));
  }
}
ok('무작위 6000회 통과', randFail === 0, randFail + '건 실패');

console.log('\n========================');
console.log(`통과 ${pass} · 실패 ${fail}`);
if (fail) {
  console.log('실패 목록 (앞 40개):');
  failures.slice(0, 40).forEach(f => console.log(' - ' + f));
  process.exit(1);
} else {
  console.log('모든 검증 통과 ✅');
}
