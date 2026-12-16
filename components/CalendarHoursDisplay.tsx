import React, { useEffect, useState } from 'react';
import { CalendarScheduleHoursSplit, formatCalendarScheduleHours } from '../lib/calendarScheduleHoursDisplay';
import { CalendarHoursMode, CalendarHoursSplit, CALENDAR_HOURS_MODE_KEY, formatCalendarHours, readCalendarHoursMode, writeCalendarHoursMode } from '../lib/calendarHoursDisplay';

export function useCalendarHoursMode() {
    const [mode, setMode] = useState<CalendarHoursMode>(() => readCalendarHoursMode());
    useEffect(() => {
        const onStorage = (event: StorageEvent) => {
            if (event.key === CALENDAR_HOURS_MODE_KEY || event.key === null) setMode(readCalendarHoursMode());
        };
        window.addEventListener('storage', onStorage);
        return () => window.removeEventListener('storage', onStorage);
    }, []);
    const changeMode = (value: CalendarHoursMode) => {
        setMode(value);
        writeCalendarHoursMode(value);
    };
    return [mode, changeMode] as const;
}

export function CalendarHoursToggle({ mode, onChange }: { mode: CalendarHoursMode; onChange: (mode: CalendarHoursMode) => void }) {
    return <div className="flex justify-end print:hidden" data-calendar-hours-toggle>
        <div role="group" aria-label="每日工時顯示" className="inline-flex items-center gap-1 rounded-lg bg-slate-100 p-1 text-xs font-bold">
            {([['total', '合計'], ['split', '正／加']] as const).map(([value, label]) => <button
                key={value} type="button" aria-pressed={mode === value} onClick={() => onChange(value)}
                className={`rounded-md px-3 py-1.5 whitespace-nowrap focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-600 ${mode === value ? 'bg-white text-blue-700 shadow-sm' : 'text-slate-500 hover:text-slate-800'}`}
            >{label}</button>)}
        </div>
    </div>;
}

export function CalendarScheduleDayHours({ totalText, split, mode }: { totalText: string; split: CalendarScheduleHoursSplit; mode: CalendarHoursMode }) {
    const display = formatCalendarScheduleHours(totalText, split, mode);
    const badge = <span title={display.title} aria-label={display.title} className="inline-block max-w-full align-top text-[10px] font-black text-violet-600 bg-violet-50 px-1.5 py-0.5 rounded-full border border-violet-100 whitespace-nowrap">
        {display.text}
    </span>;
    return <div className="min-w-0 mb-2" data-calendar-schedule-hours>
        {split.reason ? <details onClick={event => event.stopPropagation()}>
            <summary className="list-none cursor-pointer" aria-label="班表工時分類待確認，點開查看原因">{badge}</summary>
            <div className="mt-1 text-[10px] leading-relaxed text-amber-800 break-words whitespace-normal">{display.title}</div>
        </details> : badge}
    </div>;
}

export function CalendarDayHours({ total, split, mode }: { total: number; split: CalendarHoursSplit; mode: CalendarHoursMode }) {
    const display = formatCalendarHours(total, split, mode);
    const badge = <span title={display.title} aria-label={display.title} className="inline-block max-w-full truncate align-top text-[10px] font-black text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded-full border border-emerald-100 whitespace-nowrap">
        {display.text}
    </span>;
    return <div className="min-w-0 mb-2" data-calendar-hours>
        {split.pending > 0 ? <details onClick={event => event.stopPropagation()}>
            <summary className="list-none cursor-pointer" aria-label="工時含待確認時數，點開查看明細">{badge}</summary>
            <div className="mt-1 text-[10px] leading-relaxed text-amber-800 break-words whitespace-normal">{display.title}</div>
        </details> : badge}
    </div>;
}
