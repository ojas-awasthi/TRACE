import assert from 'node:assert/strict'
import { test } from 'node:test'
import { crc32, deflateRawSync } from 'node:zlib'
import { limits, zipRead, zipWrite } from '../src/utils/zip.js'

const encoder = new TextEncoder()
const data = encoder.encode('Résumé — <test> & 🌲 '.repeat(5000))
const stored = zipWrite([{ name: 'a', bytes: 'abc' }])

// Independently assemble a single streaming ZIP record like a Word editor.
// Node's zlib supplies the raw DEFLATE data and reference checksum.
function compressedZip(raw, expected = raw.length, compressed = deflateRawSync(raw)) {
  const local = Buffer.alloc(30)
  const central = Buffer.alloc(46)
  const name = Buffer.from('word/document.xml')
  const descriptor = Buffer.alloc(16)
  const end = Buffer.alloc(22)
  local.writeUInt32LE(0x04034b50)
  local.writeUInt16LE(20, 4)
  local.writeUInt16LE(8, 6)
  local.writeUInt16LE(8, 8)
  local.writeUInt16LE(name.length, 26)
  descriptor.writeUInt32LE(0x08074b50)
  descriptor.writeUInt32LE(crc32(raw), 4)
  descriptor.writeUInt32LE(compressed.length, 8)
  descriptor.writeUInt32LE(expected, 12)
  central.writeUInt32LE(0x02014b50)
  central.writeUInt16LE(20, 4)
  central.writeUInt16LE(20, 6)
  central.writeUInt16LE(8, 8)
  central.writeUInt16LE(8, 10)
  descriptor.copy(central, 16, 4)
  central.writeUInt16LE(name.length, 28)
  end.writeUInt32LE(0x06054b50)
  end.writeUInt16LE(1, 8)
  end.writeUInt16LE(1, 10)
  end.writeUInt32LE(central.length + name.length, 12)
  end.writeUInt32LE(local.length + name.length + compressed.length + descriptor.length, 16)
  return Buffer.concat([local, name, compressed, descriptor, central, name, end])
}

test('stored ZIP: Unicode paths, folder records, empty files, non-zero offsets and reference CRC', async () => {
  const bytes = zipWrite([
    { name: 'folder/', bytes: '' },
    { name: 'folder/漢字.docx', bytes: data },
  ])
  const padded = Buffer.concat([Buffer.alloc(13), bytes, Buffer.alloc(1)])
  const files = await zipRead(padded.subarray(13, -1))
  assert.equal(files.get('folder/').length, 0)
  assert.deepEqual([...files.get('folder/漢字.docx')], [...data])
  assert.equal(new DataView(stored.buffer).getUint32(14, true), crc32(Buffer.from('abc')))
})

for (const mode of ['native', 'fallback']) {
  test(mode + ' inflater handles descriptors, malformed data and falsified expansion lengths', async t => {
    if (mode === 'fallback') {
      t.mock.method(globalThis, 'DecompressionStream', function unsupported() {
        throw new Error('deflate-raw unavailable')
      })
    }
    const output = await zipRead(compressedZip(data))
    assert.deepEqual(output.get('word/document.xml'), data)
    await assert.rejects(zipRead(compressedZip(data, 1)), /expansion/)
    await assert.rejects(zipRead(compressedZip(data, data.length + 1)), /size/)
    await assert.rejects(zipRead(compressedZip(data, data.length, deflateRawSync(data).subarray(0, -3))))
    await assert.rejects(zipRead(compressedZip(data, data.length, Buffer.from([255, 255, 255]))))
  })
}

test('rejects traversal, absolute names, drive paths, duplicate names and invalid UTF-8', async () => {
  for (const name of ['../bad', '/root', 'root//a', 'root/./a', 'root/../a', 'a\\b', 'C:/bad', '\x00']) {
    assert.throws(() => zipWrite([{ name, bytes: '' }]), /path/)
  }
  const makeFile = name => ({ name, bytes: 'x' })
  assert.throws(() => zipWrite([makeFile('a'), makeFile('a')]), /path/)
  const unsafe = zipWrite([makeFile('abc')])
  const directory = unsafe.length - 22 - 49
  unsafe.set(encoder.encode('../'), 30)
  unsafe.set(encoder.encode('../'), directory + 46)
  await assert.rejects(zipRead(unsafe), /path/)
  const duplicate = zipWrite([makeFile('A'), makeFile('B')])
  duplicate[32 + 30] = 65
  duplicate[64 + 47 + 46] = 65
  await assert.rejects(zipRead(duplicate), /duplicate/)
  const badEncoding = stored.slice()
  badEncoding[30] = 255
  await assert.rejects(zipRead(badEncoding))
})

test('truncation, encryption, method, name, descriptor, directory, flags and physical CRC are checked', async () => {
  const directory = stored.length - 22 - 47
  for (const pos of [0, 6, 8, 14, 18, 22, 26, 30, 31, directory, directory + 8,
    directory + 10, directory + 34, directory + 42, stored.length - 6, stored.length - 1]) {
    const bytes = stored.slice()
    bytes[pos] ^= 1
    await assert.rejects(zipRead(bytes), 'mutated byte ' + pos)
  }
  await assert.rejects(zipRead(stored.slice(0, -1)))
  const descriptor = compressedZip(data)
  descriptor[descriptor.length - 22 - 46 - 17 - 1] ^= 1
  await assert.rejects(zipRead(descriptor), /mismatch/)
})

test('even valid local records may not overlap another member', async () => {
  const outer = zipWrite([{ name: 'b', bytes: stored }])
  const start = 31 + stored.length
  const innerDirectory = stored.subarray(34, stored.length - 22)
  const nested = Buffer.concat([outer.subarray(0, -22), innerDirectory, outer.subarray(-22)])
  nested.writeUInt32LE(31, start + 47 + 42)
  nested.writeUInt16LE(2, nested.length - 14)
  nested.writeUInt16LE(2, nested.length - 12)
  nested.writeUInt32LE(94, nested.length - 10)
  await assert.rejects(zipRead(nested), /overlap/i)
})

test('caps apply before expansion, including a shared budget for decoded DOCX content', async () => {
  assert.equal(limits.zipBytes, 100 * 1024 ** 2)
  assert.equal(limits.docxBytes, 40 * 1024 ** 2)
  assert.equal(limits.decodedArchive, 100 * 1024 ** 2)
  assert.equal(limits.zipMembers, 4000)
  assert.equal(limits.categoryDocs, 300)
  assert.throws(() => zipWrite(Array(4001).fill({ name: 'a', bytes: '' })), /members/)
  assert.throws(() => zipWrite([{ name: 'a', bytes: 'abc' }], stored.length - 1), /limit/)
  await assert.rejects(zipRead(stored, stored.length - 1), /limit/)
  await assert.rejects(zipRead(compressedZip(data, limits.zipBytes + 1)), /limit/)
  const budget = { remaining: 5 }
  await zipRead(stored, limits.docxBytes, undefined, budget)
  assert.equal(budget.remaining, 2)
  await assert.rejects(zipRead(stored, limits.docxBytes, undefined, budget), /limit/)
})
