import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
const source = readFileSync(new URL('../lib/calendarHoursDisplay.ts', import.meta.url), 'utf8');
const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext } }).outputText;
const { splitCalendarHours, formatCalendarHours, readCalendarHoursMode, writeCalendarHoursMode } = await import(`data:text/javascript,${encodeURIComponent(js)}`);
const at = h => new Date(2026, 11, 8, 0, h * 60);
const iv = (a, b) => ({ start: at(a), end: at(b) });
const ot = (hours = 1, a = 17, b = 18, extra = {}) => ({ id: 'ot', status: 'APPROVED', hours, dayHours: hours, start_date: at(a).toISOString(), end_date: at(b).toISOString(), leave_type: { name: '加班登記', code: 'OT' }, ...extra });
const input = (extra = {}) => ({ totalHours: 9, actualHours: 9, normalWindow: iv(8, 17), requestWorkIntervals: [], effectivePunch: iv(8, 18), punches: [{ check_type: 'IN', timestamp: at(8).toISOString() }, { check_type: 'OUT', timestamp: at(18).toISOString() }], subtractiveIntervals: [iv(12, 13)], leaves: [ot()], dutyCredit: false, ...extra });

test('total stays 9h; split uses approved OT already inside total, never adds it twice', () => {
    const split = splitCalendarHours(input());
    assert.deepEqual([split.normal, split.overtime, split.pending], [8, 1, 0]);
    assert.equal(formatCalendarHours(9, split, 'total').text, '9h');
    assert.equal(formatCalendarHours(9, split, 'split').text, '正 8h｜加 1h');
});
test('no approval is not overtime or confirmed normal beyond the evidenced schedule', () => {
    const split = splitCalendarHours(input({ leaves: [] }));
    assert.deepEqual([split.normal, split.overtime, split.pending], [8, 0, 1]);
    assert.equal(formatCalendarHours(9, split, 'split').text, '正 8h｜待確認 1h');
    for (const status of ['PENDING', 'REJECTED', 'WITHDRAWN', 'WITHDRAW_PENDING']) assert.equal(splitCalendarHours(input({ leaves: [ot(1, 17, 18, { status })] })).overtime, 0);
});
test('approved saved amount wins over elapsed interval; ambiguous remainder stays pending', () => {
    const split = splitCalendarHours(input({ leaves: [ot(0.5)] }));
    assert.deepEqual([split.normal, split.overtime, split.pending], [8, 0.5, 0.5]);
    assert.equal(formatCalendarHours(9, split, 'split').text, '正 8h｜加 0.5h｜待確認 0.5h');
});
test('zero approved amount, missing saved amount, overlaps and conversions do not invent OT', () => {
    for (const leaves of [[ot(0)], [ot(undefined, 17, 18, { hours: null, dayHours: 1 })], [ot(), ot(1, 17, 18, { id: 'duplicate' })], [ot(1, 17, 18, { leave_type: { name: '加班折現', code: 'CO' } })], [ot(1, 17, 18, { leave_type: { name: '特休折算', code: 'ALC' } })], [ot(1, 17, 18, { leave_type: { name: '加班補休餘額' } })]]) {
        const split = splitCalendarHours(input({ leaves }));
        assert.equal(split.overtime, 0);
        assert.equal(split.pending, 1);
    }
});
test('use the existing daily allocation for cross-day approved hours, not the full request twice', () => {
    assert.equal(splitCalendarHours(input({ leaves: [ot(2, 17, 25, { dayHours: 1 })] })).overtime, 1);
});
test('normal work is evidence within the actual schedule, not a fixed eight-hour cap', () => {
    const split = splitCalendarHours(input({ totalHours: 6, actualHours: 6, normalWindow: iv(8, 15), effectivePunch: iv(8, 15), leaves: [] }));
    assert.deepEqual([split.normal, split.overtime, split.pending], [6, 0, 0]);
    assert.equal(formatCalendarHours(6, split, 'split').text, '正 6h');
    const rest = splitCalendarHours(input({ normalWindow: null, leaves: [] }));
    assert.deepEqual([rest.normal, rest.overtime, rest.pending], [0, 0, 9]);
});
test('missing/malformed punches and first-last gaps are not confirmed normal', () => {
    for (const punches of [[{ check_type: 'IN', timestamp: at(8).toISOString() }], [{ check_type: 'OUT', timestamp: at(8).toISOString() }, { check_type: 'IN', timestamp: at(18).toISOString() }]]) {
        const split = splitCalendarHours(input({ punches, leaves: [] }));
        assert.deepEqual([split.normal, split.overtime, split.pending], [0, 0, 9]);
    }
    const punches = [['IN', 8], ['OUT', 10], ['IN', 11], ['OUT', 18]].map(([check_type, h]) => ({ check_type, timestamp: at(h).toISOString() }));
    assert.equal(splitCalendarHours(input({ punches })).normal, 7);
});
test('approved work request can provide normal calendar evidence; deductions are a union', () => {
    const split = splitCalendarHours(input({ totalHours: 7, actualHours: 7, punches: [], effectivePunch: null, requestWorkIntervals: [iv(8, 17), iv(8, 12)], subtractiveIntervals: [iv(12, 13), iv(12, 14)], leaves: [] }));
    assert.deepEqual([split.normal, split.overtime, split.pending], [7, 0, 0]);
});
test('lunch duty credit remains normal credit, never overtime', () => {
    const split = splitCalendarHours(input({ totalHours: 8, actualHours: 7.5, normalWindow: iv(8, 16), effectivePunch: iv(8, 16), subtractiveIntervals: [iv(12, 12.5), iv(16, 16.5)], leaves: [], dutyCredit: true }));
    assert.deepEqual([split.normal, split.overtime, split.pending], [8, 0, 0]);
    assert.match(formatCalendarHours(8, split, 'split').title, /值班認列/);
});
test('conflicting approved amount cannot force reallocation or change an existing truncated total', () => {
    const split = splitCalendarHours(input({ totalHours: 8, actualHours: 8 }));
    assert.deepEqual([split.normal, split.overtime, split.pending], [0, 0, 8]);
    assert.match(formatCalendarHours(8, split, 'split').title, /待確認/);
});
test('safe preference defaults, validation and unavailable storage', () => {
    const data = new Map(); const store = { getItem: k => data.get(k), setItem: (k, v) => data.set(k, v) };
    assert.equal(readCalendarHoursMode(store), 'total');
    writeCalendarHoursMode('split', store); assert.equal(readCalendarHoursMode(store), 'split');
    writeCalendarHoursMode('total', store); assert.equal(readCalendarHoursMode(store), 'total');
    const denied = { getItem() { throw Error('denied'); }, setItem() { throw Error('denied'); } };
    assert.equal(readCalendarHoursMode(denied), 'total');
    assert.doesNotThrow(() => writeCalendarHoursMode('split', denied));
    assert.equal(readCalendarHoursMode({ getItem: () => 'invalid' }), 'total');
    assert.equal(readCalendarHoursMode(), 'total');
});
