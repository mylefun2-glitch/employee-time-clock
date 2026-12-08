import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';

const source = readFileSync(new URL('../lib/calendarLeaveHours.ts', import.meta.url), 'utf8');
const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext } }).outputText;
const { getSingleDayStoredHours } = await import(`data:text/javascript,${encodeURIComponent(js)}`);
const local = (day, hour) => new Date(2026, 11, day, hour, 0, 0);

test('single-day stored hours are authoritative regardless of approval status', () => {
    for (const status of ['PENDING', 'APPROVED', 'REJECTED', 'WITHDRAW_PENDING', 'WITHDRAWN', 'approved', null]) {
        assert.equal(getSingleDayStoredHours(status, 0.5, local(8, 13), local(8, 15)), 0.5, String(status));
    }
});

test('zero saved hours are not treated as missing', () => {
    assert.equal(getSingleDayStoredHours('PENDING', 0, local(8, 13), local(8, 15)), 0);
});

test('missing, invalid, negative hours and invalid intervals retain calculation fallback', () => {
    for (const hours of [null, undefined, NaN, Infinity, -0.5]) {
        assert.equal(getSingleDayStoredHours('APPROVED', hours, local(8, 13), local(8, 15)), null);
    }
    assert.equal(getSingleDayStoredHours('PENDING', 0.5, new Date(NaN), local(8, 15)), null);
    assert.equal(getSingleDayStoredHours('PENDING', 0.5, local(8, 15), local(8, 13)), null);
});

test('cross-day saved totals are not repeated for each calendar day', () => {
    assert.equal(getSingleDayStoredHours('PENDING', 2, local(8, 23), local(9, 1)), null);
});

test('both actual calendar mapping functions preserve saved amounts for leave and overtime', () => {
    for (const path of ['../components/AttendanceCalendar.tsx', '../pages/admin/AttendanceCalendarPage.tsx']) {
        const calendar = readFileSync(new URL(path, import.meta.url), 'utf8');
        const start = calendar.indexOf('const dayLeaves = rawDayLeaves.map');
        const end = calendar.indexOf('return { ...leave, dayHours };', start);
        const mapping = calendar.slice(start, calendar.indexOf('});', end) + 3);
        const fn = new Function('rawDayLeaves', 'parseISO', 'startOfDay', 'endOfDay', 'targetEmployee', 'getSingleDayStoredHours', 'calculateOTHours', 'calculateLeaveHoursDetailed', mapping + '\nreturn dayLeaves;');
        const fail = () => { throw new Error('saved single-day amount must not be recalculated'); };
        for (const status of ['PENDING', 'APPROVED', 'REJECTED']) {
            for (const name of ['特休', '加班', '加班折算']) {
                for (const hours of [0, 0.5, 2]) {
                    const result = fn([{status, hours, start_date: '2026-12-08T13:00:00+08:00', end_date: '2026-12-08T15:00:00+08:00', leave_type: {name}}], s => new Date(s), local(8, 0), local(8, 23), {}, getSingleDayStoredHours, fail, fail);
                    assert.equal(result[0].dayHours, hours, `${path} ${status} ${name}`);
                }
            }
        }
    }
});

test('both calendar implementations apply stored hours before leave-type branching', () => {
    for (const path of ['../components/AttendanceCalendar.tsx', '../pages/admin/AttendanceCalendarPage.tsx']) {
        const calendar = readFileSync(new URL(path, import.meta.url), 'utf8');
        assert.match(calendar, /getSingleDayStoredHours\(/);
        assert.match(calendar, /if \(storedSingleDayHours !== null\)\s*\{\s*dayHours = storedSingleDayHours;\s*\} else if \(isOvertimeApplication\)/);
        assert.doesNotMatch(calendar, /getApprovedSingleDayStoredHours/);
    }
});
