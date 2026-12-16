# Daily calendar hours display (UI only)

Default: `合計` → `9h`. Optional `正／加` → `正 8h｜加 1h`; zero overtime is omitted. Both independent calendars use `CalendarHoursDisplay.tsx` and the pure `calendarHoursDisplay.ts` helper. The browser-local key is `attendance-calendar-hours-mode`; blocked storage falls back to total and does not prevent toggling.

## Meaning and boundaries

- Existing daily/monthly totals, interval union, leave deductions, flex rounding, lunch-duty credits, salary schedules, payroll, queries and mutations are unchanged. The split never adds OT on top of a total already containing it.
- `正` means the evidenced normal **calendar recognition**, not a new payroll or actual-hours policy. It intersects reliable paired punches and the calendars' existing approved work-request intervals with the effective calendar work window, less existing breaks/nonwork deductions and approved OT intervals. It does not assume an eight-hour standard day. Missing schedule or malformed/unpaired punches do not establish normal hours; gaps between real pairs remain unresolved even if the old first/last total spans them.
- `加` uses approved overtime requests' existing `dayHours` allocations, backed by a nonnegative saved request `hours` amount and sufficient included interval evidence. It does not replace the approved amount with elapsed time. Cross-day allocations use the existing calendars' mapping, not the full request amount once per day. Overlapping OT requests are not summed. CO/ALC and names identifying cash/balance conversions are not a second work event. Employee calendar retains name-based identification because its existing read does not include leave-type code; admin can also identify code OT.
- Unapproved outside-schedule work and unreconciled residuals appear as `待確認`, never invented normal or overtime. A saved 0.5h request in a one-hour included interval shows `正 8h｜加 0.5h＊`; tap the badge to expand its exact pending hours and evidence explanation. The compact ＊ prevents narrow desktop cells from clipping normal/overtime components. If known components exceed an existing truncated total, the whole split is unresolved rather than silently shrinking a component. Tooltip/accessibility text explains the ambiguity.
- A complete lunch-duty day's existing 0.5h credit stays within `正`, with a tooltip identifying it as credit, not overtime. Existing duty actual-hours/credited-hours values stay unchanged.
- Toggle lives outside the crowded action header. Phone employee calendar follows the existing admin daily-list pattern below `sm`; seven-column desktop/print grids remain. Day-hour badges occupy their own one-line row with accessible full text for constrained cells.

## Purple service-schedule badges

The admin calendar's purple `合計 9.8H` / `合計 6.7H` badge reads `monthly_salary_schedules.service_mins`, independently of the green punch/leave badge. It now uses the same browser-local `合計` / `正／加` preference through `CalendarScheduleDayHours`; `lib/calendarScheduleHoursDisplay.ts` is a separate **presentation-only** classifier. The total mode keeps the original `toFixed(1)` string, including `合計 9.0H`. It does not change `totalServiceMins`, `totalMonthlyHours`, queries, salary calculations or any saved fields.

### Classification provenance (not a new eight-hour policy)

`payroll/server/src/routes/payroll.js` has the existing `empDailyData` → `scheduledHoursMap` categorizer (around lines 722–792), also repeated in `getFreshAttendanceSummary`'s fallback (around lines 255–301). It groups **positive minutes for the whole employee-day**, including `增-轉場`, then applies:

1. A `國假` / `國定假日` / `例假日` label makes all of that day's service hours overtime.
2. Otherwise a `休息日` label makes all of that day's service hours overtime.
3. Otherwise the documented normal-day category uses at most **8 normal hours**, with the remainder overtime. The cap is once per day, not once per service row. This is taken from that schedule algorithm, not inferred from punch durations, a blanket `>8` guess, `standard_daily_hours`, or approved OT requests.

Those values are used by the payroll **HOURLY** schedule fallback; the MONTHLY branch instead counts standard weekdays and does not establish a daily service-schedule split. Accordingly the display only applies this categorizer to an evidenced `HOURLY` salary type: the most recent effective `employee_schedules.salary_type` for the day, falling back to the existing employee record when absent. Non-hourly/unknown salary types, missing/unknown shift labels or malformed minutes show **`待確認 …h`**, with an expandable reason and full accessible text. Known mixed shift labels retain the existing payroll holiday/rest priority and the admin calendar's existing anomaly warnings. No payroll/API module was edited.

Examples: normal-day 588 minutes (including transfer) → `正 8h｜加 1.8h`; rest-day 402 minutes → `正 0h｜加 6.7h`; normal-day 402 minutes → `正 6.7h`. These are **schedule classifications, not approved punch OT**. The badge sits in its own one-line row, rather than competing with date/action icons.

The employee calendar currently has **no `monthly_salary_schedules` query or purple service badge**. Its superficially similar daily badge is the green punch/leave total. This repair deliberately does not add a new employee data source or alter its monthly totals; the existing toggle, persistence, green badge, and read-only behavior are retained and browser-tested for both route components.

`tests/calendarScheduleHoursDisplay.test.mjs` executes the actual payroll categorizer as its oracle for supported rows, including transfer, multi-row daily caps, holiday/rest precedence and zero rows. The real React browser fixture now returns nonempty synthetic salary schedules; it asserts actual purple-badge text, pending reasons, historical salary transitions, zero-OT omission, total-mode restoration, one-line/unclipped layout and unchanged month totals in addition to the existing green assertions.

## Local verification

```sh
npm ci --no-audit --no-fund
npm --prefix payroll/client ci --no-audit --no-fund
npm run build
node --test tests/calendarScheduleHoursDisplay.test.mjs tests/calendarHoursDisplay.test.mjs tests/calendarHoursTotals.test.mjs tests/calendarLeaveHours.test.mjs tests/lunchDuty.test.mjs tests/leaveScheduleHours.test.mjs
```

`calendarHoursTotals.test.mjs` executes both actual monthData calculation bodies against the production baseline SHA `ac4e9fd1a11146ccb60e5221a5c81787b7bb480e`, with 27 synthetic scenarios each; daily hours/actual/gross/break totals must remain identical. Leave fallback calculators are stubbed identically in this isolated differential test; dedicated existing tests exercise their rules.

Real React calendar fixture (no authentication, real people or data mutations):

```sh
npm install --prefix "$HOME/.hermes/cache/scratch/calendar-hours-test-tools" playwright
"$HOME/.hermes/cache/scratch/calendar-hours-test-tools/node_modules/.bin/playwright" install chromium webkit
PLAYWRIGHT_MODULE="$HOME/.hermes/cache/scratch/calendar-hours-test-tools/node_modules/playwright/index.mjs" node ui-tests/calendar-hours-display-ui.mjs
```

Fixture verifies employee/admin/read-only modes in Chromium and WebKit at 320/390/1440px, total/split values, approved fractional hours, pending residual, rest-day OT, lunch credit, unchanged monthly total, reload/route persistence, denied storage, no page errors or horizontal overflow. It downloads the app's Tailwind runtime and icon font before execution, serves them locally and blocks all non-fixture browser requests. Screenshots/source hashes/results are written outside the repo to `../calendar-hours-display-artifacts` (override with `CALENDAR_UI_OUTPUT`). This is browser-engine simulation, not physical-iPhone or authenticated-production verification.

Known baseline verification limitations: repository-wide `tsc --noEmit` already fails on unrelated dotenv/export/Deno diagnostics; `scripts/test-attendance-flex.mjs` already fails with `ReferenceError: dutyBreaks is not defined` on the unmodified production revision. Both were reproduced in a separate baseline archive. Neither is repaired by this display-only change. The existing leave-schedule test may log a failed holiday lookup and use defaults; tests pass.
