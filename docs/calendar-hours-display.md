# Daily calendar hours display (UI only)

Default: `合計` → `9h`. Optional `正／加` → `正 8h｜加 1h`; zero overtime is omitted. Both independent calendars use `CalendarHoursDisplay.tsx` and the pure `calendarHoursDisplay.ts` helper. The browser-local key is `attendance-calendar-hours-mode`; blocked storage falls back to total and does not prevent toggling.

## Meaning and boundaries

- Existing daily/monthly totals, interval union, leave deductions, flex rounding, lunch-duty credits, salary schedules, payroll, queries and mutations are unchanged. The split never adds OT on top of a total already containing it.
- `正` means the evidenced normal **calendar recognition**, not a new payroll or actual-hours policy. It intersects reliable paired punches and the calendars' existing approved work-request intervals with the effective calendar work window, less existing breaks/nonwork deductions and approved OT intervals. It does not assume an eight-hour standard day. Missing schedule or malformed/unpaired punches do not establish normal hours; gaps between real pairs remain unresolved even if the old first/last total spans them.
- `加` uses approved overtime requests' existing `dayHours` allocations, backed by a nonnegative saved request `hours` amount and sufficient included interval evidence. It does not replace the approved amount with elapsed time. Cross-day allocations use the existing calendars' mapping, not the full request amount once per day. Overlapping OT requests are not summed. CO/ALC and names identifying cash/balance conversions are not a second work event. Employee calendar retains name-based identification because its existing read does not include leave-type code; admin can also identify code OT.
- Unapproved outside-schedule work and unreconciled residuals appear as `待確認`, never invented normal or overtime. A saved 0.5h request in a one-hour included interval shows `正 8h｜加 0.5h＊`; tap the badge to expand its exact pending hours and evidence explanation. The compact ＊ prevents narrow desktop cells from clipping normal/overtime components. If known components exceed an existing truncated total, the whole split is unresolved rather than silently shrinking a component. Tooltip/accessibility text explains the ambiguity.
- A complete lunch-duty day's existing 0.5h credit stays within `正`, with a tooltip identifying it as credit, not overtime. Existing duty actual-hours/credited-hours values stay unchanged.
- Toggle lives outside the crowded action header. Phone employee calendar follows the existing admin daily-list pattern below `sm`; seven-column desktop/print grids remain. Day-hour badges occupy their own one-line row with accessible full text for constrained cells. Existing service-schedule badges are not recategorized.

## Local verification

```sh
npm ci --no-audit --no-fund
npm run build:main
node --test tests/calendarHoursDisplay.test.mjs tests/calendarHoursTotals.test.mjs tests/calendarLeaveHours.test.mjs tests/lunchDuty.test.mjs tests/leaveScheduleHours.test.mjs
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
