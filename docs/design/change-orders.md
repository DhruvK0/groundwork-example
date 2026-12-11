# Design note: Change orders (Phase 5)

**Job:** change scope mid-build and have price, scope, tasks, materials, schedule and billing all agree, in one action.

## Decisions
- A CO is a list of **delta lines** using the same catalog/assemblies as estimates. Removing baseline scope copies the line with negative quantity. Cost/price/margin are computed by the same math.
- CO has schedule impact (days) and a billing rule: add to next invoice (default) or bill on approval.
- Client approves via portal link with the same e-sign flow.
- **Approval is one DB transaction** that: marks the CO approved, adds a task (hours from labor lines), shifts the job's last schedule block by the impact days, adds a billing item to the next unbilled milestone (or a new item), accrues commission on the delta, writes the audit log. Contract value and material list are **derived** (baseline + approved COs), so they update automatically and can't drift.
- Allowed only in SCHEDULED, IN_PROGRESS, SUBSTANTIALLY_COMPLETE.
