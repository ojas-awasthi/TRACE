export function accentColors(accent, mode) {
  const [red, green, blue] = [1, 3, 5].map(start => {
    const channel = parseInt(accent.slice(start, start + 2), 16) / 255
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
  })
  const luminance = 0.2126 * red + 0.7152 * green + 0.0722 * blue
  const surface = mode === 'dark' ? 0.017 : 0.95
  const contrast = (Math.max(luminance, surface) + 0.05) / (Math.min(luminance, surface) + 0.05)
  return {
    '--accent': accent,
    '--on-accent': luminance > 0.179 ? '#101510' : '#ffffff',
    '--accent-ink': contrast >= 5 ? 'var(--accent)' : 'var(--text)',
    '--focus-ink': contrast >= 3 ? 'var(--accent)' : 'var(--text)',
    '--accent-soft': 'color-mix(in srgb, ' + accent + ' 17%, var(--surface))',
  }
}

export function applyAccent(root, accent) {
  if (accent) {
    for (const [key, value] of Object.entries(accentColors(accent, root.dataset.theme))) {
      root.style.setProperty(key, value)
    }
  } else {
    for (const key of ['--accent', '--on-accent', '--accent-ink', '--focus-ink', '--accent-soft']) {
      root.style.removeProperty(key)
    }
  }
}
