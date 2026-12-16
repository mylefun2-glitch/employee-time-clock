import type { CalendarHoursMode } from './calendarHoursDisplay';

interface ScheduleRow { service_mins: number; shift_type: string }
export interface CalendarScheduleHoursSplit {
    normal: number;
    overtime: number;
    pending: number;
    reason?: string;
}
const knownShift = (type: string) => ['正常班', '增-轉場', '休息日班', '國假', '國定假日', '例假日', '例假日班'].includes(type);

/** Display-only projection of payroll/server/src/routes/payroll.js:
 * scheduledHoursMap / empDailyData (also getFreshAttendanceSummary's fallback).
 * Sum positive service minutes for the DAY, including 增-轉場. Holiday/routine
 * rest day wins, then rest day, otherwise normal-day cap 8h. This rule is used
 * there for HOURLY schedule-based hours, not MONTHLY salaries or punch OT.
 * Unknown evidence fails closed instead of using payroll's generic else branch.
 * Never feed these values back into service_mins, month totals or payroll.
 */
export function splitCalendarScheduleHours(rows: readonly ScheduleRow[], salaryType?: string): CalendarScheduleHoursSplit {
    const validMinutes = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n >= 0;
    const positive = rows.filter(row => validMinutes(row.service_mins) && row.service_mins > 0);
    const total = positive.reduce((sum, row) => sum + row.service_mins, 0) / 60;
    const unresolved = (reason: string): CalendarScheduleHoursSplit => ({ normal: 0, overtime: 0, pending: total, reason });
    if (rows.some(row => !validMinutes(row.service_mins)) || !Number.isFinite(total)) return unresolved('班表分鐘缺漏或無效，分類待確認');
    if (salaryType !== 'HOURLY') return unresolved('薪制不明或非時薪制，沒有對應的每日班表正／加規則，分類待確認');
    if (positive.some(row => !knownShift(row.shift_type))) return unresolved('班別缺漏或未知，分類待確認');
    const types = positive.map(row => row.shift_type);
    const isNatHoliday = types.some(type => type.includes('國假') || type.includes('國定假日'));
    const isRoutineDayOff = types.some(type => type.includes('例假日'));
    const isRestDay = types.some(type => type.includes('休息日'));
    // The eight-hour cap here is the existing salary-schedule algorithm, NOT
    // an assumption about punches, effective standard_daily_hours or approval.
    const normal = isNatHoliday || isRoutineDayOff || isRestDay ? 0 : Math.min(8, total);
    return { normal, overtime: total - normal, pending: 0 };
}

const displayHours = (hours: number) => Number(hours.toFixed(1));
export function formatCalendarScheduleHours(totalText: string, split: CalendarScheduleHoursSplit, mode: CalendarHoursMode) {
    const pieces = [`正 ${displayHours(split.normal)}h`];
    if (split.overtime > 0) pieces.push(`加 ${displayHours(split.overtime)}h`);
    const title = [
        `班表合計 ${totalText}H`,
        ...(split.reason ? [split.reason] : [`班表正常 ${displayHours(split.normal)}h`, `班表加班 ${displayHours(split.overtime)}h`, '沿用時薪制班表分類（每日加總含轉場；休息日／國假／例假全列加班；正常日上限8h）']),
        '班表分類，非核准打卡加班；不變更薪資或月合計'
    ].join('｜');
    return { text: mode === 'total' ? `合計 ${totalText}H` : split.reason ? `待確認 ${totalText.replace(/\.0$/, '')}h` : pieces.join('｜'), title };
}
