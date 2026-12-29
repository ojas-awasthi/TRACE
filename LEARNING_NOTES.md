# Understanding TRACE

## Follow the first render

Open index.html and find the root element. Vite loads src/main.jsx, which imports the stylesheet and asks React DOM to render App inside that root. App.jsx describes the header and main content. Try changing the heading and watch Vite refresh it. CSS variables in src/styles/base.css give both sections the same paper and ink colors.

V5 builds strings, replaces sections with innerHTML and then tries to restore keyboard focus. A replacement can destroy the input you were typing in. React compares the new JSX with the last render and updates the necessary nodes. A stable entry ID as a list key lets React recognize an item even after sorting. An array position can point to a different item after sorting.

## Trace a Phase 6 edit

1. Open src/components/EntryForm.jsx. The draft belongs to the form. Each input reads its value from state and writes a new draft on change. Canceling drops that state. The custom field map keeps previous answers when the category changes.
2. Find saveEntry in src/utils/edits.js. It checks the draft, keeps the original ID and creation time on edit and updates the modification time. Try passing a fixed timestamp in a test. This makes an exact comparison possible.
3. Follow the candidate journal into App.jsx and the storage service. Validation happens before publication. A failed write can leave a valid session available for export. The saved indicator describes the result of the storage check.
4. Follow the selected IDs through EntryResults and BatchForm. A Set lets you revisit an entry after sorting without selecting it twice. Copy the Set before toggling a page so React sees a new reference.

Why check every selected entry first? Imagine two entries with 10 and 50 tags. Adding one new tag fits only the first. The batch helper checks each union before creating the new list. A failure leaves both entries untouched. Look for that case in test/edits.test.js.

A category move changes a parent ID. The hierarchy builder derives new paths and counts from that relationship. The entries still point to the same category ID. Compare this with deleting a branch, where you must remove every descendant and its entries together.

In Preferences.jsx the native color picker previews the accent while the user drags. The saved preference drives the CSS variables in App.jsx. The system theme listener is removed when the user chooses a fixed theme or the component unmounts. This cleanup keeps an old system listener from overriding a later choice.

## Follow a search in Phase 3

Open Articles and type `beginner articles`. App selects five entries in the branch. Its summary counts all five. EntryResults uses a lowercase search index to find each word anywhere in the same entry. One title qualifies because its custom field contains Beginner and its category path starts with Articles. Clicking a tag requires an exact match, so a search for part of a tag can produce more results than clicking it.

The result order follows scope → filters → sort → page. Sorting a copy keeps the journal's original order intact. Timeline puts the date first so two days cannot interleave. EntryViews groups only the rows on the current page. A single busy day can appear on two pages.

App keeps the display preferences across navigation. A new key remounts EntryResults when you navigate, clearing its local filters. Changing branch scope keeps the filters and resets the page. The input has separate draft and applied values for long journals. The effect cancels its timer when the draft changes. Enter applies the draft immediately. Memoizing the sorted array avoids sorting thousands of rows again for every page change.

## From flat rows to a tree

Try Articles in the Phase 2 sample. One entry belongs to Articles, three to the Web development branch and one to Design. The branch total is five. The two Accessibility entries already count toward Web development. Adding them again would give seven.

Follow this calculation in src/utils/categories.js. The stack visits parents before children. Walking that order backwards lets each child add its complete count to its parent once. App stores the active ID and scope and derives the path and children. CategoryNav receives the children and a navigation callback through props. Rendering one level at a time supports any depth without rendering every descendant at once.

In src/utils/journal.js, normalizeJournal returns the version 3 journal and a separate tree index. Only the journal belongs in future backups. The maps can be rebuilt from the category array. Run npm test to see examples of legacy defaults, invalid dates and cycles.

Imagine Books (ID b) and History (ID h, parentId b). Books has parentId null. Group categories by parentId in a Map. Start at null and visit each child in array order. A tree row can render the same component for its children until a category has none. V5 also uses an explicit stack, which handles deep trees without growing the call stack.

An entry in History stores h. Moving History changes one parent link. The entry still belongs to h, while its breadcrumb and branch totals change. Check for cycles first. Making Books a child of History would leave neither reachable from the root.

## Follow a ZIP through Phase 4

A DOCX is a ZIP containing XML. The journal ZIP wraps many such documents. In src/utils/zip.js, read the directory before decompressing data. Compare its sizes and names with the local headers, then verify the CRC of each decoded member. A checksum catches accidental damage. A person editing the file can recompute it, so TRACE still validates the contents.

Open src/utils/docx.js and compare entryTable with readEntry. Labeled rows are the data source. A heading is for readers and can be edited independently. Word can split a word into several formatted runs. Joining the text runs, then joining paragraphs with newlines, keeps an edited note readable. The parser reads XML as data and ignores instructions and external relationships.

In src/utils/archive.js the batch ID answers “did these documents come from one export?” The expected count catches a missing file. A folder path is only a fallback for older documents. Explicit IDs let two branches have a child with the same name.

In src/utils/importPreview.js a mapping links incoming category IDs to local ones. Try previewing the same ZIP twice. Duplicate IDs are skipped on merge, even after a title edit. A replacement has a different effect. A category replacement changes direct entries and leaves child categories alone. React displays these consequences without updating the journal.

ArchiveDialog stores the active AbortController in a ref because its identity must be available immediately to the next click. Progress goes in state because it changes the screen. Checkpoints yield to the browser and test the signal before continuing. The finally block releases the transfer even after an error.

## Why a preview and a save are separate in Phase 5

Imagine a category called Books has ID b here and ID books-2 in a backup. After matching their parent and name, the mapping says books-2 should become b. Every new entry referring to books-2 must now refer to b. A Set of existing entry IDs lets the merge skip duplicates. A category replacement must check that none of those IDs belongs to a different local category.

Follow prepareImport in src/utils/importPreview.js. It builds a separate candidate, checks the entire hierarchy and validates the entries. The dialog asks before applying a mode. A cancelled preview never reaches the persistence service.

## How storage recovery works

In src/services/journalStorage.js, follow two copies of the same journal. One is the editable object in this tab. The other is the exact saved string first read from localStorage. Even a whitespace change to that string may indicate another writer. The comparison happens immediately before a write because the browser might deliver its storage event after your click.

Open two tabs on the same synthetic origin. Change the display in tab A. Tab B keeps its original session and pauses saving. Now change the view in B. That change stays in B. Back it up before reloading the saved copy. Explicit overwrite has a separate confirmation tied to the protected string. If a third writer changes it, TRACE blocks the attempt again.

A quota error leaves the proposed journal in memory with dirty set to true. The app uses that same object for ZIP export. Only a verified write clears the dirty warning. Beforeunload is a last reminder. Closing a mobile browser can bypass it.

React reads the session through useSyncExternalStore. The subscribe callback tells React when the snapshot changes. Reading the snapshot has no write side effects. Effects attach the cross-tab and unload listeners and remove them during cleanup. Saving from a click keeps Strict Mode's extra setup and cleanup cycle harmless.

## Browser boundaries

Use useEffect for outside subscriptions such as storage events. Unsubscribe in cleanup so mounting twice in development does not register duplicate handlers. Use useRef for a dialog or the button that should regain focus. Changing a ref does not update the screen.

localStorage stores strings. Read the saved string, parse JSON and validate its shape before displaying records. A valid JSON string can still contain a missing parent. Keep the original string for conflict checks. Save only a deliberate validated change after checking that the stored copy still matches. A mount effect that writes defaults could destroy an unreadable journal.

Storage belongs to a browser profile and origin, including the port. A file opened directly may have separate storage from localhost. Use a verified ZIP to move between origins. A full JSON write is simple but synchronous and limited by quota. Consider IndexedDB only if measurements justify a data migration.

TRACE switches filters and collections on one screen. Local state handles that today. Add routing when an address needs to survive a reload or browser history needs to restore a view. For interview practice, explain which values must survive a reload and why a search result can be computed again.
