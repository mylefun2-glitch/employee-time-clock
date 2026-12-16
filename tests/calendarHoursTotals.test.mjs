// Differential execution of the actual monthData bodies at production HEAD and
// the working tree. Synthetic inputs only; no database/network clients imported.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import * as dateFns from 'date-fns';
import ts from 'typescript';
const loadPure = async file => {
    const js = ts.transpileModule(readFileSync(new URL(file, import.meta.url), 'utf8'), {compilerOptions:{module:ts.ModuleKind.ESNext}}).outputText;
    return import(`data:text/javascript,${encodeURIComponent(js)}`);
};
process.env.TZ = 'Asia/Taipei';
const display = await loadPure('../lib/calendarHoursDisplay.ts');
const duty = await loadPure('../lib/lunchDuty.ts');
const saved = await loadPure('../lib/calendarLeaveHours.ts');
const local = (d, h) => new Date(2026,11,d,0,h*60);
function calculator(source) {
    const marker = 'const monthData = useMemo(() => {';
    const start = source.indexOf(marker) + marker.length;
    const end = source.indexOf('}, [days, logs', start);
    assert.ok(start >= marker.length && end > start);
    const body = ts.transpileModule(source.slice(start,end),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.None}}).outputText;
    return new Function('ctx', `const {days,logs,leaves,makeupRequests,shiftRequests,importantActivities,dayOverrides,lunchDuties,companyHolidays,historicalSchedules,targetEmployee,employees,selectedEmployeeId,format,isSameDay,parseISO,getDay,isNationalHoliday,CheckType,getSingleDayStoredHours,calculateLeaveHoursDetailed,calculateOTHours,DUTY_BREAKS,dutyCreditedHours,splitCalendarHours}=ctx; ${body}`);
}
const baseEmployee = {id:'fixture',department:'心安居',work_start_time:'08:00',work_end_time:'17:00',break_start_time:'12:00',break_end_time:'13:00',rest_days:[0,6]};
const punch = (d,h,type) => ({id:`${d}-${h}-${type}`,check_type:type,timestamp:local(d,h).toISOString(),employee_id:'fixture'});
const leave = (d,a,b,hours,name='加班登記',status='APPROVED') => ({id:`${d}-${a}-${name}`,employee_id:'fixture',start_date:local(d,a).toISOString(),end_date:local(d,b).toISOString(),hours,status,leave_type:{name,code:name==='加班登記'?'OT':'',color:'#7c3aed'}});
const scenarios = [
    {name:'empty',logs:[]},
    ...[16,17,17.25,17.5,18,19].map(out=>({name:`OUT ${out}`,logs:[punch(8,8,'IN'),punch(8,out,'OUT')]})),
    ...[8.25,8.5,8.75,9].map(start=>({name:`flex ${start}`,logs:[punch(8,start,'IN'),punch(8,18,'OUT')]})),
    {name:'missing out',logs:[punch(8,8,'IN')]},
    {name:'malformed punches',logs:[punch(8,8,'OUT'),punch(8,18,'IN')]},
    {name:'paired gap',logs:[punch(8,8,'IN'),punch(8,10,'OUT'),punch(8,11,'IN'),punch(8,18,'OUT')]},
    {name:'approved OT',logs:[punch(8,8,'IN'),punch(8,18,'OUT')],leaves:[leave(8,17,18,1)]},
    {name:'approved shortened amount',logs:[punch(8,8,'IN'),punch(8,18,'OUT')],leaves:[leave(8,17,18,0.5)]},
    ...['PENDING','REJECTED','WITHDRAW_PENDING'].map(status=>({name:status,logs:[punch(8,8,'IN'),punch(8,18,'OUT')],leaves:[leave(8,17,18,1,'加班登記',status)]})),
    {name:'request only',logs:[],leaves:[leave(8,8,17,8,'公出')]},
    {name:'private leave',logs:[punch(8,8,'IN'),punch(8,18,'OUT')],leaves:[leave(8,10,12,2,'事假')]},
    {name:'holiday',logs:[punch(8,8,'IN'),punch(8,18,'OUT')],companyHolidays:[{holiday_date:'2026-12-08',name:'合成停班'}]},
    {name:'rest day overtime',logs:[punch(12,8,'IN'),punch(12,12,'OUT')],leaves:[leave(12,8,12,4)]},
    {name:'duty credited',logs:[punch(14,8,'IN'),punch(14,16,'OUT')],lunchDuties:[{duty_date:'2026-12-14',enabled:true}]},
    {name:'duty late',logs:[punch(14,9,'IN'),punch(14,16,'OUT')],lunchDuties:[{duty_date:'2026-12-14',enabled:true}]},
    {name:'day override',logs:[punch(8,8,'IN'),punch(8,18,'OUT')],dayOverrides:[{override_date:'2026-12-08',work_start_time:'09:00',work_end_time:'18:00'}]},
    {name:'missing schedule',logs:[punch(8,8,'IN'),punch(8,17,'OUT')],employee:{work_start_time:null,work_end_time:null}},
];
for (const path of ['components/AttendanceCalendar.tsx','pages/admin/AttendanceCalendarPage.tsx']) test(`unchanged production calendar totals: ${path} (${scenarios.length} scenarios)`,()=>{
    const before = calculator(execFileSync('git',['show',`ac4e9fd1a11146ccb60e5221a5c81787b7bb480e:${path}`],{encoding:'utf8'}));
    const after = calculator(readFileSync(new URL(`../${path}`,import.meta.url),'utf8'));
    for (const scenario of scenarios) {
        const makeInput = () => {
            const employee = {...baseEmployee,...scenario.employee};
            return {...dateFns,...display,...duty,...saved,CheckType:{IN:'IN',OUT:'OUT'},isNationalHoliday:()=>false,
                days:Array.from({length:31},(_,i)=>local(i+1,0)), targetEmployee:employee,employees:[employee],selectedEmployeeId:'fixture',
                logs:scenario.logs,leaves:scenario.leaves||[],makeupRequests:[],shiftRequests:[],importantActivities:[],dayOverrides:scenario.dayOverrides||[],lunchDuties:scenario.lunchDuties||[],companyHolidays:scenario.companyHolidays||[],historicalSchedules:[],
                calculateOTHours:()=>0,calculateLeaveHoursDetailed:()=>({finalHours:0})};
        };
        const old = before(makeInput()), current = after(makeInput());
        for (const date of Object.keys(old)) for (const key of ['hours','actualHours','grossHours','breakHours']) assert.equal(current[date][key],old[date][key],`${scenario.name} ${date} ${key}`);
        if (scenario.name === 'missing schedule') assert.equal(current['2026-12-08'].hoursSplit.normal,0,'fallback schedule must not confirm normal hours');
    }
});
