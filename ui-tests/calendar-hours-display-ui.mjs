// Synthetic real-calendar fixtures only; no credentials, production calls or writes.
// npm install --prefix <external-tools-dir> playwright
// PLAYWRIGHT_MODULE=<external-tools-dir>/node_modules/playwright/index.mjs node ui-tests/calendar-hours-display-ui.mjs
import { build } from 'esbuild';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdir, writeFile, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';
const { chromium, webkit } = await import(process.env.PLAYWRIGHT_MODULE ? pathToFileURL(process.env.PLAYWRIGHT_MODULE).href : 'playwright');
const output = process.env.CALENDAR_UI_OUTPUT || resolve('../calendar-hours-display-artifacts');
await mkdir(output, { recursive: true });
const employee = { id: 'synthetic', name: '測試員工', department: '心安居', is_active: true, work_start_time: '08:00', work_end_time: '17:00', break_start_time: '12:00', break_end_time: '13:00', rest_days: [0, 6] };
const stamp = (day, clock) => `2026-12-${String(day).padStart(2, '0')}T${clock}:00+08:00`;
const logs = [[8, '18:00'], [9, '18:00'], [10, '18:00'], [11, '17:00'], [12, '12:00'], [14, '16:00']].flatMap(([day, out]) => [['IN', '08:00'], ['OUT', out]].map(([check_type, clock]) => ({ id: `${day}-${check_type}`, employee_id: employee.id, check_type, timestamp: stamp(day, clock) })));
logs.push({ id: 'missing', employee_id: employee.id, check_type: 'IN', timestamp: stamp(15, '08:00') });
const leaves = [[8, 1, '17:00', '18:00'], [10, 0.5, '17:00', '18:00'], [12, 4, '08:00', '12:00']].map(([day, hours, start, end]) => ({ id: `ot-${day}`, employee_id: employee.id, status: 'APPROVED', hours, start_date: stamp(day, start), end_date: stamp(day, end), reason: '合成測試', leave_type: { name: '加班登記', color: '#7c3aed', code: 'OT' } }));
const fixtureSource = `
const employee = ${JSON.stringify(employee)};
const tables = { employees: [employee], attendance_logs: ${JSON.stringify(logs)}, leave_requests: ${JSON.stringify(leaves)} };
const mutation = () => { throw Error('Fixture forbids every mutation'); };
export const supabase = { from(table) { const q = { then(resolve) { resolve({data: tables[table] || [], error:null}); } }; for(const name of ['select','eq','neq','or','gte','lte','lt','gt','order','range','single','limit']) q[name] = () => q; for(const name of ['insert','update','delete','upsert']) q[name] = mutation; return q; } };
export const getEmployeeInfo = async () => employee;
export const getEmployeeSchedules = async () => [];
export const getMonthlySalarySchedules = async () => [];
export const lunchDutyService = { list: async () => [{ employee_id: employee.id, duty_date:'2026-12-14', enabled:true }], set:mutation };
export const companyHolidayService = { getAll: async () => [] };
export const shiftService = { getEmployeeShiftRequests:async()=>[], getEmployeeDayOverrides:async()=>[] };
export const importantActivityService = { getForEmployee:async()=>[] };
export const requestService = { withdrawRequest:mutation };
export const deleteAttendanceLog=mutation, deleteAttendanceLogs=mutation, createAttendanceLog=mutation, updateAttendanceLog=mutation, importAttendanceLogs=mutation, importMonthlySalarySchedules=mutation, updateMonthlySalarySchedule=mutation, deleteMonthlySalarySchedule=mutation;
`;
const bundle = await build({
    stdin: { contents: `import React from 'react'; import {createRoot} from 'react-dom/client'; import {MemoryRouter} from 'react-router-dom'; import Employee from './components/AttendanceCalendar'; import Admin from './pages/admin/AttendanceCalendarPage'; const kind = new URLSearchParams(location.search).get('kind'); createRoot(document.getElementById('root')).render(<MemoryRouter initialEntries={['/?employeeId=synthetic&year=2026&month=12']}>{kind === 'admin' ? <Admin/> : <Employee targetEmployeeId="synthetic" readOnly={kind === 'readonly'}/>}</MemoryRouter>);`, resolveDir: process.cwd(), loader: 'tsx' },
    bundle: true, write: false, format: 'iife', define: { 'process.env.NODE_ENV': '"development"' },
    plugins: [{ name: 'synthetic-read-only-boundary', setup(plugin) {
        plugin.onResolve({ filter: /\/(?:MakeupRequestForm|LeaveRequestForm|ModificationRequestForm)$/ }, () => ({ path: 'forms', namespace: 'fixture' }));
        plugin.onResolve({ filter: /(?:\/supabase|\/services\/(?:employee|admin|lunchDutyService|companyHolidayService|shiftService|importantActivityService|requestService))$/ }, () => ({ path: 'data', namespace: 'fixture' }));
        plugin.onLoad({ filter: /.*/, namespace: 'fixture' }, args => ({ contents: args.path === 'forms' ? 'export default function FixtureUnusedModal(){return null}' : fixtureSource, loader: 'js' }));
    } }]
});
const tw = await fetch('https://cdn.tailwindcss.com'); assert.ok(tw.ok);
const tailwind = await tw.text();
// Preserve the actual icon font metrics locally (external requests are blocked).
const fontResponse = await fetch('https://fonts.googleapis.com/css2?family=Material+Symbols+Outlined'); assert.ok(fontResponse.ok);
let fontCss = await fontResponse.text(); const fontUrl = fontCss.match(/url\(([^)]+)\)/)?.[1]; assert.ok(fontUrl);
const fontBytes = Buffer.from(await (await fetch(fontUrl)).arrayBuffer());
fontCss = fontCss.replaceAll(fontUrl, '/icons.woff2');
const html = `<!doctype html><html lang="zh-Hant"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><script src="/tailwind.js"></script><style>${fontCss}body{margin:0;font-family:Inter,'Noto Sans TC',sans-serif;background:#f8fafc}#root{max-width:1400px;margin:auto;padding:12px}</style><div id="root"></div><script src="/fixture.js"></script></html>`;
const server = createServer((req, res) => {
    const path = req.url.split('?')[0];
    res.setHeader('Content-Type', path === '/icons.woff2' ? 'font/woff2' : path.endsWith('.js') ? 'application/javascript' : 'text/html;charset=utf-8');
    res.end(path === '/icons.woff2' ? fontBytes : path === '/tailwind.js' ? tailwind : path === '/fixture.js' ? bundle.outputFiles[0].text : html);
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const origin = `http://127.0.0.1:${server.address().port}`;
const results = [];
try {
    for (const [engine, launcher] of [['chromium', chromium], ['webkit', webkit]]) {
        const browser = await launcher.launch({ headless:true });
        try {
            for (const width of [320, 390, 1440]) for (const kind of ['employee', 'admin', 'readonly']) {
                const context = await browser.newContext({ viewport:{width,height:900}, timezoneId:'Asia/Taipei', isMobile:width < 600, hasTouch:width < 600 });
                const page = await context.newPage();
                const errors = []; const blocked = [];
                page.on('pageerror', e => errors.push(e.message));
                await page.route('**/*', route => route.request().url().startsWith(origin) ? route.continue() : (blocked.push(route.request().url()), route.abort()));
                await page.clock.install({ time: new Date('2026-12-16T12:00:00+08:00') });
                const url = `${origin}/?kind=${kind}`;
                const badge = day => page.locator(`[data-calendar-date="2026-12-${day}"] [data-calendar-hours] span`);
                await page.goto(url);
                await badge('08').getByText('9h', {exact:true}).waitFor();
                assert.equal(await page.getByRole('button',{name:'合計',exact:true}).getAttribute('aria-pressed'),'true');
                const monthlyBefore = await page.getByText(/工時:/).first().textContent();
                await page.getByRole('button',{name:'正／加',exact:true}).click();
                assert.equal((await badge('08').textContent()).trim(),'正 8h｜加 1h');
                assert.equal((await badge('09').textContent()).trim(),'正 8h＊');
                assert.equal((await badge('10').textContent()).trim(),'正 8h｜加 0.5h＊');
                assert.equal((await badge('11').textContent()).trim(),'正 8h');
                assert.equal((await badge('12').textContent()).trim(),'正 0h｜加 4h');
                assert.equal((await badge('14').textContent()).trim(),'正 8h');
                assert.match(await badge('14').getAttribute('title'), /午間值班認列 0.5h，非加班/);
                assert.equal(await badge('15').count(), 0);
                const pendingDetails = page.locator('[data-calendar-date="2026-12-10"] [data-calendar-hours] details');
                await pendingDetails.locator('summary').click();
                assert.equal(await pendingDetails.getAttribute('open'), '');
                assert.match(await pendingDetails.locator('div').innerText(), /待確認 0.5h/);
                await pendingDetails.locator('summary').click();
                assert.equal(await page.getByText(/工時:/).first().textContent(), monthlyBefore);
                await page.reload(); await badge('08').getByText('正 8h｜加 1h',{exact:true}).waitFor();
                assert.equal(await page.evaluate(() => localStorage.getItem('attendance-calendar-hours-mode')), 'split');
                // Preference also follows route changes between the independent calendars.
                const other = kind === 'admin' ? 'employee' : 'admin';
                await page.goto(`${origin}/?kind=${other}`); await badge('08').getByText('正 8h｜加 1h',{exact:true}).waitFor();
                await page.goto(url); await badge('08').getByText('正 8h｜加 1h',{exact:true}).waitFor();
                const overflow = await page.evaluate(() => ({ width:innerWidth, document:document.documentElement.scrollWidth,
                    outside:[...document.querySelectorAll('[data-calendar-hours], [data-calendar-hours-toggle], [data-calendar-date]')].filter(e => e.getBoundingClientRect().right > innerWidth + 1 || e.getBoundingClientRect().left < -1).length,
                    clipped:[...document.querySelectorAll('[data-calendar-hours] span')].filter(e => e.scrollWidth > e.clientWidth).length,
                    wrapped:[...document.querySelectorAll('[data-calendar-hours] span')].filter(e => e.getBoundingClientRect().height > 22).length }));
                assert.ok(overflow.document <= overflow.width && !overflow.outside && !overflow.wrapped && !overflow.clipped, JSON.stringify({engine,width,kind,overflow}));
                await page.screenshot({path:resolve(output,`${engine}-${kind}-${width}.png`),fullPage:true});
                await page.getByRole('button',{name:'合計',exact:true}).click();
                assert.equal((await badge('08').textContent()).trim(), '9h');
                assert.equal(await page.evaluate(() => localStorage.getItem('attendance-calendar-hours-mode')), 'total');
                assert.deepEqual(errors,[]); assert.deepEqual(blocked,[]);
                results.push({engine,width,kind,result:'PASS',monthly:monthlyBefore,overflow});
                await context.close();
            }
            // Storage access failure must not break either rendering or toggling.
            for (const kind of ['employee','admin']) {
                const context = await browser.newContext({timezoneId:'Asia/Taipei'});
                const page = await context.newPage();
                await page.route('**/*', r => r.request().url().startsWith(origin) ? r.continue() : r.abort());
                await page.clock.install({time:new Date('2026-12-16T12:00:00+08:00')});
                await page.addInitScript(() => Object.defineProperty(window,'localStorage',{get(){throw new DOMException('Denied','SecurityError')}}));
                await page.goto(`${origin}/?kind=${kind}`);
                await page.locator('[data-calendar-date="2026-12-08"] [data-calendar-hours]').getByText('9h',{exact:true}).waitFor();
                await page.getByRole('button',{name:'正／加',exact:true}).click();
                await page.locator('[data-calendar-date="2026-12-08"] [data-calendar-hours]').getByText('正 8h｜加 1h',{exact:true}).waitFor();
                results.push({engine,kind,storageDenied:'PASS'}); await context.close();
            }
        } finally { await browser.close(); }
    }
    const hashes = {};
    for (const file of ['lib/calendarHoursDisplay.ts','components/CalendarHoursDisplay.tsx','components/AttendanceCalendar.tsx','pages/admin/AttendanceCalendarPage.tsx']) hashes[file] = createHash('sha256').update(await readFile(file)).digest('hex');
    const report = {syntheticFixture:true,results,hashes,screenshots:output};
    await writeFile(resolve(output,'results.json'),JSON.stringify(report,null,2));
    console.log(JSON.stringify(report,null,2));
} finally { await new Promise(r => server.close(r)); }
