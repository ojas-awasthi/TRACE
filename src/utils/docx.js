import { assertXmlText } from './journal.js'
import { checkpoint, limits, zipRead, zipWrite } from './zip.js'

const word = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'
const decoder = new TextDecoder('utf-8', { fatal: true })

function escapeXML(text) {
  assertXmlText(text)
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;').replaceAll("'", '&apos;').replaceAll('\r', '&#13;')
}

function paragraphs(value, style) {
  const properties = style ? '<w:pPr><w:pStyle w:val="' + style + '"/></w:pPr>' : ''
  return String(value ?? '').split('\n').map(line =>
    '<w:p>' + properties + '<w:r><w:t xml:space="preserve">' + escapeXML(line) +
    '</w:t></w:r></w:p>'
  ).join('')
}

function cell(value, label) {
  const width = label ? 2300 : 6600
  const shade = label ? '<w:shd w:fill="E8EEE6"/>' : ''
  return '<w:tc><w:tcPr><w:tcW w:w="' + width + '" w:type="dxa"/>' + shade +
    '</w:tcPr>' + paragraphs(value) + '</w:tc>'
}

function table(rows) {
  const borders = ['top', 'left', 'bottom', 'right', 'insideH', 'insideV']
    .map(side => '<w:' + side + ' w:val="single" w:sz="4" w:color="D4DCD3"/>').join('')
  const body = rows.map(([key, value]) => (
    '<w:tr>' + cell(key, true) + cell(value, false) + '</w:tr>'
  )).join('')
  return '<w:tbl><w:tblPr><w:tblW w:w="8900" w:type="dxa"/><w:tblBorders>' +
    borders + '</w:tblBorders></w:tblPr><w:tblGrid><w:gridCol w:w="2300"/>' +
    '<w:gridCol w:w="6600"/></w:tblGrid>' + body + '</w:tbl>'
}

function lines(values) {
  if (values.some(value => value.includes('\n'))) {
    throw new Error('TRACE uses one tag or custom field name per line.')
  }
  return values.join('\n')
}

function entryTable(entry) {
  return table([
    ['Entry ID', entry.id],
    ['Title', entry.title],
    ['Source / creator', entry.creator],
    ['Source URL', entry.url],
    ['Date', entry.date],
    ['Time spent (minutes)', entry.duration],
    ['Status', entry.status],
    ['Rating', entry.rating],
    ['Tags', lines(entry.tags)],
    ['Favorite', entry.favorite ? 'Yes' : 'No'],
    ['Notes', entry.notes],
    ['Key takeaways', entry.takeaways],
    ['Created', entry.created],
    ['Updated', entry.updated],
    ...Object.entries(entry.custom).map(([key, value]) => ['Custom: ' + key, value]),
  ])
}

export async function makeDocx(path, entries, { order = -1, scope = 'category', root, batch, prefs, job } = {}) {
  const category = path.at(-1)
  const label = path.map(node => node.name).join(' / ')
  // V5's editable Word format has its own version numbers, independent of journal v3.
  const metadata = [
    ['TRACE archive', '1'],
    ['Category ID', category.id],
    ['Category name', category.name],
    ['Symbol', category.icon],
    ['Color', category.color],
    ['Order', order],
    ['Custom fields', lines(category.fields)],
    ['Hierarchy version', '1'],
    ['Parent category ID', category.parentId],
    ['Category path', label],
    ['Ancestor categories', JSON.stringify(path.slice(0, -1))],
    ['Archive scope', scope],
    ['Archive root category ID', root],
  ]
  if (batch) metadata.push(['Archive batch ID', batch.id], ['Archive document count', batch.count])
  if (scope === 'journal' && order === 0) metadata.push(['Journal preferences', JSON.stringify(prefs)])

  const content = [
    paragraphs(category.name, 'Title'),
    paragraphs('TRACE Internet Journal · ' + entries.length + ' direct entries'),
    paragraphs(label),
    table(metadata),
  ]
  if (!entries.length) content.push(paragraphs('No entries in this category.'))
  let length = content.join('').length
  for (const [index, entry] of entries.entries()) {
    if (job && index % 100 === 0) await checkpoint(job)
    const section = paragraphs(entry.title, 'Heading1') + entryTable(entry)
    length += section.length
    if (length > limits.docxBytes) throw new Error('Category document exceeds 40 MiB.')
    content.push(section)
  }

  const document = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<w:document xmlns:w="' + word + '"><w:body>' + content.join('') +
    '<w:sectPr><w:pgSz w:w="12240" w:h="15840"/>' +
    '<w:pgMar w:top="1080" w:right="1080" w:bottom="1080" w:left="1080"/>' +
    '</w:sectPr></w:body></w:document>'
  return zipWrite([
    { name: '[Content_Types].xml', bytes: contentTypes },
    { name: '_rels/.rels', bytes: relationships },
    { name: 'word/document.xml', bytes: document },
    { name: 'word/styles.xml', bytes: styles },
    { name: 'word/_rels/document.xml.rels', bytes: styleRelationships },
  ], limits.docxBytes)
}

function children(element, name) {
  return Array.from(element.childNodes).filter(node =>
    node.namespaceURI === word && node.localName === name
  )
}

function paragraphText(paragraph) {
  const stack = [paragraph]
  const parts = []
  while (stack.length) {
    const node = stack.pop()
    if (node.namespaceURI === word) {
      switch (node.localName) {
        case 'del':
        case 'instrText': continue
        case 't': parts.push(node.textContent); continue
        case 'tab': parts.push('\t'); continue
        case 'br':
        case 'cr': parts.push('\n'); continue
      }
    }
    for (let child = node.lastChild; child; child = child.previousSibling) {
      if (child.nodeType === 1) stack.push(child)
    }
  }
  return parts.join('')
}

function readTable(tableElement) {
  const fields = new Map()
  for (const row of children(tableElement, 'tr')) {
    const cells = children(row, 'tc')
    if (cells.length !== 2) throw new Error('Each Word row needs exactly two cells.')
    const [key, value] = cells.map(cell => children(cell, 'p').map(paragraphText).join('\n'))
    if (!key || fields.has(key)) throw new Error('Missing or duplicate Word field.')
    fields.set(key, value)
  }
  return fields
}

function readEntry(row, category) {
  if (!row.get('Entry ID') || !row.get('Title')?.trim()) throw new Error('Invalid entry table.')
  if (row.has('Favorite') && !/^(yes|no)$/i.test(row.get('Favorite'))) {
    throw new Error('Invalid favorite value.')
  }
  const custom = Object.create(null)
  for (const [name, value] of row) {
    if (name.startsWith('Custom: ')) custom[name.slice(8)] = value
  }
  return {
    id: row.get('Entry ID'),
    category,
    title: row.get('Title'),
    creator: row.get('Source / creator'),
    url: row.get('Source URL'),
    date: row.get('Date'),
    duration: Number(row.get('Time spent (minutes)') ?? 0),
    status: row.get('Status'),
    rating: Number(row.get('Rating') ?? 0),
    tags: (row.get('Tags') || '').split('\n').filter(Boolean),
    favorite: row.get('Favorite')?.toLowerCase() === 'yes',
    notes: row.get('Notes'),
    takeaways: row.get('Key takeaways'),
    created: row.get('Created'),
    updated: row.get('Updated'),
    custom,
  }
}

function readJSON(value, label) {
  try {
    return JSON.parse(value)
  } catch {
    throw new Error('Invalid ' + label + ' metadata.')
  }
}

function readMetadata(meta) {
  if (meta.get('TRACE archive') !== '1' || !meta.get('Category ID') || !meta.get('Category name')) {
    throw new Error('Expected a TRACE category document.')
  }
  const hierarchy = meta.has('Hierarchy version')
  if (hierarchy && meta.get('Hierarchy version') !== '1') {
    throw new Error('Unsupported category hierarchy version.')
  }
  const category = {
    id: meta.get('Category ID'),
    name: meta.get('Category name'),
    parentId: hierarchy ? meta.get('Parent category ID') || null : null,
    icon: meta.get('Symbol'),
    color: meta.get('Color'),
    fields: (meta.get('Custom fields') || '').split('\n').filter(Boolean),
  }
  const ancestors = hierarchy ? readJSON(meta.get('Ancestor categories') || '[]', 'ancestor') : []
  if (!Array.isArray(ancestors) || ancestors.some(node =>
    !node?.id || !node.name || !Array.isArray(node.fields)
  )) throw new Error('Invalid ancestor metadata.')

  // Validate the chain in linear space before building the combined category index.
  const parents = new Map(ancestors.map(node => [node.id, node.parentId ?? null]))
  const visited = new Set([category.id])
  let parent = category.parentId
  while (parent !== null) {
    if (!parents.has(parent) || visited.has(parent)) throw new Error('Invalid ancestor path.')
    visited.add(parent)
    parent = parents.get(parent)
  }
  if (visited.size !== ancestors.length + 1) {
    throw new Error('Ancestors must form one path.')
  }
  const scope = meta.get('Archive scope') || 'journal'
  if (!['journal', 'category', 'branch'].includes(scope)) throw new Error('Unknown archive scope.')
  if (meta.has('Archive batch ID') !== meta.has('Archive document count')) {
    throw new Error('Missing archive batch metadata.')
  }
  const batchId = meta.get('Archive batch ID') || null
  const count = meta.get('Archive document count') || null
  if ((meta.has('Archive batch ID') && !batchId?.trim()) || Boolean(batchId) !== Boolean(count) ||
      (count && (!/^\d+$/.test(count) || Number(count) < 1 || Number(count) > limits.categoryDocs))) {
    throw new Error('Invalid archive batch metadata.')
  }
  const order = Number(meta.get('Order') ?? 0)
  if (!Number.isSafeInteger(order)) throw new Error('Invalid document order.')
  const prefs = readJSON(meta.get('Journal preferences') || 'null', 'journal preferences')
  if (prefs !== null && (typeof prefs !== 'object' || Array.isArray(prefs))) {
    throw new Error('Invalid journal preferences.')
  }
  return {
    category, ancestors, hierarchy, scope, batchId, batchCount: count ? Number(count) : null,
    order,
    root: meta.get('Archive root category ID') || null,
    prefs,
  }
}

export async function parseDocx(bytes, job, budget) {
  const files = await zipRead(bytes, limits.docxBytes, job, budget)
  const source = files.get('word/document.xml')
  if (!source) throw new Error('Word document is missing document.xml.')
  const xml = decoder.decode(source)
  if (/<!DOCTYPE|<!ENTITY/i.test(xml)) throw new Error('DTD and entity declarations are unsupported.')
  const doc = new DOMParser().parseFromString(xml, 'application/xml')
  if (doc.getElementsByTagName('parsererror').length) throw new Error('Invalid Word XML.')
  const bodies = children(doc.documentElement, 'body')
  if (doc.documentElement.namespaceURI !== word || doc.documentElement.localName !== 'document' ||
      bodies.length !== 1) throw new Error('Invalid Word document.')

  const tables = []
  for (const element of children(bodies[0], 'tbl')) {
    if (job && tables.length % 100 === 0) await checkpoint(job)
    tables.push(readTable(element))
  }
  const metadata = tables.filter(row => row.has('TRACE archive'))
  if (metadata.length !== 1) throw new Error('Expected exactly one TRACE metadata table.')
  const fields = readMetadata(metadata[0])
  const entries = tables.filter(row => row !== metadata[0]).map(row => readEntry(row, fields.category.id))
  return { ...fields, entries }
}

// Static Open XML package parts from TRACE V5.
const styles = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
<w:docDefaults>
<w:rPrDefault>
<w:rPr>
<w:rFonts w:ascii="Calibri" w:hAnsi="Calibri"/>
<w:sz w:val="22"/>
<w:color w:val="24332A"/>
</w:rPr>
</w:rPrDefault>
<w:pPrDefault>
<w:pPr>
<w:spacing w:after="90" w:line="276" w:lineRule="auto"/>
</w:pPr>
</w:pPrDefault>
</w:docDefaults>
<w:style w:type="paragraph" w:default="1" w:styleId="Normal">
<w:name w:val="Normal"/>
</w:style>
<w:style w:type="paragraph" w:styleId="Title">
<w:name w:val="Title"/>
<w:basedOn w:val="Normal"/>
<w:pPr>
<w:spacing w:after="240"/>
</w:pPr>
<w:rPr>
<w:sz w:val="52"/>
<w:color w:val="43634D"/>
</w:rPr>
</w:style>
<w:style w:type="paragraph" w:styleId="Heading1">
<w:name w:val="heading 1"/>
<w:basedOn w:val="Normal"/>
<w:pPr>
<w:keepNext/>
<w:spacing w:before="260" w:after="100"/>
</w:pPr>
<w:rPr>
<w:b/>
<w:sz w:val="28"/>
<w:color w:val="43634D"/>
</w:rPr>
</w:style>
</w:styles>`

const contentTypes = `<?xml version="1.0" encoding="UTF-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
</Types>`

const relationships = `<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`

const styleRelationships = `<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`
