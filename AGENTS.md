<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch (`main`) sync back to Lovable and
> show up in the editor, so keep `main` in a working state.
>
> **How to land changes so Lovable can update the preview:**
> 1. `git fetch origin main` and branch from the latest `origin/main`.
> 2. Commit on the feature branch and `git push -u origin <feature-branch>`.
> 3. Update local `main` with `git pull origin main`, then
>    `git merge --ff-only <feature-branch>` and `git push origin main`.
> 4. Do **not** use `git merge --no-ff` into `main` — merge diamonds fight
>    Lovable’s own `Changes` commits and break “Update to latest preview”.
> 5. Never force-push `main`.
> 6. Do not import `*.client.ts` / `*.client.tsx` from isomorphic components
>    (e.g. `PaymentModal`) — TanStack Start import-protection fails the
>    production/Lovable preview build. Put shared types in a normal module and
>    keep browser helpers in a non-`.client` file (or a true client-only island).
<!-- LOVABLE:END -->

- Present How it works in a shared widescreen aspect with contained native recordings and fixed desktop live stages scaled as a whole in inline and enlarged views; this prevents mobile reflow from cropping the demonstration.
- Run signup-country capture in the verified signup-complete gate before enabling onward navigation; all signup methods share this gate and regular sign-ins must not record a registration country.
- Resolve all Google entry points through a shared, verified OAuth-attempt classifier before navigating; only newly created accounts receive the signup gate, and success uses a document load so URL-based conversion tracking sees the canonical page.
- Both automatic and manual exits from signup success must await the same bounded Google tag loader; this keeps the demo button from bypassing the conversion-page wait without trapping visitors on tag failure.
- Use the shared demo viewer for inline and fullscreen How it works media with frame-rate-independent smoothing, cursor/pinch-anchored zoom and bounded panning of the whole stage; this magnifies the actual content while preserving desktop layout and avoiding anchor drift.
- Keep both full-course product galleries equally wide, contain original screenshots without cropping, and use the shared fullscreen viewer for image details; this preserves source content and consistent zoom behavior.
- Build course-gallery artwork from pixel-preserved browser captures with compact callouts placed in verified empty areas and short pointers to precisely measured controls; this preserves authentic interface text and prevents annotation overlaps. Store finished artwork as CDN asset pointers.
- Partner discounts (STUDYLINE / VSTUPUNI / STARTSTUDY / STUDYGUIDE / STUDYCAT): one code per account forever via `account_partner_bindings`, applicable to every paid course; authenticated lookup must reject a second partner code, and pending/paid partner payments plus selections seed that binding so parallel checkouts cannot switch codes.
- Persist submitted mock answers with a paper snapshot, serialize progress/submission writes, and use the server-admin-gated review for other users; this preserves custom papers and prevents late backups from reverting submissions.
- Admin reviews reload an attempt by both owner and attempt ID through requireAdmin and reuse student analytics; this preserves timing, flags and paper snapshots without reading another user's browser storage.
- Shared account/dashboard track switching must apply the stored choice before navigation and prefer it over enrollment defaults; identical URLs do not imply an unchanged track.
- Self-service enrollment writes are restricted to the demo SKU and demo tier by RLS; paid access helpers ignore free-tier paid SKUs to prevent forged entitlements.
- User CSV exports neutralize spreadsheet formula prefixes before CSV quoting to prevent exported profile text executing as formulas.
- Monobank notifications must pass raw-body signature verification before payment synchronization so only the provider can trigger privileged updates.
- Chat case context remains validated, structured user-role data, never system instructions, to preserve the tutor's trusted instruction boundary.
- Keep the WiSo catalog independent of question banks and load curated papers asynchronously for take, review, and admin statistics; missing catalog entries must not be used to reduce startup memory.
- Persist activity, presence, flashcard and theory updates in authenticated database tables, never filesystem mirrors; task attempts have one durable write shared with admin analytics to prevent Worker failures and duplicates.
- Keep economics chapter IDs in a lightweight catalog matching the lazy source banks; saved chapter/revision counters and resets must not depend on which bank has been opened.
