# TRACE V5 migration plan

Static audit of TRACE_V5.html. Line numbers refer to the original file. The following checklist describes V5 and serves as acceptance criteria for future React work. No baseline scripts were executed.

## Architecture

Lines 18–83 layer CSS variables, layout, forms, tables, cards, timeline, dialogs and later navigation/accessibility overrides. Earlier sidebar rules survive alongside the final horizontal layout. Preserve the winning rules. Lines 85–121 contain a skip link, main header with search/actions, view and utility strips, root categories and storage indicator, focusable content, native dialog, hidden file picker and live toast.

Lines 122–3457 bundle the offline pako 1.0.11 inflate fallback. The application script starts at 3458. One mutable journal plus view globals drive render and renderEntries. lookup builds revision-based ID, category, favorites, queue, branch count and search indexes. filtered caches sorted matches. String templates and delegated click/change handlers connect data attributes to actions. Form submit, input, cancel, close, keydown, file change, media changes, storage and beforeunload have separate listeners. Navigation changes in-memory scope and scroll position.

## Parity checklist and proposed owners

### App, Header and JournalNav (3503–3538, 3564–3576, 3682–3716)

- [ ] Overview, All entries, Favorites and Watch / read later (both unfinished statuses). Show counts, root icons/colors and branch totals, active ancestor, category jump, breadcrumb, child cards and direct vs entire branch. Reset search, filters, selection and page on navigation. Preserve mobile scroll behavior.
- [ ] Searchable command palette with keyword ranking, contextual category, export and selection commands, category paths, suggestions, arrow navigation, Enter and live announcements. Keyboard guide, N for new, / for search, Ctrl/Cmd+K for commands, F for focus mode, Escape for dialogs, focus mode or selection. Respect typing and transfer guards.
- [ ] Skip link, visible focus, current/pressed states, native labeled dialogs, focus return, draft discard prompts, unload protection, confirmations and timed notices. Preserve compact tables, wrapping navigation, mobile search, touch targets, reduced motion and breakpoints at 1150, 1000, 800, 700 and 360 px.

### CategoryManager and CategoryForm (3466–3484, 3507–3517, 3588–3589, 3708)

- [x] Seed 14 ordered roots from YouTube videos to Other. Add roots/children, edit name, icon, color and line-based field definitions. Check sibling uniqueness, prevent cycles, move whole branches and swap adjacent siblings. Show direct and subtree counts. Confirm cascading deletion with counts and retain at least one category.
- [x] Keep category-specific custom values through category switches and field changes. Preserve normal editor limits of 100 name characters and 40 field names of 80 characters, allowing existing longer data where V5 does.

### EntryForm, EntryResults and BatchForm (3544–3554, 3559–3563, 3581–3587, 3705–3711)

- [x] Log, edit via title or menu, toggle favorite, open validated HTTP(S) sources in isolated tabs and confirm deletion. Default to active category or first category, today and Consumed. Validate title, date, category, URL, XML text, duration, rating and status. Deduplicate newline tags, normally up to 50. Retain custom drafts and timestamps.
- [x] Table/list, cards with excerpts and date-grouped timeline, category/status pills, tags, time, stars, localized dates and numbers. Distinguish empty journal and no matches. Clamp pages, show ranges and previous/next controls, allow 25/50/100/200 per page.
- [x] Select individual entries or toggle a page, retain IDs across pages, clear selection, batch change status/category/favorite, append unique tags with preflight limits and confirm bulk delete.

### Filters and Overview (3538–3543, 3556–3558, 3568–3572, 3710–3714)

- [x] Case-insensitive all-term substring search across title, URL, creator, notes, takeaways, tags, category path, status and custom keys/values. Delay 60 ms above 1,000 entries, Enter flushes. Filter by status, exact clickable tag, minimum stars, last seven days, current month/year. Reset filters and page.
- [x] Newest, oldest, alphabetical, highest rated, longest and recently created sorts. Preserve timeline date precedence and creation tie breaks.
- [x] Use unfiltered scope for total logged, consumed including month count, consumed minutes, distinct tags, top six direct categories and seven local days of activity. Show filtered count separately.

### Preferences, Diagnostics and StorageAlert (3499–3502, 3526–3533, 3590, 3704, 3708, 3716)

- [x] Rename journal, system/light/dark including live system changes, accent preview/reset and contrast logic, compact/comfortable density. Confirm erasing entries while keeping categories and preferences.
- [ ] Show serialized size, render preparation time, entries/page, decompression and save status.
- [x] Persist view, sort and page size. Local save indicator, backup, retry, confirmed reload and overwrite, unload warning for unsaved changes and cross-tab protection.

### ArchiveDialog, ImportPreview and TransferProgress (3591–3680)

- [x] Local Blob downloads and file picker. Full nested ZIP includes empty categories, numbered paths and a labeled editable DOCX for each category's direct entries. Support branch ZIP and individual DOCX with ancestor metadata. Keep the TRACE archive marker and Hierarchy version at 1 even for V3 exports. Preserve Word tables, custom labels, preferences, order, scope, root, batch ID and count.
- [x] Read V1/V2 legacy folder hierarchy and V3 explicit ancestry. Skip temporary Word and macOS metadata files. Validate before preview, show counts and target, support progress, cancellation, error recovery and one transfer at a time.
- [x] Preview category mapping by stable ID then unique sibling name, custom field additions, reused IDs, ambiguous matches, direct replacement targets and outside collisions. Show legacy and merge-only restrictions.
- [x] Confirm merges and replacements, validate mapped categories, union fields, remap entries, preserve local preferences on merge and skip existing IDs. Branch and category-document ZIPs support merge only. Replace only matching direct DOCX entries and metadata while preserving children and checking outside collisions.
- [x] Preserve ZIP path, header, overlap, CRC and size checks, stored and raw DEFLATE reads, XML escaping, rejection of DTD/entities, table and hierarchy validation, duplicate checks and incomplete/mixed batch rejection. Limits are 100 MiB ZIP, 40 MiB DOCX, 100 MiB aggregate decoded documents, 4,000 ZIP members and 300 category documents.

## Data contract and state

- Keep version 3 with categories, entries and prefs. Read trace.internet.journal.v3 first, falling back to trace.internet.journal.v1 only when absent. Preserve original bytes and legacy key. Validate before any write. Compare against last read bytes and listen for storage events. Block unreadable or conflicting saves. On quota or permission failure keep session edits exportable.
- Categories store id, parentId (null for roots), name, icon, color and fields. Array order defines siblings. Preserve stable IDs, reject missing parents, cycles, duplicates and reserved view IDs.
- Entries store id, category, title, url, creator, date (YYYY-MM-DD), duration (0–100000 minutes), rating (integer 0–5), status (Consumed, In progress, Saved for later), tags, notes, takeaways, favorite, created, updated and custom text map. Preserve date-only values and null-prototype custom maps.
- Prefs store name, theme, accent, density, view, sort and pageSize. App owns the journal. Use a reducer for coordinated mutations when needed. Keep active view, descendant scope, search, filters, page, selected ID Set, focus mode and dialog state transient. Keep drafts and pending files local. Derive indexes, counts and visible results. Introduce context only if shared actions require repeated forwarding.

## Logic to extract

Keep normalize and its validators, buildHierarchy, subtreeIds, pathLabel, siblingSwap, periodBounds, matches, comparators, pagination, batchUpdate and command matching in plain JS. Pass data and dates explicitly. Reuse Map/Set indexes and iterative traversal. Isolate localStorage in a service. Extract zipWrite/zipRead, inflateBounded, makeDocx/parseDocx, archiveCategories, mergeWithMapping and replacedCategory from UI callbacks. Keep File, Blob, DOMParser and progress reporting at browser boundaries. Review fallback licensing and compatibility before bundling. Use JSX text and safeURL for imported content.

## Existing limitations and migration risks

- Static finding at 3518 and 3715: the keyboard guide omits Escape's selection action. With no dialog or focus mode, Escape clears selected IDs even before checking whether the user is typing. Record this interaction before deciding on a fix.
- At 3704 diagnostics can report stored ZIP only when the embedded inflater still supports compressed data. Native API presence also does not guarantee raw DEFLATE. Check both paths.
- Browser storage has no atomic compare-and-swap. Cooperating React tabs use Web Locks when available. Every path compares original strings just before writing and checks the result. Older V5 windows and browsers without locks still have a narrow race. Close other editors before working with valuable data.
- file URLs and localhost can have different storage. Use synthetic fixtures and verified backup transfers across origins. Merge skips duplicate entry IDs even when contents differ. Legacy archives lack batch completeness guarantees. A journal over 300 categories requires smaller exports. Verify long paths, empty branches, Unicode and edited Word tables.

## Sequence

1. **Complete** — source audit, Git, React shell, CSS and Vite checks.
2. **Complete** — extracted defaults, normalization and tree helpers. Verified synthetic V1/V3, malformed, duplicate, orphan and cyclic inputs. Compared root metadata and counting rules to V5 source. Checked read-only cards, breadcrumbs and scope changes in the browser. The sample uses a root grid with breadcrumb return. The persistent horizontal category strip belongs to the full journal layout.
3. **Complete** — implemented read-only entry details, scoped results, search, filters, six sorts, pagination and analytics. The top-level category strip now replaces the Phase 2 root grid

   Compared against V5 source at 3507–3510, 3538–3542, 3551–3563 and 3708–3714 using synthetic expectations. V5 scripts stayed inactive. Timeline sorts within dates before slicing pages. A date may span pages. Activity counts all statuses, while duration includes consumed entries only. The monthly consumed metric includes future dates in the same month. The month filter stops at today.

   Browser check with 27 entries: verify 26–27 on page two at size 25. In Articles, search for `beginner articles` and compare the single match with the five-item summary. Direct scope gives zero matches. Return to the branch, open the matching title, clear filters and compare oldest-first timeline dates. Automated cases in test/entries.test.js cover empty and large journals.
4. **Complete for preview** — full, branch and single-category exports, local validation, merge and replacement projections, cancellation and retries.

   Compared the V5 source's 31 field labels and five Word package paths to generated documents. The editable archive and hierarchy markers stay at 1. Synthetic round trips check every normalized category, preference and entry field, sibling order and direct entry order. V5 groups entries by category and writes parents first, so global array positions may change.

   Verified a downloaded 18-document, 27-entry ZIP across two isolated React origins. Also checked legacy flat and numbered folders, raw DEFLATE repacking, nested branches, individual Word documents, CRC failures and incomplete batches. The V5 comparison used static source and independent synthetic tables. Running the original application and saving a file in desktop Word remain outside these checks.

   A legacy table with absent duration or rating yields zero. This avoids V5's invalid numeric conversion for a missing row. Present invalid numeric data still fails journal validation. New ZIPs also check the declared order and batch consistency. Cancellation takes effect between work units. The synchronous browser XML parse must return before a pending cancel can finish.
5. **Complete** — implemented guarded origin-local persistence and confirmed imports. A clean origin starts with zero entries and 14 default roots. View, sort and page size save on deliberate changes. Data from the sample stays in test fixtures. Storage events, validation failures, consent checks and retries live in src/services/journalStorage.js.

   Compared against V5 source at 3461, 3501–3502, 3526–3529, 3672–3677 and 3716. Additional safeguards protect unsupported future versions, listen for legacy changes and clears, serialize cooperating tabs where supported, recheck the approved bytes before overwrite and verify saves. A confirmed import can stay unsaved in memory. Consent to import never authorizes a protected overwrite.

   Tests in test/storage.test.js and test/import.test.js cover denied reads, V1 fallback, invalid bytes, quota failure, changed copies, category mapping, conflicts, scoped replacement and field-by-field reloads. Two tabs on a disposable preview port verified cancelled full replacement, a confirmed synthetic merge, reload with 27 entries, a category replacement retaining two descendant entries, a branch limited to merge, a stale write blocked in memory, cancelled overwrite, confirmed reload and view persistence. The original V5 application stayed inactive.
6. **Complete** — added category and entry editors, cross-page selection, batch actions and preferences. Each operation passes through the existing guarded journal session.
   Static comparison used V5 lines 3581–3590 and 3705–3711. test/edits.test.js checks validation, custom values, sibling order, cycles, cascading deletion, atomic tag limits, contrast and storage conflicts. Each synthetic change in the sequence is saved, reopened and compared with a parsed full ZIP by category.
   In an isolated browser journal, verified entry creation and edits, favorite and batch changes, canceling erase, confirmed erase and a full ZIP restore followed by reload. Verified the journal name, dark and compact settings, custom field, tags and status. With 28 synthetic entries, selected 26 across two pages, canceled bulk deletion, applied a tag and found exactly 26 matches after reload. Moved a root and saved it as a renamed child while keeping its entry.
7. Finish commands, shortcuts, focus mode and diagnostics. Compare keyboard flow, mobile layout, dark mode, offline behavior and large-data performance. Resolve documented differences explicitly before declaring parity.
