import { Inflate } from 'pako'

const MiB = 1024 * 1024
export const limits = Object.freeze({
  zipBytes: 100 * MiB,
  docxBytes: 40 * MiB,
  decodedArchive: 100 * MiB,
  zipMembers: 4000,
  categoryDocs: 300,
})

const encoder = new TextEncoder()
const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })
const crcTable = Uint32Array.from({ length: 256 }, (_, index) => {
  let value = index
  for (let bit = 0; bit < 8; bit++) {
    value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1
  }
  return value
})

function crc32(bytes) {
  let crc = 0xffffffff
  for (const byte of bytes) crc = crcTable[(crc ^ byte) & 255] ^ (crc >>> 8)
  return (crc ^ 0xffffffff) >>> 0
}

function checkPath(name, seen) {
  const parts = name.split('/')
  if (parts.at(-1) === '') parts.pop()
  if (!name || /[\\\x00-\x1f]/.test(name) || /^[A-Za-z]:/.test(name) ||
      parts.some(part => !part || part === '.' || part === '..') || seen.has(name)) {
    throw new Error('Unsafe or duplicate ZIP path.')
  }
  seen.add(name)
}

// V5 writes uncompressed ZIP32 files. Each member has a local record and a
// matching central record. Measure both before allocating the final buffer.
export function zipWrite(files, cap = limits.zipBytes) {
  if (files.length > limits.zipMembers) throw new Error('Too many ZIP members.')
  const seen = new Set()
  let length = 22
  const members = files.map(file => {
    checkPath(file.name, seen)
    const name = encoder.encode(file.name)
    const bytes = typeof file.bytes === 'string' ? encoder.encode(file.bytes) : file.bytes
    length += 76 + 2 * name.length + bytes.length
    if (name.length > 65535 || length > cap) throw new Error('Archive exceeds the size limit.')
    return { name, bytes, crc: crc32(bytes) }
  })

  const output = new Uint8Array(length)
  const view = new DataView(output.buffer)
  const put16 = (offset, value) => view.setUint16(offset, value, true)
  const put32 = (offset, value) => view.setUint32(offset, value, true)
  let offset = 0
  for (const member of members) {
    const { name, bytes, crc } = member
    member.offset = offset
    put32(offset, 0x04034b50)
    put16(offset + 4, 20)
    put16(offset + 6, 0x0800)
    put16(offset + 12, 33)
    put32(offset + 14, crc)
    put32(offset + 18, bytes.length)
    put32(offset + 22, bytes.length)
    put16(offset + 26, name.length)
    output.set(name, offset + 30)
    output.set(bytes, offset + 30 + name.length)
    offset += 30 + name.length + bytes.length
  }

  const start = offset
  for (const { name, bytes, crc, offset: local } of members) {
    put32(offset, 0x02014b50)
    put16(offset + 4, 20)
    put16(offset + 6, 20)
    put16(offset + 8, 0x0800)
    put16(offset + 14, 33)
    put32(offset + 16, crc)
    put32(offset + 20, bytes.length)
    put32(offset + 24, bytes.length)
    put16(offset + 28, name.length)
    put32(offset + 42, local)
    output.set(name, offset + 46)
    offset += 46 + name.length
  }
  put32(offset, 0x06054b50)
  put16(offset + 8, members.length)
  put16(offset + 10, members.length)
  put32(offset + 12, offset - start)
  put32(offset + 16, start)
  return output
}

export async function checkpoint(job, message, step, total) {
  if (!job) return
  job.signal.throwIfAborted()
  if (message) job.progress?.({ message, step, total })
  await new Promise(resolve => setTimeout(resolve, 0))
  job.signal.throwIfAborted()
}

async function inflateBounded(input, expected, job) {
  const output = new Uint8Array(expected)
  let written = 0
  function append(chunk) {
    job?.signal.throwIfAborted()
    if (written + chunk.length > expected) throw new Error('ZIP expansion exceeds declared size.')
    output.set(chunk, written)
    written += chunk.length
  }

  const stream = rawDecoder()
  if (stream) {
    const reader = new Blob([input]).stream().pipeThrough(stream).getReader()
    try {
      while (true) {
        const { value, done } = await reader.read()
        if (done) break
        append(value)
      }
    } catch (error) {
      await reader.cancel().catch(() => {})
      throw error
    } finally {
      reader.releaseLock()
    }
  } else {
    const inflater = new Inflate({ raw: true, chunkSize: 65536 })
    inflater.onData = append
    for (let pos = 0; pos < input.length; pos += 32768) {
      if (pos % 262144 === 0) await checkpoint(job)
      const end = Math.min(pos + 32768, input.length)
      if (inflater.ended || !inflater.push(input.subarray(pos, end), end === input.length)) {
        throw new Error('Invalid compressed ZIP member.')
      }
    }
    if (!inflater.ended || inflater.err) throw new Error('Incomplete compressed ZIP member.')
  }
  if (written !== expected) throw new Error('ZIP expansion size mismatch.')
  return output
}

function readDirectory(bytes, cap, budget) {
  if (bytes.length < 22 || bytes.length > cap) throw new Error('ZIP is invalid or exceeds its size limit.')
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const u16 = pos => view.getUint16(pos, true)
  const u32 = pos => view.getUint32(pos, true)
  let end = bytes.length - 22
  const lower = Math.max(0, end - 65535)
  while (end >= lower && (u32(end) !== 0x06054b50 || end + 22 + u16(end + 20) !== bytes.length)) {
    end--
  }
  if (end < lower) throw new Error('ZIP end record not found.')
  const count = u16(end + 10)
  const start = u32(end + 16)
  if (u16(end + 4) || u16(end + 6) || u16(end + 8) !== count ||
      start + u32(end + 12) !== end || count > limits.zipMembers) {
    throw new Error('Unsupported or damaged ZIP directory.')
  }

  const members = []
  const seen = new Set()
  let position = start
  let expanded = 0
  for (let i = 0; i < count; i++) {
    const p = position
    if (p + 46 > end || u32(p) !== 0x02014b50) throw new Error('Damaged ZIP directory.')
    const flags = u16(p + 8)
    const method = u16(p + 10)
    const crc = u32(p + 16)
    const compressed = u32(p + 20)
    const size = u32(p + 24)
    const nameLength = u16(p + 28)
    const local = u32(p + 42)
    position += 46 + nameLength + u16(p + 30) + u16(p + 32)
    if (position > end || (flags & ~0x080e) || u16(p + 34) || local + 30 > start ||
        u32(local) !== 0x04034b50 || ![0, 8].includes(method)) {
      throw new Error('Unsupported or damaged ZIP member.')
    }

    const rawName = bytes.subarray(p + 46, p + 46 + nameLength)
    const name = decoder.decode(rawName)
    checkPath(name, seen)
    const begin = local + 30 + u16(local + 26) + u16(local + 28)
    let limit = begin + compressed
    if (u16(local + 6) !== flags || u16(local + 8) !== method ||
        u16(local + 26) !== nameLength || limit > start ||
        !rawName.every((byte, index) => bytes[local + 30 + index] === byte)) {
      throw new Error('ZIP local header mismatch.')
    }

    // Streaming writers put sizes and CRC after the data instead of in the header.
    let values = local + 14
    if (flags & 8) {
      values = limit
      if (values + 4 <= start && u32(values) === 0x08074b50) values += 4
      limit = values + 12
    }
    if (limit > start || u32(values) !== crc || u32(values + 4) !== compressed ||
        u32(values + 8) !== size || (method === 0 && compressed !== size)) {
      throw new Error('ZIP size or checksum header mismatch.')
    }
    expanded += size
    if (expanded > cap || expanded > budget.remaining) throw new Error('Decoded archive exceeds the safety limit.')
    members.push({ name, local, limit, method, crc, size, input: bytes.subarray(begin, begin + compressed) })
  }
  if (position !== end) throw new Error('Invalid ZIP directory length.')
  const ranges = [...members].sort((a, b) => a.local - b.local)
  for (let i = 1; i < ranges.length; i++) {
    if (ranges[i].local < ranges[i - 1].limit) throw new Error('Overlapping ZIP members.')
  }
  budget.remaining -= expanded
  return members
}

export async function zipRead(bytes, cap = limits.zipBytes, job, budget = { remaining: cap }) {
  job?.signal.throwIfAborted()
  const members = readDirectory(bytes, cap, budget)
  const files = new Map()
  for (const member of members) {
    if (job && (files.size % 12 === 0 || member.size > 1048576)) await checkpoint(job)
    const { name, method, input, size, crc } = member
    const raw = method === 0 ? input : await inflateBounded(input, size, job)
    if (crc32(raw) !== crc) throw new Error('ZIP checksum mismatch.')
    files.set(name, raw)
  }
  return files
}

export function rawDecoder() {
  try {
    return new DecompressionStream('deflate-raw')
  } catch {
    // Some implementations support zlib streams but lack raw DEFLATE.
    return null
  }
}
