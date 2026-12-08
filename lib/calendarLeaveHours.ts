/**
 * The request's persisted hours are authoritative for every single-day card,
 * including pending requests. Approval controls accounting, not the displayed
 * application amount. Multi-day requests retain the existing daily allocation.
 */
export const getSingleDayStoredHours = (
    _status: string | null | undefined,
    hours: number | null | undefined,
    start: Date,
    end: Date
): number | null => {
    if (hours == null || !Number.isFinite(hours) || hours < 0) {
        return null;
    }

    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end <= start) {
        return null;
    }

    const isSameLocalDay = start.getFullYear() === end.getFullYear()
        && start.getMonth() === end.getMonth()
        && start.getDate() === end.getDate();

    return isSameLocalDay ? hours : null;
};
