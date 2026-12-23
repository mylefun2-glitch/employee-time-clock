import type { Employee } from '../types';

// Match new-form defaults, without treating time formatting or rest-day order as changes.
const scheduleDefaults = {
    work_start_time: '08:00', work_end_time: '17:00',
    break_start_time: '12:00', break_end_time: '13:00',
    break2_start_time: null, break2_end_time: null,
    break3_start_time: null, break3_end_time: null,
    rest_days: [0, 6], salary_type: 'MONTHLY', standard_daily_hours: 8
} as const;

const normalizeTime = (value: unknown) => {
    const time = String(value ?? '').trim();
    return /^\d{2}:\d{2}$/.test(time) ? `${time}:00` : time;
};

export const hasEmployeeScheduleChanges = (employee: Employee, submitted: Partial<Employee>): boolean =>
    Object.entries(scheduleDefaults).some(([field, fallback]) => {
        const key = field as keyof Employee;
        if (submitted[key] === undefined) return false;
        const before = employee[key] === undefined ? fallback : employee[key];
        const after = submitted[key];
        if (field.endsWith('_time')) return normalizeTime(before) !== normalizeTime(after);
        if (field === 'rest_days') {
            const normalize = (value: unknown) => [...new Set((value ?? [0, 6]) as number[])].sort().join(',');
            return normalize(before) !== normalize(after);
        }
        if (field === 'standard_daily_hours') return Number(before ?? 8) !== Number(after ?? 8);
        return (before ?? fallback) !== (after ?? fallback);
    });
