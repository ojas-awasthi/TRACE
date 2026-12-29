# TRACE - Internet journal

[Open TRACE on GitHub Pages](https://ojas-awasthi.github.io/TRACE/)

TRACE is a personal journal for tracking online material, organizing it into nested categories and revisiting what you learned.

**Phase 6** supports entry editing, category management, multi-page selection, batch changes and journal preferences. A fresh origin starts with 14 categories and zero entries. The sample journal is a test fixture.

Open a category and choose **+ Log entry**. Select an entry title to edit it, use the star to toggle its favorite flag or choose **Details** to read it. **Manage categories** shows direct and branch counts. Editing a parent moves its descendants with it.

Select entries on one or more pages, then choose **Batch edit**. Check the count before applying changes. Navigation, searching and filtering clear the selection. Batch tags are added to existing tags. An overflow on any selected item blocks the whole update.

**Preferences** controls the journal name, theme, accent and density. Erasing entries requires confirmation and retains your categories and preferences. A full ZIP preserves all three parts of the journal. Export one before deleting data.

## Protect your journal

Back up your journal in V5 before transferring it. A browser profile and origin (protocol, host and port) determine which saved copy is visible. A file opened directly and a React page served by Vite can have different journals. If TRACE opens empty, check your original profile and address before importing.

TRACE reads the current V5 key first. It checks the legacy key only when the current key is absent. Opening the app and previewing files leave saved bytes alone. Edits, preference changes and confirmed imports use the same validated save path. Legacy data stays under its original key. Search, filters, current category, selection and page remain transient.

If you see **Unsaved changes**, keep that tab open and use **Back up this session**. Export a full ZIP or smaller branches. Retry after fixing storage permissions or quota. If another tab changed the saved copy, back up the open session before choosing **Reload saved copy**. **Download protected copy** saves the stored text separately for recovery. That text can contain private information. **Save this session instead** requires a separate confirmation and rechecks the protected bytes before writing.

## Try a synthetic import

Use a fresh browser profile on a disposable local port. From this directory, run the following after npm ci to generate a sample ZIP. The exclusive creation flag prevents overwriting an existing file.

```sh
node --input-type=module -e "import sample from './src/sampleJournal.js'; import { normalizeJournal } from './src/utils/journal.js'; import { exportArchive } from './src/utils/archive.js'; import { writeFileSync } from 'node:fs'; writeFileSync('TRACE_demo.zip', await exportArchive(normalizeJournal(sample).journal), { flag: 'wx' })"
npm run dev -- --host 127.0.0.1 --port 53286 --strictPort
```

1. Select **Import / export** and choose TRACE_demo.zip. Check 18 categories, 27 entries and the proposed destinations. Discard the preview or cancel the confirmation to leave the journal unchanged.
2. Confirm **Merge into journal**. Refresh after the saved indicator appears. Preview the ZIP again and expect 27 skipped IDs. A merge keeps existing entries even when a duplicate has different contents.
3. Export a branch ZIP or category DOCX. A branch or collection of individual documents supports merging only. A matching DOCX can replace category metadata and direct entries while preserving children. A full ZIP can replace the entire journal and restore its preferences. Review the target and counts before confirming.
4. Open a second tab before changing the view in the first. The second tab should pause saving. Cancel an overwrite and reload the saved copy to see the new view.
5. On a disposable copy, create a subcategory with a custom field. Log an entry, switch categories while editing, and check the value after saving. Return to Overview, set the page size to 25, then select 25 entries on page one and one on page two. Add a unique tag in **Batch edit**, refresh and filter by that tag. Expect 26 matches. Export the full journal, restore it in another empty test origin and compare the hierarchy, custom values and preferences.

A full ZIP contains one editable Word file per category, including empty ones. Limits are 100 MiB per ZIP, 40 MiB per DOCX, 100 MiB combined decoded Word content, 4,000 members per ZIP and 300 documents per archive. Older ZIPs without batch metadata cannot prove completeness. Keep a separate copy of the original archive.

## GitHub Pages

Each push to `main` runs the tests and builds the app with `/TRACE/` as its base path. GitHub Actions publishes the contents of `dist/` after those checks pass. Follow deployments in [Actions](https://github.com/ojas-awasthi/TRACE/actions/workflows/pages.yml).

The Pages address has separate browser storage from localhost. To transfer a journal, export a full ZIP from the original app, open the live link in your preferred browser and use **Import / export** to preview it. Check the entry and category counts before confirming. Keep the ZIP private. Each device has its own journal.

## Run locally

Use Node.js 22.12+ on the 22 line or Node 24 LTS with npm. From this directory run:

```sh
npm ci
npm test
npm run dev
```

Open the local URL printed by Vite. Stop with Ctrl+C.

The editor tests exercise validation, branch moves, atomic batch updates, preference contrast and conflict protection. They reopen a synthetic storage session and parse a full ZIP after each edit.

The tests use Node's built-in runner. They cover synthetic V1/V3 journals, category trees, search and filters, sort order, pagination, local dates, empty results, analytics and a 5,001-entry journal. Archive tests compare normalized fields, hierarchy, preferences, three export scopes, compressed and legacy fixtures, cancellation and rejection of damaged files.

```sh
npm run build
npm run preview
```

The build produces static files in `dist/`. Preview serves that build locally. Use `npm ls --depth=0` to inspect direct dependencies and `npm audit` to check known advisories.

## Architecture

HTML5, plain CSS, JavaScript modules and React JSX run in the browser. React DOM mounts the UI. Vite and its React plugin provide local development and bundling. The application has no API, database server, analytics or remote assets.

The ZIP reader uses native raw DEFLATE when available and a locally bundled pako fallback (MIT and zlib). Browsers parse Word XML with DOMParser. The Node tests use @xmldom/xmldom (MIT) for the same interface. Vite emits dependency notices in dist/.vite/license.md.

Browser storage is local and subject to quota, clearing and privacy settings. All archive processing stays on the device. Keep the original HTML and private backups outside Git.
