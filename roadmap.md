# Roadmap
- [ ] Add and verify regional analytics/advertising consent, gate all Google signup measurement, and update privacy information.
- [x] Restore daily signup reports: Lovable Cloud resumed and healthy on January 1, 2027; the live route accepted a test send to info@bbe-school.com (0 signups), confirmed by an email sent event. The active schedule remains 07:00 UTC daily (08:00 Vienna in winter, 09:00 in summer); four report tests pass.
- [ ] Fix progress persistence/server errors first: replace filesystem-dependent tracking with durable database writes, preserve existing task records without duplicate mirroring, and verify authenticated write/read flows. Awaiting approval of the broader persistence change.
- [ ] Fix economics saved chapter progress and global revision count without eagerly loading all question banks; verify reload and revision navigation after approval.
- [ ] Then fix the theory-demo loading hook crash and verify delayed chapter loading.
- [ ] Then verify visitor-to-admin support delivery and replies; the old missing-table finding is stale (the live messages table contains persisted rows).
- [x] Verify immediate signup-success tag loading, duplicate-load prevention, failure timeout, and manual continuation: 11 related tests pass, signed-in test account reaches the demo after a blocked-tag timeout, preview build OK. Real email/Google signup and Google receipt remain unverified; production left unpublished.
- [x] Give admins reliable full student analysis for saved mock and Mock Builder attempts, with exam-type filters; real submitted papers, timing, scores, answers and explanations browser-verified; 11 regression tests pass. Historical score-only answers cannot be recovered.
- [x] Fix unlock-code redemption and BBE/WiSo switching on shared account pages; promo submission regressions pass and signed-in dashboard/account switching is browser-verified. No live one-time code was consumed.
- [x] Finish admin mock statistics, preserve submitted answer snapshots, and verify real saved mock and Mock Builder results through admin review.
- [x] Persist STUDYLINE's selected course per account, show its reduced price, allow switching before payment with a visible note, and verify persistence and limits.

- [ ] Route all verified new email and Google signups through the success page, exclude returning Google users, and verify redirect regressions; leave production unpublished.

- [x] Align user CSV country column and run country capture after verified signup; regression tests pass, preview builds and authenticated admin list opens. A fresh signup with real country persistence has not been exercised end-to-end.

- [x] Inspect all 28 BBE / WiSo gallery annotations; replace the covered BBE answer sheet with a complete clean browser capture, move its centered caption into the empty gutter, and correct the WiSo pointer to the highlighted answer cell. Both replacement assets load in the live preview without runtime errors.

- [x] Produce and visually verify two authentic high-resolution website examples with centered local callouts and short arrows, without changing the galleries.
- [x] Apply the approved authentic-capture style to all 28 gallery images with centered local callouts, short measured arrows and orange BBE / blue WiSo outlines; browser-verified all 28 images at 3200×1800 and both enlarged viewers without runtime errors.

- [x] Rebuild both full-course galleries with 14 feature screenshots each, aligned uncropped frames, safe caption margins and orange BBE / blue WiSo caption outlines; all 28 images load at 3200×1800, both enlarged viewers open, and browser checks report no errors.

- [x] Place consistent gallery captions in empty interface areas and connect them to relevant controls with short arrows; all 20 images load at 3200×1800 in both galleries without browser errors.

- [x] Replace old annotations with clean captures, subtle local highlights and one consistent caption style; verify both galleries in the browser.

- [x] Replace generic product-image callouts with meaningful exam-preparation features in both course galleries; preserve original 3200×1800 screenshots and verify all slides in the browser.

- [x] Improve BBE and WiSo product-gallery clarity with uncropped, equally sized images and full-screen detail viewing.

- [x] Enable magnification of the actual inline demonstration content at the selected point.

- [x] Add fullscreen, rotation, pinch zoom and panning to enlarged How it works demonstrations.

- [x] Fit the complete desktop How it works stage inside every inline and enlarged view, including phones.

- [x] Make all How it works videos 16:9 with uncropped content and enlarged playback for readability.

- [x] Hybrid BBE + WiSo Course live (hub `/hybrid`, sales `/products/hybrid-course`, €559)
  - Tools: Twin Readiness, Shared-First Planner, Shared Math library (EN/DE), Bridge case library
  - Plan: `docs/hybrid-bbe-wiso-course-plan.md`
  - Next: scale econ concept tagging, deeper mock scoring parity
- [ ] Propose advanced design directions for BBE School (photos only, no code changes yet)
  - Feedback: first prototype batch (static HTML directions) too simple — user wants design complexity, polish, layered detail, animations/transitions
  - Next: produce rich visual concept examples (images) showing advanced structure, depth and motion; await user's pick before implementing
- [ ] Показать сложные анимированные концепты главной страницы (не шаблонные): живые анимации, ощущение переходов между страницами, уникальный дизайн; после выбора — реализовать
  - Новое требование: строить демо с нуля (не поверх текущего), очень техничное по анимациям, wow-эффект

- [x] Booking calendar: load times immediately (eager), lower fixed call button below the header, remove call block under the BBE demo section
