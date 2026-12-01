const E = require('../engine.js');
function show(label, inp) {
  const p = E.buildPlan(inp);
  console.log('\n########## ' + label + ' ##########');
  console.log(E.toText(p, { dateLabel: '2026-12-01 (화)' }));
  console.log('--- 알림 ---');
  p.warnings.forEach(w => console.log(' [' + w.level + '] ' + w.text));
  if (p.notes.length) { console.log('--- 조정 ---'); p.notes.forEach(n => console.log(' · ' + n)); }
}
show('기본 (07:30)', { wake: '07:30' });
show('이도 실제 (07:45, 첫낮잠 09:15)', { wake: '07:45', nap1Start: '09:15' });
show('오후 3시, 낮잠1·2와 수유 1~3 고정', {
  wake: '07:45',
  feedLocks: ['07:50', '11:10', '14:20', null, null],
  napLocks: [{ start: '09:10', end: '09:55' }, { start: '11:50', end: '13:05' }, null, null],
  memo: '낮잠 짧음, 외출 다녀옴', tags: ['낮잠 짧음', '외출 예정']
});
show('낮잠 1이 20분 만에 깼을 때', { wake: '07:30', napLocks: [{ start: '09:30', end: '09:50' }] });
