import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
const source = readFileSync(new URL('../lib/calendarScheduleHoursDisplay.ts', import.meta.url), 'utf8');
const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext } }).outputText;
const { splitCalendarScheduleHours: split, formatCalendarScheduleHours: format } = await import(`data:text/javascript,${encodeURIComponent(js)}`);
const row = (service_mins, shift_type = '正常班') => ({ service_mins, shift_type });
const allocate = rows => split(rows, 'HOURLY');
const values = s => [s.normal, s.overtime, s.pending];

// Execute the actual committed payroll categorizer as the oracle, not a second
// test-side reimplementation of its >8 / holiday / rest-day rules.
const payroll = readFileSync(new URL('../payroll/server/src/routes/payroll.js', import.meta.url), 'utf8');
const startMarker = 'const empDailyData = {};';
const endMarker = '// Round numbers: regularHours';
const start = payroll.indexOf(startMarker), end = payroll.indexOf(endMarker, start);
assert.ok(start >= 0 && end > start, 'payroll source categorizer must be found');
const oracle = new Function('rows', `const monthlySchedulesData=rows.map(r=>({...r, employee_id:'e', service_date:'2026-12-08'})); const uuidToEmpNoAll={e:'E'}; const shiftTypeMap={}; const scheduledHoursMap={}; ${payroll.slice(start,end)} } return scheduledHoursMap.E;`);

test('known schedule splits match the actual payroll day aggregation (including transfer and mixed shift priority)', () => {
    for (const rows of [
        [row(540)], [row(588)], [row(402)], [row(300), row(225), row(15, '增-轉場')],
        [row(402, '休息日班')], [row(588, '國定假日')], [row(180, '國假')],
        [row(180, '例假日班')], [row(500, '增-轉場')],
        [row(300), row(100, '休息日班'), row(20, '增-轉場')],
        [row(120, '國定假日'), row(120, '休息日班'), row(60)],
        [row(300), row(0, '國定假日')], [row(480)], [row(0)], [row(5)],
    ]) {
        const expected = oracle(rows) || {regularHours:0, overtimeHours:0}, result = allocate(rows);
        assert.equal(result.normal, expected.regularHours);
        assert.ok(Math.abs(result.overtime - expected.overtimeHours) < 1e-10);
        assert.equal(result.pending, 0);
    }
});
test('daily sum before the normal-day cap, never per row; inputs remain untouched', () => {
    const rows = [row(300), row(225), row(15, '增-轉場')];
    const before = JSON.stringify(rows);
    assert.deepEqual(values(allocate(rows)), [8, 1, 0]);
    assert.equal(JSON.stringify(rows), before);
});
test('original one-decimal total is preserved; split rounding is presentation only', () => {
    for (const [rows, total, text] of [
        [[row(588)], '9.8', '正 8h｜加 1.8h'],
        [[row(402)], '6.7', '正 6.7h'],
        [[row(540)], '9.0', '正 8h｜加 1h'],
        [[row(402, '休息日班')], '6.7', '正 0h｜加 6.7h'],
        [[row(5)], '0.1', '正 0.1h'],
    ]) {
        const result = allocate(rows);
        assert.equal(format(total, result, 'total').text, `合計 ${total}H`);
        assert.equal(format(total, result, 'split').text, text);
        assert.match(format(total, result, 'split').title, /班表.*非核准打卡加班/);
    }
});
test('no documented salary applicability or reliable shift evidence means explicit pending, not >8 guessing', () => {
    for (const salaryType of ['MONTHLY', undefined, '', 'hourly']) {
        const result = split([row(540)], salaryType);
        assert.deepEqual(values(result), [0, 0, 9]);
        assert.match(format('9.0', result, 'split').text, /待確認 9h/);
        assert.match(result.reason, /薪制/);
    }
    for (const shift of ['', undefined, '未知班', '加班', '正常班（未確認）']) {
        const result = allocate([{service_mins:540, shift_type:shift}]);
        assert.deepEqual(values(result), [0, 0, 9]);
        assert.match(format('9.0', result, 'split').title, /待確認/);
    }
});
test('bad minute evidence never becomes normal or overtime; existing total still survives', () => {
    for (const value of [null, undefined, NaN, Infinity, -1, '540', '']) {
        const result = allocate([row(540), row(value)]);
        assert.equal(result.normal, 0);
        assert.equal(result.overtime, 0);
        assert.ok(result.reason);
        assert.equal(format('9.0', result, 'total').text, '合計 9.0H');
        assert.match(format('9.0', result, 'split').text, /待確認/);
    }
});
test('no punches, approved OT, work windows, leave or holiday inference is read', () => {
    const rows = [row(540)];
    for (const key of ['leaves','punches','hours','rest_days']) Object.defineProperty(rows[0],key,{get(){throw Error('not schedule evidence');}});
    assert.deepEqual(values(allocate(rows)), [8, 1, 0]);
    assert.deepEqual(values(allocate([])), [0, 0, 0]);
});
