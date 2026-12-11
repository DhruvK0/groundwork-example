# Design note: Build (Phase 4) — scheduling, crews, time, daily logs, materials

**Users:** PM/foreman, crew. **Job:** put sold work on crews' calendars, know capacity, capture hours/materials as they happen.

## Decisions
- **Crews** (name, color, lead, members, hours/week). **ScheduleBlock** = crew × job × date range; drag a block to another day/crew on the board.
- **Capacity**: backlog crew-weeks = remaining estimated labor hours on sold, unfinished jobs ÷ (sum of crew hours per week).
- **Tasks** generated from baseline estimate sections at contract time (one task per section, estimated hours = section labor hours); change orders add tasks.
- **Crew mobile view** (`/crew`): today's blocks for my crew, address with map link, scope (no cost), clock in/out per job, add photo, daily log.
- **Time entry** cost = hours × the user's burdened rate (set per person). Writes a LABOR cost entry; live.
- **Daily log**: date, weather, notes, crew hours summary, materials used, photos.
- **Material ordering**: purchase list from the *current contract* (baseline + approved COs) in purchasing units, grouped by vendor → one-click purchase orders. Receiving a PO (or entering a receipt) writes a MATERIAL cost entry.
