// Presentation only: never feed these allocations back into attendance/payroll totals.
export type CalendarHoursMode = 'total' | 'split';
export const CALENDAR_HOURS_MODE_KEY = 'attendance-calendar-hours-mode';
type Interval = { start: Date; end: Date };
type Range = [number, number];
interface CalendarRequest {
    id: string; status: string; start_date: string; end_date: string;
    hours?: number | null; dayHours?: number;
    leave_type?: { name: string; code?: string };
}
export interface CalendarHoursSplit {
    normal: number; overtime: number; pending: number; dutyCredit: number; conflict: boolean;
}
const round = (n: number) => Math.round(n * 100) / 100;
const validHours = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n >= 0;
const range = (iv: Interval): Range => [iv.start.getTime(), iv.end.getTime()];
function union(ivs: Range[]): Range[] {
    const result: Range[] = [];
    for (const [a, b] of ivs.filter(([a, b]) => Number.isFinite(a) && Number.isFinite(b) && b > a).sort((x, y) => x[0] - y[0])) {
        const last = result[result.length - 1];
        if (last && a <= last[1]) last[1] = Math.max(last[1], b); else result.push([a, b]);
    }
    return result;
}
function subtract(ivs: Range[], cuts: Range[]): Range[] {
    let result = union(ivs);
    for (const [a, b] of union(cuts)) result = result.flatMap(([x, y]) => b <= x || a >= y ? [[x, y] as Range] : [[x, Math.min(a, y)], [Math.max(b, x), y]].filter(([s, e]) => e > s) as Range[]);
    return result;
}
const hours = (ivs: Range[]) => union(ivs).reduce((sum, [a, b]) => sum + (b - a) / 3600000, 0);
const intersect = (ivs: Range[], windows: Range[]): Range[] => union(ivs.flatMap(([a, b]) => windows.map(([x, y]) => [Math.max(a, x), Math.min(b, y)] as Range)));

/** Allocate only evidenced parts of the EXISTING calendar total. A request's saved
 * daily amount is authoritative; elapsed duration is only an inclusion/overlap bound.
 * CO/ALC/balance conversions are not a second work event. Unapproved out-of-window
 * punches, overlapping requests and unreconciled residuals remain 待確認, not 正/加.
 */
export function splitCalendarHours(input: {
    totalHours: number; actualHours: number; normalWindow: Interval | null;
    requestWorkIntervals: Interval[]; effectivePunch: Interval | null;
    punches: { check_type: string; timestamp: string }[];
    subtractiveIntervals: Interval[]; leaves: CalendarRequest[]; dutyCredit: boolean;
}): CalendarHoursSplit {
    const total = validHours(input.totalHours) ? input.totalHours : 0;
    const cuts = input.subtractiveIntervals.map(range);
    const evidence = input.requestWorkIntervals.map(range);
    const punches = input.punches;
    const reliable = punches.length > 0 && punches.length % 2 === 0 && punches.every((p, i) =>
        p.check_type === (i % 2 ? 'OUT' : 'IN') && Number.isFinite(Date.parse(p.timestamp)) &&
        (i === 0 || Date.parse(p.timestamp) > Date.parse(punches[i - 1].timestamp)));
    if (reliable && input.effectivePunch) {
        const pairs: Range[] = [];
        for (let i = 0; i < punches.length; i += 2) pairs.push([Date.parse(punches[i].timestamp), Date.parse(punches[i + 1].timestamp)]);
        evidence.push(...intersect(pairs, [range(input.effectivePunch)]));
    }
    const netEvidence = subtract(evidence, cuts);
    const requests = input.leaves.filter(r => {
        const name = r.leave_type?.name || '';
        return r.status?.toUpperCase() === 'APPROVED' && !['CO', 'ALC'].includes(r.leave_type?.code || '') &&
            !/折現|折算|餘額|補休/.test(name) && (r.leave_type?.code === 'OT' || /加班|\bovertime\b|\bOT\b/i.test(name));
    });
    const otRanges: Range[] = requests.map(r => [Date.parse(r.start_date), Date.parse(r.end_date)]);
    let overtime = 0;
    requests.forEach((r, i) => {
        const [a, b] = otRanges[i];
        const overlaps = otRanges.some(([x, y], j) => j !== i && a < y && b > x);
        // dayHours already contains the calendars' cross-day allocation. Do not
        // repeat full stored hours, recalculate OT, or add a request onto the total.
        if (!overlaps && validHours(r.hours) && validHours(r.dayHours) && b > a) {
            const included = hours(intersect(netEvidence, [[a, b]]));
            if (r.dayHours <= included + 0.011) overtime += r.dayHours;
        }
    });
    const normalEvidence = input.normalWindow ? hours(subtract(intersect(netEvidence, [range(input.normalWindow)]), otRanges)) : 0;
    const dutyCredit = input.dutyCredit && reliable && validHours(input.actualHours) ? Math.max(0, total - input.actualHours) : 0;
    const normal = round(normalEvidence + dutyCredit);
    overtime = round(overtime);
    // Existing slight-overrun truncation can conflict with approved request hours.
    // Do not silently shrink normal or overtime to make an attractive equation.
    const conflict = normal + overtime > total + 0.011;
    if (conflict) return { normal: 0, overtime: 0, pending: total, dutyCredit, conflict };
    return { normal, overtime, pending: round(Math.max(0, total - normal - overtime)), dutyCredit, conflict };
}
export function formatCalendarHours(total: number, split: CalendarHoursSplit, mode: CalendarHoursMode) {
    const pieces = [`正 ${split.normal}h`];
    if (split.overtime > 0) pieces.push(`加 ${split.overtime}h`);
    if (split.pending > 0) pieces.push(`待確認 ${split.pending}h`);
    const title = [`月曆合計 ${total}h`, `正常認列 ${split.normal}h`, `核准加班 ${split.overtime}h`,
        ...(split.pending > 0 ? [`待確認 ${split.pending}h（班外、缺少證據或申請與合計未能對應）`] : []),
        ...(split.dutyCredit > 0 ? [`含午間值班認列 ${round(split.dutyCredit)}h，非加班`] : []),
        ...(split.conflict ? ['核准申請與既有合計不一致，拆分待確認'] : [])].join('｜');
    return { text: mode === 'total' ? `${total}h` : pieces.join('｜'), title };
}
// Lazy reads and caught access protect SSR, blocked storage and quota failures.
export function readCalendarHoursMode(storage?: Pick<Storage, 'getItem'>): CalendarHoursMode {
    try { return (storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined))?.getItem(CALENDAR_HOURS_MODE_KEY) === 'split' ? 'split' : 'total'; }
    catch { return 'total'; }
}
export function writeCalendarHoursMode(mode: CalendarHoursMode, storage?: Pick<Storage, 'setItem'>) {
    try { (storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined))?.setItem(CALENDAR_HOURS_MODE_KEY, mode); }
    catch { /* Display remains usable without persistence. */ }
}
