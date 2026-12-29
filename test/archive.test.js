import test from 'node:test'
import assert from 'node:assert/strict'
import { DOMParser } from '@xmldom/xmldom'
import { defaults, normalizeJournal } from '../src/utils/journal.js'
import { categoryCounts, pathLabel } from '../src/utils/categories.js'
import { limits, zipRead, zipWrite } from '../src/utils/zip.js'
import { exportArchive, parseArchive } from '../src/utils/archive.js'
import { previewImport } from '../src/utils/importPreview.js'
import sample from '../src/sampleJournal.js'

// Browsers provide the XML parser. Keep this adapter in the Node test process.
globalThis.DOMParser = class extends DOMParser {
  constructor() {
    super({ onError() { throw new Error('Invalid Word XML.') } })
  }
}
const wordNamespace = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'
const decoder = new TextDecoder()
const parseZip = bytes => parseArchive(bytes, 'zip', defaults().prefs)
const parseWord = bytes => parseArchive(bytes, 'docx', defaults().prefs)
const files = map => [...map].map(([name, bytes]) => ({ name, bytes }))

function synthetic() {
  const raw = structuredClone(sample)
  raw.categories.find(node => node.id === 'web').fields = ['Length', 'Level']
  raw.categories.push({ id: 'blank', parentId: 'web', name: 'Empty / 🌳 & <中文>' })
  const article = raw.entries.find(entry => entry.category === 'web')
  Object.assign(article, {
    title: 'Café & “trees” <one> 😀',
    url: 'https://example.org/?x=1&y=2',
    notes: '  before\n\nsecond\tline\n',
    tags: ['C++', 'A & B'],
    favorite: true,
    rating: 5,
    duration: 9.5,
    created: '2022-03-31T12:12:11.000Z',
    updated: '2024-03-01T14:00:00.000Z',
    takeaways: 'Use <main> & "labels"',
    custom: { Level: 'A\nB', ['__proto__']: 'text', Length: 'short' },
  })
  raw.prefs = {
    name: 'J & J', theme: 'dark', density: 'compact', pageSize: 100,
    view: 'timeline', sort: 'duration', accent: '#123abc',
  }
  return normalizeJournal(raw).journal
}

async function editWord(bytes, change) {
  const doc = await zipRead(bytes)
  const name = 'word/document.xml'
  const before = decoder.decode(doc.get(name))
  const after = change(before)
  assert.ok(after !== before, 'Fixture edit must change the Word XML')
  doc.set(name, after)
  return zipWrite(files(doc))
}

function fixtureDoc(metadata, entry) {
  // Independent editable tables, without using the React Word writer.
  const cell = text => '<w:tc><w:p><w:r><w:t>' + text + '</w:t></w:r></w:p></w:tc>'
  const table = fields => '<w:tbl>' + Object.entries(fields).map(([key, value]) =>
    '<w:tr>' + cell(key) + cell(value) + '</w:tr>'
  ).join('') + '</w:tbl>'
  const body = table({ 'TRACE archive': '1', ...metadata }) + (entry ? table(entry) : '')
  const xml = '<w:document xmlns:w="' + wordNamespace + '"><w:body>' + body + '</w:body></w:document>'
  return zipWrite([{ name: 'word/document.xml', bytes: xml }])
}

test('synthetic V5 full journal preserves every normalized field, empty nodes, order and preferences', async () => {
  const original = synthetic()
  const frozenCopy = JSON.stringify(original)
  const bytes = await exportArchive(original)
  const docs = await zipRead(bytes)
  assert.equal(docs.size, original.categories.length)
  assert.ok([...docs.keys()].some(name => name.startsWith('TRACE Archive/02 - Articles/01 - Web development/')))
  const restored = await parseZip(bytes)
  assert.equal(restored.scope, 'journal')
  assert.equal(restored.legacy, false)
  assert.equal(restored.hasPreferences, true)
  assert.deepEqual(restored.journal.prefs, original.prefs)
  const before = normalizeJournal(original).tree
  assert.deepEqual(restored.tree.ordered, before.ordered)
  assert.deepEqual(restored.tree.siblingRank, before.siblingRank)
  // Like V5, entries are stored per category, preserving order within each group.
  for (const { id } of original.categories) {
    const direct = entry => entry.category === id
    assert.deepEqual(restored.journal.entries.filter(direct), original.entries.filter(direct))
  }
  const report = previewImport(original, restored)
  assert.equal(report.merge.skipped, original.entries.length)
  assert.equal(report.merge.added, 0)
  assert.equal(report.replace.removed, original.entries.length)
  assert.equal(report.categories.find(row => row.id === 'blank').direct, 0)
  assert.equal(JSON.stringify(original), frozenCopy)
})

test('branch restores the parent path, nested entries and empty children with merge-only scope', async () => {
  const source = synthetic()
  const archive = await exportArchive(source, 'branch', 'web')
  const result = await parseZip(archive)
  assert.equal(result.scope, 'branch')
  assert.equal(result.root, 'web')
  assert.equal(result.documents, 3)
  assert.deepEqual(result.tree.ordered.map(node => node.id), ['category-2', 'web', 'accessibility', 'blank'])
  assert.deepEqual(result.journal.entries, source.entries.filter(entry =>
    entry.category === 'web' || entry.category === 'accessibility'
  ))
  const report = previewImport(normalizeJournal(defaults()).journal, result)
  assert.equal(report.replace, null)
  assert.equal(report.merge.newEntries, 3)
  assert.equal(report.merge.added, 3)
  assert.equal(report.merge.mappings.get('category-2'), 'category-2')
})

test('single DOCX preserves ancestors and direct entries, detects outside ID collisions', async () => {
  const source = synthetic()
  const bytes = await exportArchive(source, 'category', 'web')
  const result = await parseWord(bytes)
  assert.equal(result.root, 'web')
  assert.deepEqual(result.journal.categories, source.categories.filter(c => ['category-2', 'web'].includes(c.id)))
  assert.deepEqual(result.journal.entries, source.entries.filter(e => e.category === 'web'))
  assert.deepEqual(result.journal.prefs, defaults().prefs)
  const report = previewImport(source, result)
  assert.equal(report.replace.removed, 1)
  assert.equal(report.replace.target, pathLabel(result.tree, 'web'))
  assert.equal(report.merge.skipped, 1)
  const base = synthetic()
  base.entries.find(e => e.category === 'web').category = 'design'
  assert.match(previewImport(base, result).replace.error, /another/)
  assert.ok(previewImport(defaults(), result).replace.error)
  const combined = await parseZip(zipWrite([{ name: 'subset.docx', bytes }]))
  assert.equal(combined.scope, 'merge-only')
  assert.equal(previewImport(source, combined).replace, null)
})

test('editable Word runs, multiline paragraphs, tabs, breaks and deleted text', async () => {
  const bytes = await exportArchive(synthetic(), 'category', 'web')
  const edited = await editWord(bytes, xml => xml.replace(
    'Use &lt;main&gt;', 'Edited</w:t><w:tab/><w:t>text</w:t><w:br/><w:del><w:t>old</w:t></w:del><w:t>new'
  ))
  const { journal } = await parseWord(edited)
  assert.ok(journal.entries[0].takeaways.startsWith('Edited\ttext\nnew'))
})

test('independent V5 table fixture uses labeled fields and explicit ancestry', async () => {
  const parent = defaults().categories[0]
  const doc = fixtureDoc({
    'Category ID': 'child', 'Category name': 'Lectures', 'Hierarchy version': '1',
    'Parent category ID': parent.id, 'Ancestor categories': JSON.stringify([parent]),
    'Archive scope': 'category', 'Custom fields': 'Course',
  }, {
    'Entry ID': 'external', Title: 'Web &amp; text', Date: '2024-02-29',
    'Source / creator': 'Robin', 'Time spent (minutes)': '22', 'Favorite': 'Yes',
    'Custom: Course': 'History', 'Key takeaways': 'Remember this', Rating: '4',
  })
  const result = await parseWord(doc)
  const [entry] = result.journal.entries
  assert.equal(entry.title, 'Web & text')
  assert.equal(entry.creator, 'Robin')
  assert.equal(entry.duration, 22)
  assert.equal(entry.favorite, true)
  assert.equal(entry.custom.Course, 'History')
  assert.equal(entry.takeaways, 'Remember this')
  assert.equal(result.tree.byId.get('child').parentId, parent.id)
})

test('V1 flat documents, V2 numbered folders, missing parents and temporary files', async () => {
  const legacy = fixtureDoc({ 'Category ID': 'leaf', 'Category name': 'Leaf' }, {
    'Entry ID': 'legacy', Title: 'One', Date: '2024-02-29',
  })
  const flat = await parseZip(zipWrite([{ name: 'Leaf.docx', bytes: legacy }]))
  assert.equal(flat.legacy, true)
  assert.equal(flat.journal.categories[0].parentId, null)
  assert.equal(flat.journal.entries[0].status, 'Consumed')
  const nested = await parseZip(zipWrite([
    { name: 'TRACE Archive/01 - Root/03 - Middle/02 - Leaf/Leaf.DOCX', bytes: legacy },
    { name: 'TRACE Archive/01 - Root/Root.docx', bytes: fixtureDoc({
      'Category ID': 'existing', 'Category name': 'Root',
    }) },
    { name: '__MACOSX/foo.docx', bytes: 'ignored' },
    { name: '~$Leaf.docx', bytes: 'ignored' },
  ]))
  assert.equal(nested.documents, 2)
  assert.equal(pathLabel(nested.tree, 'leaf'), 'Root / Middle / Leaf')
  assert.equal(nested.tree.ordered[0].id, 'existing')
  assert.equal(nested.tree.ordered[1].parentId, 'existing')
  assert.equal(categoryCounts(nested.tree, nested.journal.entries).branch.get('existing'), 1)
})

test('preview maps sibling names through changed IDs, unions fields and blocks ambiguity', async () => {
  const incoming = await parseWord(await exportArchive(synthetic(), 'category', 'web'))
  const base = defaults()
  base.categories.push({ ...incoming.tree.byId.get('web'), id: 'local', name: ' Web development ', fields: ['Level'] })
  const report = previewImport(base, incoming)
  assert.equal(report.merge.mappings.get('web'), 'local')
  assert.equal(report.merge.fields, 1)
  assert.equal(report.merge.newEntries, 1)
  base.categories.push({ ...base.categories.at(-1), id: 'duplicate' })
  assert.match(previewImport(base, incoming).merge.error, /multiple/i)
})

test('missing and mixed batches, missing branch roots and duplicate documents are blocked', async () => {
  const source = synthetic()
  const first = files(await zipRead(await exportArchive(source, 'branch', 'web')))
  const second = files(await zipRead(await exportArchive(source, 'branch', 'web')))
  await assert.rejects(parseZip(zipWrite(first.slice(1))), /batch/)
  await assert.rejects(parseZip(zipWrite([first[0], ...second.slice(1)])), /batch/)
  await assert.rejects(parseZip(zipWrite([...first, { ...first[0], name: 'copy.docx' }])), /batch/)
  const single = await exportArchive(source, 'category', 'web')
  await assert.rejects(parseZip(zipWrite([
    { name: 'a.docx', bytes: single }, { name: 'b.docx', bytes: single },
  ])), /Duplicate category/)
  const orphan = await editWord(first[0].bytes, xml => xml.replace('>web</w:t>', '>missing</w:t>'))
  await assert.rejects(parseZip(zipWrite([{ ...first[0], bytes: orphan }, ...first.slice(1)])))
})

test('missing IDs, duplicate entries, invalid tables, dates, metadata and forbidden XML fail before preview', async () => {
  const doc = await exportArchive(synthetic(), 'category', 'accessibility')
  for (const change of [
    xml => xml.replace('>Title</w:t>', '>Entry ID</w:t>'),
    xml => xml.replace('>d</w:t>', '>c</w:t>'),
    xml => xml.replace('>c</w:t>', '></w:t>'),
    xml => xml.replace('2024-03-03', '2024-02-31'),
    xml => xml.replace('>Yes</w:t>', '>maybe</w:t>'),
    xml => xml.replace('>TRACE archive</w:t>', '>Other archive</w:t>'),
    xml => xml.replace('>web</w:t>', '>orphan</w:t>'),
    xml => xml.replace('>[{', '>broken[{'),
    xml => xml.replace('<w:tr>', '<w:tr><w:tc/>'),
    xml => xml.replace('<w:document ', '<!DOCTYPE w:document><w:document '),
    xml => xml.replace('<w:document ', '<!ENTITY test "bad"><w:document '),
    xml => xml.replace('</w:body>', ''),
  ]) {
    await assert.rejects(parseWord(await editWord(doc, change)))
  }
  await assert.rejects(parseWord(zipWrite([{ name: 'other', bytes: '' }])), /missing/)
})

test('oversized category sets and branches outside the journal fail early', async () => {
  const source = defaults()
  source.categories = Array.from({ length: limits.categoryDocs + 1 }, (_, index) => ({
    ...source.categories[0], id: String(index),
  }))
  await assert.rejects(exportArchive(source), /300/)
  await assert.rejects(exportArchive(source, 'branch', 'gone'), /branch/)
  const files = source.categories.map(node => ({ name: node.id + '.docx', bytes: '' }))
  await assert.rejects(parseZip(zipWrite(files)), /300/)
  await assert.rejects(parseZip(zipWrite([{ name: 'notes.txt', bytes: 'empty' }])), /No category/)
})

test('cancellation interrupts export and import between members and permits a fresh retry', async () => {
  const source = synthetic()
  function cancelAfterFirst() {
    const controller = new AbortController()
    return {
      signal: controller.signal,
      progress({ step }) { if (step === 1) controller.abort() },
    }
  }
  await assert.rejects(exportArchive(source, 'journal', null, cancelAfterFirst()), { name: 'AbortError' })
  const bytes = await exportArchive(source, 'branch', 'web')
  await assert.rejects(parseArchive(bytes, 'zip', source.prefs, cancelAfterFirst()), { name: 'AbortError' })
  assert.equal((await parseZip(bytes)).journal.entries.length, 3)
})

test('repacked documents use embedded order and IDs even if folders and directory order change', async () => {
  const original = synthetic()
  const docs = files(await zipRead(await exportArchive(original)))
  const moved = docs.reverse().map(({ bytes }, i) => ({ bytes, name: 'repacked/' + i + '.docx' }))
  const incoming = await parseZip(zipWrite(moved))
  assert.deepEqual(incoming.tree.ordered, normalizeJournal(original).tree.ordered)
  assert.deepEqual(incoming.journal.prefs, original.prefs)
  const bad = await editWord(moved[0].bytes, xml =>
    xml.replace(/>Order<\/w:t>.*?<w:t xml:space="preserve">\d+<\/w:t>/, part =>
      part.replace(/>\d+<\/w:t>$/, '>0</w:t>')
    )
  )
  await assert.rejects(parseZip(zipWrite([{ ...moved[0], bytes: bad }, ...moved.slice(1)])), /order/i)
})

test('duplicate entry IDs across two otherwise valid category documents fail validation', async () => {
  const raw = defaults()
  const records = raw.categories.slice(0, 2).map(node => ({
    name: node.id + '.docx',
    bytes: fixtureDoc({ 'Category ID': node.id, 'Category name': node.name }, {
      'Entry ID': 'repeated', Title: 'Two copies', Date: '2024-08-11',
    }),
  }))
  await assert.rejects(parseZip(zipWrite(records)), /Duplicate entry ID/)
})

test('long Unicode filenames and special characters preserve the original category label', async () => {
  const raw = defaults()
  raw.categories = [raw.categories[0]]
  raw.categories[0].name = '漢字'.repeat(45) + ' / < & 😀 : \\ ? * '
  const original = normalizeJournal(raw).journal
  const output = await exportArchive(original)
  assert.deepEqual((await parseZip(output)).journal, original)
  const [filename] = (await zipRead(output)).keys()
  assert.doesNotMatch(filename, /�|[\\<>:?"*]/)
})

test('invalid XML text and ambiguous multiline tags cannot create an unreadable export', async () => {
  const raw = synthetic()
  raw.entries[0].notes = 'bad\u0000marker'
  await assert.rejects(exportArchive(raw), /XML/)
  raw.entries[0].notes = ''
  raw.entries[0].tags = ['one\ntwo']
  await assert.rejects(exportArchive(raw), /line/)
})

test('previewing changed content with an existing ID leaves both journals and duplicate entry content intact', async () => {
  const source = synthetic()
  const doc = await exportArchive(source, 'category', 'web')
  const edited = await editWord(doc, xml => xml.replace('>5</w:t>', '>4</w:t>'))
  const incoming = await parseWord(edited)
  const before = JSON.stringify(incoming.journal)
  const preview = previewImport(source, incoming)
  assert.equal(preview.merge.skipped, 1)
  assert.equal(preview.merge.newEntries, 0)
  assert.equal(JSON.stringify(incoming.journal), before)
  assert.equal(incoming.journal.entries[0].rating, 4)
  assert.equal(source.entries.find(entry => entry.category === 'web').rating, 5)
})
