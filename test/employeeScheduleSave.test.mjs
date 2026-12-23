// Offline regression tests: execute the real submit closure and service with a mocked DB.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import ts from 'typescript';

const root = process.env.EMPLOYEE_SCHEDULE_SOURCE_ROOT || path.resolve(import.meta.dirname, '..');
const pay = { base_salary: 32000, hourly_rate: 215, allowance_manager: 2000, allowance_license: 1200, other_allowance: 300 };
const schedule = { work_start_time: '08:00:00', work_end_time: '17:00:00', break_start_time: '12:00:00', break_end_time: '13:00:00', break2_start_time: null, break2_end_time: null, break3_start_time: null, break3_end_time: null, rest_days: [0, 6], salary_type: 'HOURLY', standard_daily_hours: 8 };
const employee = () => ({ id: 'fixture-employee', name: 'Synthetic fixture', join_date: '2026-01-01', ...schedule, ...pay });
const form = (extra = {}) => ({ ...schedule, work_start_time: '08:00', work_end_time: '17:00', rest_days: [6, 0], schedule_effective_date: '2026-07-01', ...extra });
const clone = value => JSON.parse(JSON.stringify(value));

function fixture({ history = [], master = employee(), fail = () => false } = {}) {
    const db = { employees: master ? [clone(master)] : [], employee_schedules: clone(history) };
    const calls = [];
    const supabase = { from(table) {
        const q = { table, op: 'select', filters: [], orders: [] };
        const api = {
            select() { return api; },
            eq(key, value) { q.filters.push(row => row[key] === value); return api; },
            lte(key, value) { q.filters.push(row => row[key] <= value); return api; },
            order(key, options = {}) { q.orders.push([key, options.ascending !== false]); return api; },
            limit(n) { q.limit = n; return api; },
            single() { q.single = true; return api; },
            maybeSingle() { q.single = true; return api; },
            update(data) { q.op = 'update'; q.payload = clone(data); return api; },
            upsert(data) { q.op = 'upsert'; q.payload = clone(data); return api; },
            then(resolve, reject) {
                calls.push(q);
                if (fail(q, calls)) return Promise.resolve({ data: null, error: { message: 'mock database failure' } }).then(resolve, reject);
                let rows = db[table].filter(row => q.filters.every(fn => fn(row)));
                if (q.op === 'update') rows.forEach(row => Object.assign(row, q.payload));
                if (q.op === 'upsert') {
                    rows = q.payload.map(row => {
                        const existing = row.id ? db[table].find(r => r.id === row.id) : undefined;
                        if (existing) { Object.assign(existing, row); return existing; }
                        const created = { id: `fixture-${db[table].length + 1}`, ...(table === 'employees' ? { ...schedule } : {}), ...Object.fromEntries(Object.keys(pay).map(key => [key, 0])), ...row };
                        db[table].push(created);
                        return created;
                    });
                }
                for (const [key, asc] of q.orders.toReversed()) rows.sort((a, b) => (String(a[key]).localeCompare(String(b[key]))) * (asc ? 1 : -1));
                if (q.limit !== undefined) rows = rows.slice(0, q.limit);
                return Promise.resolve({ data: clone(q.single ? rows[0] ?? null : rows), error: null }).then(resolve, reject);
            }
        };
        return api;
    } };
    const cache = new Map();
    function load(file) {
        if (cache.has(file)) return cache.get(file);
        const source = fs.readFileSync(file, 'utf8');
        const module = { exports: {} };
        cache.set(file, module.exports);
        const require = spec => {
            if (spec.endsWith('/supabase')) return { supabase };
            let target = path.resolve(path.dirname(file), spec);
            if (!path.extname(target)) target += '.ts';
            return load(target);
        };
        const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
        vm.runInNewContext(code, { require, module, exports: module.exports, console, Date, Intl, Set, Map }, { filename: file });
        return module.exports;
    }
    const admin = load(path.join(root, 'services/admin.ts'));
    const pagePath = path.join(root, 'pages/admin/EmployeesPage.tsx');
    const source = ts.createSourceFile(pagePath, fs.readFileSync(pagePath, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    let submit;
    function visit(node) {
        if (ts.isVariableDeclaration(node) && node.name.getText(source) === 'handleSubmit') submit = node.initializer.getText(source);
        ts.forEachChild(node, visit);
    }
    visit(source);
    assert.ok(submit, 'actual EmployeesPage submit handler found');
    const dependencies = { ...admin };
    for (const statement of source.statements) {
        if (ts.isImportDeclaration(statement) && statement.moduleSpecifier.text.includes('employeeScheduleForm')) {
            Object.assign(dependencies, load(path.resolve(path.dirname(pagePath), statement.moduleSpecifier.text + '.ts')));
        }
    }
    let refreshed = 0;
    const code = ts.transpileModule(`const run = ${submit};`, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText + '\nrun';
    const run = vm.runInNewContext(code, { ...dependencies, editingEmployee: master, fetchEmployees: () => { refreshed++; }, Date });
    return { db, calls, admin, run, refreshed: () => refreshed };
}
const historyRow = (extra = {}) => ({ id: 'prior', employee_id: 'fixture-employee', effective_date: '2026-01-01', ...schedule, ...pay, ...extra });
const writes = f => f.calls.filter(q => q.table === 'employee_schedules' && q.op === 'upsert');

for (const [name, input] of [
    ['basic-only edit', { contact_phone: 'synthetic' }],
    ['unchanged schedule with date, normalized times and unordered rest days', form()],
    ['date-only edit', { schedule_effective_date: '2026-07-01' }]
]) test(name + ' never writes a schedule or salary', async () => {
    const f = fixture({ history: [historyRow()] });
    await f.run(input);
    assert.equal(writes(f).length, 0);
    for (const key of Object.keys(pay)) assert.equal(f.db.employees[0][key], pay[key]);
});

test('real schedule change without an explicit date fails before any writes', async () => {
    const f = fixture();
    await assert.rejects(f.run({ work_start_time: '09:00' }), /日期|date/i);
    assert.equal(f.calls.filter(q => q.op !== 'select').length, 0);
});

test('real dated change preserves every omitted salary field from applicable history, not future/master', async () => {
    const f = fixture({ history: [historyRow(), historyRow({ id: 'future', effective_date: '2027-01-01', hourly_rate: 500 })], master: { ...employee(), hourly_rate: 500 } });
    await f.run(form({ work_start_time: '09:00' }));
    assert.equal(writes(f).length, 1);
    for (const key of Object.keys(pay)) assert.equal(writes(f)[0].payload[0][key], pay[key]);
    assert.equal(f.refreshed(), 1);
});

test('missing history falls back to a freshly read master, not stale form data', async () => {
    const f = fixture();
    f.db.employees[0].hourly_rate = 240;
    await f.admin.addEmployeeSchedule({ employee_id: employee().id, effective_date: '2026-07-01', ...schedule });
    for (const key of Object.keys(pay)) assert.equal(writes(f)[0].payload[0][key], key === 'hourly_rate' ? 240 : pay[key]);
});

test('explicit zero in dedicated schedule editing remains zero and avoids preservation reads', async () => {
    const f = fixture({ history: [historyRow()] });
    const zeros = Object.fromEntries(Object.keys(pay).map(key => [key, 0]));
    const result = await f.admin.addEmployeeSchedule({ id: 'prior', employee_id: employee().id, effective_date: '2026-01-01', ...schedule, ...zeros });
    assert.equal(result.success, true);
    assert.equal(f.db.employee_schedules.length, 1);
    for (const key of Object.keys(pay)) assert.equal(f.db.employees[0][key], 0);
    assert.equal(f.calls[0].op, 'upsert');
});

test('partial salary payload preserves omitted values but respects explicit zero', async () => {
    const f = fixture({ history: [historyRow()] });
    const result = await f.admin.addEmployeeSchedule({ employee_id: employee().id, effective_date: '2026-07-01', ...schedule, hourly_rate: 0 });
    assert.equal(result.success, true);
    assert.equal(writes(f)[0].payload[0].hourly_rate, 0);
    assert.equal(writes(f)[0].payload[0].allowance_license, pay.allowance_license);
});

for (const failure of ['history-read', 'master-read', 'upsert', 'sync']) test(`${failure} errors are surfaced, never false success`, async () => {
    const f = fixture({ fail: q => failure === 'history-read' ? q.table === 'employee_schedules' && q.op === 'select' : failure === 'master-read' ? q.table === 'employees' && q.op === 'select' : failure === 'upsert' ? q.table === 'employee_schedules' && q.op === 'upsert' : q.table === 'employees' && q.op === 'update' && 'hourly_rate' in q.payload });
    await assert.rejects(f.run(form({ work_start_time: '09:00' })), /mock database failure/);
    assert.equal(f.refreshed(), 0);
    if (failure.endsWith('read')) assert.equal(writes(f).length, 0);
});

test('new employee still receives an initial schedule and verified salary defaults', async () => {
    const f = fixture({ master: null });
    await f.run({ name: 'New synthetic fixture', join_date: '2026-02-01', ...form({ schedule_effective_date: '' }) });
    assert.equal(writes(f).length, 1);
    assert.equal(writes(f)[0].payload[0].effective_date, '2026-02-01');
    for (const key of Object.keys(pay)) assert.equal(writes(f)[0].payload[0][key], 0);
});

test('initial schedule failure is surfaced after employee creation', async () => {
    const f = fixture({ master: null, fail: q => q.table === 'employee_schedules' && q.op === 'upsert' });
    await assert.rejects(f.run({ name: 'New synthetic fixture', ...form() }), /mock database failure/);
    assert.equal(f.refreshed(), 0);
});

test('unverified master salary never silently becomes zero', async () => {
    const master = employee();
    delete master.hourly_rate;
    const f = fixture({ master });
    const result = await f.admin.addEmployeeSchedule({ employee_id: master.id, effective_date: '2026-07-01', ...schedule });
    assert.equal(result.success, false);
    assert.equal(writes(f).length, 0);
});

test('applicable historical zero is preserved, not replaced by nonzero master pay', async () => {
    const f = fixture({ history: [historyRow({ hourly_rate: 0, allowance_license: 0 })] });
    await f.run(form({ work_start_time: '09:00' }));
    assert.equal(writes(f)[0].payload[0].hourly_rate, 0);
    assert.equal(writes(f)[0].payload[0].allowance_license, 0);
});

test('post-upsert latest-schedule read failure is surfaced as a partial save', async () => {
    const f = fixture({ history: [historyRow()], fail: (q, calls) => q.table === 'employee_schedules' && q.op === 'select' && calls.some(call => call.table === 'employee_schedules' && call.op === 'upsert') });
    await assert.rejects(f.run(form({ work_start_time: '09:00' })), /mock database failure/);
    assert.equal(writes(f).length, 1);
    assert.equal(f.refreshed(), 0);
});

test('bulk schedule import retains its explicit salary/zero behavior', async () => {
    const f = fixture();
    const result = await f.admin.importBulkEmployeeSchedules([{ name: employee().name, effective_date: '2026-07-01', ...schedule, ...pay, hourly_rate: 0 }]);
    assert.equal(result.succeeded, 1);
    assert.equal(f.db.employees[0].hourly_rate, 0);
    assert.equal(f.db.employees[0].allowance_license, pay.allowance_license);
});

test('basic update errors stop before any schedule write', async () => {
    const f = fixture({ fail: q => q.table === 'employees' && q.op === 'update' });
    await assert.rejects(f.run(form({ work_start_time: '09:00' })), /mock database failure/);
    assert.equal(writes(f).length, 0);
    assert.equal(f.refreshed(), 0);
});

// A tiny deterministic hook driver runs the real modal render/effect/submit callbacks.
// It does not contact Supabase, and is not a browser/visual acceptance test.
function modalDriver() {
    const states = [], effectDeps = [];
    let cursor = 0, effectCursor = 0, effects = [], props, tree;
    const React = {
        createElement: (type, props, ...children) => ({ type, props: { ...props, children } }),
        useState(initial) {
            const index = cursor++;
            if (!(index in states)) states[index] = typeof initial === 'function' ? initial() : initial;
            return [states[index], value => { states[index] = typeof value === 'function' ? value(states[index]) : value; }];
        },
        useEffect(callback, deps) {
            const index = effectCursor++;
            if (!effectDeps[index] || deps.some((d, i) => d !== effectDeps[index][i])) effects.push(callback);
            effectDeps[index] = deps;
        }
    };
    const module = { exports: {} };
    const code = ts.transpileModule(fs.readFileSync(path.join(root, 'components/admin/EmployeeModal.tsx'), 'utf8'), {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React }
    }).outputText;
    vm.runInNewContext(code, { module, exports: module.exports, require: spec => spec === 'react' ? { ...React, default: React } : {}, Date });
    const render = (nextProps = props) => {
        props = nextProps;
        cursor = 0; effectCursor = 0; effects = [];
        tree = module.exports.default(props);
        if (effects.length) { effects.forEach(fn => fn()); return render(); }
        return tree;
    };
    const find = predicate => {
        const visit = node => {
            if (!node || typeof node !== 'object') return;
            if (predicate(node)) return node;
            for (const child of (node.props?.children ?? []).flat(Infinity)) { const found = visit(child); if (found) return found; }
        };
        return visit(tree);
    };
    return { render, find, submit: () => find(node => node.type === 'form').props.onSubmit({ preventDefault() {} }) };
}

test('real existing-employee modal submits basic fields only, even with legacy null schedules', async () => {
    const driver = modalDriver();
    let payload;
    driver.render({ isOpen: true, employee: { ...employee(), pin: '000001', break_start_time: null, standard_daily_hours: 0 }, onClose() {}, onSubmit: async data => { payload = data; } });
    await driver.submit();
    assert.ok(payload);
    for (const key of [...Object.keys(schedule), 'schedule_effective_date']) assert.equal(key in payload, false, key);
});

test('edit -> close -> create resets hidden schedule state before initial schedule submission', async () => {
    const driver = modalDriver();
    let payload;
    const props = { isOpen: true, employee: { ...employee(), pin: '000001', work_start_time: '10:00', break2_start_time: '15:00', rest_days: [2], salary_type: 'HOURLY' }, onClose() {}, onSubmit: async data => { payload = data; } };
    driver.render(props);
    driver.render({ ...props, isOpen: false });
    driver.render({ ...props, employee: null });
    driver.find(node => node.type === 'input' && node.props.maxLength === 6).props.onChange({ target: { value: '000002' } });
    driver.render();
    await driver.submit();
    assert.ok(payload);
    assert.equal(payload.work_start_time, '08:00');
    assert.equal(payload.break2_start_time, null);
    assert.deepEqual(Array.from(payload.rest_days), [0, 6]);
    assert.equal(payload.salary_type, 'MONTHLY');
    assert.equal(payload.standard_daily_hours, 8);
    assert.match(payload.schedule_effective_date, /^\d{4}-\d{2}-\d{2}$/);
});
