import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';

for (const file of ['components/LeaveRequestForm.tsx', 'components/ModificationRequestForm.tsx']) {
    const source = readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
    // Exercise the real effect body with a read-only Supabase stub, before OUT exists.
    const effect = source.slice(source.indexOf('const fetchFlexOffset = async () => {'), source.indexOf('fetchFlexOffset();'));
    const fnSource = effect.replace("await import('../lib/supabase')", '({ supabase: fakeSupabase })');
    test(`${file}: a single IN enables flex and queries the Taiwan day`, async () => {
        const filters = [];
        const query = {
            select() { return this; }, eq() { return this; },
            gte(...args) { filters.push(['gte', ...args]); return this; },
            lte(...args) { filters.push(['lte', ...args]); return this; },
            async order() { return { data: [{ check_type: 'IN', timestamp: '2026-11-03T00:20:35.384Z' }] }; }
        };
        let offset;
        const run = new Function('fakeSupabase', 'employeeId', 'startDate', 'employeeSchedule', 'setFlexOffsetMs',
            `${fnSource}; return fetchFlexOffset();`);
        await run({ from: () => query }, 'test-only', '2026-11-03', { work_start_time: '08:00' }, value => { offset = value; });
        assert.equal(offset, 20 * 60000 + 35384);
        assert.deepEqual(filters, [
            ['gte', 'timestamp', '2026-11-03T00:00:00+08:00'],
            ['lte', 'timestamp', '2026-11-03T23:59:59.999+08:00']
        ]);
    });
}
