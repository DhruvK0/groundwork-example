# Design note: Foundation (Phase 1)

## Users and jobs-to-be-done
- **Owner / office:** see every job, who touched it, and where it is in its life.
- **Sales / designer / estimator / PM:** open one job and find everything about it in one place.
- **Guest (freelance designer, sub, vendor):** see and add files on the jobs they were invited to, nothing else.

## Decisions
1. **The job is the lead.** A `Job` row is created at first contact with stage `LEAD` and keeps the same ID to warranty.
   Lead-only fields (source, budget range, timeline, decision-maker, qualification notes) live on the job.
   This is the simplest way to guarantee "nothing is typed twice". A separate `Lead` table would just be a copy.
2. **Client ≠ property.** A client has many properties; a job points at one property (and its client).
   Addresses exist only on `Property`.
3. **State machine in code, history in the DB.** Allowed transitions are a table in `src/lib/lifecycle.ts`.
   Every transition writes a `JobStageEvent` (from, to, who, when, why) and an `AuditLog` row in the same DB transaction.
4. **Lost needs a reason** from a fixed list (price, timing, competitor, no response, not a fit, other) plus free text.
   Lost can be reopened back to `ESTIMATE` (deals revive), and that is logged too.
5. **Roles** are one enum per user: OWNER, SALES, DESIGNER, ESTIMATOR, PM, CREW, OFFICE, GUEST.
   Guests see only jobs with a `GuestGrant`, with scopes (VIEW_SCOPE, UPLOAD_FILES, COMMENT, VIEW_SCHEDULE).
   Cost and margin are visible only to OWNER, ESTIMATOR, PM, OFFICE, SALES (`canSeeCost`). Crew, guest and client never see them.
6. **Audit log** is append-only: entity, entity id, action, actor, JSON diff, timestamp. Written by a helper used in every mutation
   that touches price, scope or stage.
7. **Attachments** are stored on local disk (`/uploads`) behind an authorization check, with a DB row (job, uploader, name, mime, size, kind).
   Swappable for S3/Supabase storage later.

## States
LEAD → SITE_VISIT → DESIGN → ESTIMATE → PROPOSAL_SENT → WON | LOST
WON → CONTRACTED → SCHEDULED → IN_PROGRESS → SUBSTANTIALLY_COMPLETE → FINAL_INVOICE → CLOSED → WARRANTY → ARCHIVED
Skips allowed where real life skips: LEAD → ESTIMATE (no design needed), SITE_VISIT → ESTIMATE. Any pre-WON stage → LOST.

## Edge cases
- Same client, second property, second job: fine; the client page lists both.
- Reassigning salesperson after won: allowed, audit-logged (matters for commissions later).
- Guest whose grant is revoked: loses access immediately (checked per request).
- Deleting: jobs are never hard-deleted; they go to ARCHIVED or LOST.

## Assumptions (flag for Dhruv)
- **Demo auth:** a "sign in as" picker with a cookie. Real auth (email magic link / SSO, org invites) is a later swap behind `getCurrentUser()`.
- Single organization in the UI, but every row carries `orgId` so multi-tenant works later.
