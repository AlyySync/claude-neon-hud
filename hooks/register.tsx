import { atom, read, update } from 'claude-code'
import type { Register } from 'claude-code'

import type { TurnStats } from '../types'

// Palette
const CYAN = '#00e5ff'
const MAGENTA = '#ff48c4'
const PURPLE = '#a764ff'
const GREEN = '#50fa7b'
const YELLOW = '#f1fa8c'
const RED = '#ff5555'
const DIM = '#445a86'
const DIM2 = '#2f3b5a'
const WHITE = '#ebebf5'

// Block ASCII CLAUDE — 6 rows x 50 cols
const LOGO: readonly string[] = [
  ' ██████╗██╗      █████╗ ██╗   ██╗██████╗ ███████╗',
  '██╔════╝██║     ██╔══██╗██║   ██║██╔══██╗██╔════╝',
  '██║     ██║     ███████║██║   ██║██║  ██║█████╗  ',
  '██║     ██║     ██╔══██║██║   ██║██║  ██║██╔══╝  ',
  '╚██████╗███████╗██║  ██║╚██████╔╝██████╔╝███████╗',
  ' ╚═════╝╚══════╝╚═╝  ╚═╝ ╚═════╝ ╚═════╝ ╚══════╝',
]

// Small CLAUDE — 3 rows x 18 cols, for narrow or short windows
const LOGO_SMALL: readonly string[] = [
  '╔═╗╦  ╔═╗╦ ╦╔╦╗╔═╗',
  '║  ║  ╠═╣║ ║ ║║║╣ ',
  '╚═╝╩═╝╩ ╩╚═╝═╩╝╚═╝',
]

const LOGO_TEXT: readonly string[] = ['CLAUDE']

type Layout = { logo: readonly string[]; isFramed: boolean; starRows: number }

// Largest first; the first that fits the window wins.
const LAYOUTS: readonly Omit<Layout, 'starRows'>[] = [
  { logo: LOGO, isFramed: true },
  { logo: LOGO_SMALL, isFramed: true },
  { logo: LOGO_SMALL, isFramed: false },
  { logo: LOGO_TEXT, isFramed: false },
]

// Pick a banner for `columns` x `rows`; null when not even one row is free.
const pickLayout = (columns: number, rows: number): Layout | null => {
  for (const { logo, isFramed } of LAYOUTS) {
    const edge = isFramed ? 2 : 0
    const spare = rows - logo.length - edge
    if ((logo[0]?.length ?? 0) + edge > columns || spare < 0) continue
    const starRows = isFramed ? Math.min(2, Math.floor(spare / 2)) : 0
    return { logo, isFramed, starRows }
  }
  return null
}

const PARTICLE_GLYPHS = ['★', '✦', '✧', '⋆', '✴', '✫', '·', '☆'] as const

const turn = atom({ plugin: 'neon-hud', key: 'turn' } as const, {
  seconds: 0,
  tools: 0,
  errors: 0,
  startedAt: null,
} as TurnStats)

const bandHidden = atom(
  { plugin: 'neon-hud', key: 'bandHidden' } as const,
  false,
)

const tick = atom({ plugin: 'neon-hud', key: 'tick' } as const, 0)

const fmtSec = (ms: number): string => {
  const s = Math.max(0, Math.round(ms / 1000))
  if (s < 60) return `${s}s`
  const m = Math.floor(s / 60)
  return `${m}m ${s % 60}s`
}

const pulseGlyph = (t: number): string => {
  const g = ['◢', '◣', '◤', '◥'] as const
  return g[t % g.length] ?? '◢'
}

// Simple deterministic pseudo-random from an integer seed (xorshift)
const hash = (n: number): number => {
  let x = (n * 2654435761) >>> 0
  x ^= x >>> 16
  x = Math.imul(x, 0x85ebca6b) >>> 0
  x ^= x >>> 13
  return (x * 2246822519) >>> 0
}

// Build one roaming particle row. Stars are spread EVENLY across the width,
// then each drifts horizontally at its own speed and direction.
const particleRow = (
  w: number,
  t: number,
  rowSeed: number,
  count: number,
): string => {
  const row = Array.from({ length: w }, () => ' ')
  for (let i = 0; i < count; i++) {
    const cell = w / count
    const jitter = (hash(rowSeed * 101 + i * 7) % Math.max(1, Math.floor(cell)))
    const base = Math.floor(i * cell + jitter)
    const speed = 1 + (hash(rowSeed + i * 13) % 3)
    const direction = (hash(rowSeed * 3 + i) & 1) === 0 ? 1 : -1
    const pos = (((base + direction * t * speed) % w) + w) % w
    const g =
      PARTICLE_GLYPHS[
        (i + rowSeed + Math.floor(t / 4)) % PARTICLE_GLYPHS.length
      ] ?? '·'
    if (pos < w && row[pos] === ' ') row[pos] = g
  }
  return row.join('')
}

export const register: Register = (on) => {
  on('session.start', async ($, e, next) => {
    await $.command.register({
      name: 'hud',
      description: 'Toggle the Neon HUD band',
    })
    // Drive the greeting animation.
    $.clock.every(400, async () => {
      await update($, tick, (t) => (t + 1) & 0x7fffffff)
    })
    return next(e)
  })

  on('command.run', { command: 'hud' }, async ($) => {
    const hidden = await read($, bandHidden)
    await update($, bandHidden, () => !hidden)
    return { text: hidden ? 'HUD band: visible.' : 'HUD band: hidden.' }
  })

  on('prompt.submit', async ($, e, next) => {
    const now = await $.clock.now()
    await update($, turn, () => ({
      seconds: 0,
      tools: 0,
      errors: 0,
      startedAt: now,
    }))
    return next(e)
  })

  on('tool.call', async ($, e, next) => {
    await update($, turn, (t) => ({ ...t, tools: t.tools + 1 }))
    const ran = await next(e)
    const isDenied = ran.deny !== undefined
    const isErrored = isDenied || ran.isError === true
    if (isErrored) {
      await update($, turn, (t) => ({ ...t, errors: t.errors + 1 }))
    }
    return ran
  })

  on('turn.complete', async ($, e, next) => {
    const t = await read($, turn)
    if (t.startedAt !== null) {
      const now = await $.clock.now()
      const seconds = Math.round((now - t.startedAt) / 1000)
      await update($, turn, (prev) => ({ ...prev, seconds, startedAt: null }))
    }
    return next(e)
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (await read($, bandHidden)) return next(e)
    if (e.props.hasSurvey) return next(e)

    const { Box, Text, Button } = $.ui.resolve(e)
    const t = await read($, turn)
    const now = await $.clock.now()
    const frame = await read($, tick)
    const bw = e.props.bodyColumns
    const isFresh =
      !e.props.isWorking &&
      t.tools === 0 &&
      t.startedAt === null &&
      t.seconds === 0

    // ─── ANIMATED GREETING ──────────────────────────────────────────────
    if (isFresh) {
      // One row is kept for the hint under the banner.
      const layout = pickLayout(bw, e.props.maxRows - 1)
      const logo = layout?.logo ?? []
      const isFramed = layout?.isFramed ?? false
      const starRows = layout?.starRows ?? 0
      const logoW = logo[0]?.length ?? 0
      const inner = Math.max(0, bw - (isFramed ? 2 : 0))
      const rule = '═'.repeat(inner)
      const padLeft = Math.max(0, Math.floor((inner - logoW) / 2))
      const padStr = ' '.repeat(padLeft)
      const rightPadLen = Math.max(0, inner - logoW - padLeft)
      // Density scales with width so wide terminals look lively.
      const density = Math.max(3, Math.min(16, Math.floor(inner / 12)))
      const starRowsTop = Array.from({ length: starRows }, (_, i) =>
        particleRow(inner, frame + i * 3, 100 + i, density),
      )
      const starRowsBot = Array.from({ length: starRows }, (_, i) =>
        particleRow(inner, frame + i * 5 + 11, 200 + i, density),
      )
      const side = isFramed ? <Text color={CYAN} bold>║</Text> : null

      return (
        <Box flexDirection="column">
          {/* Top edge */}
          {isFramed ? (
            <Box>
              <Text color={CYAN} bold>╔</Text>
              <Text color={CYAN}>{rule}</Text>
              <Text color={CYAN} bold>╗</Text>
            </Box>
          ) : null}

          {/* Starfield above */}
          {starRowsTop.map((row, i) => (
            <Box key={`st${i}`}>
              {side}
              <Text color={i % 2 === 0 ? CYAN : DIM}>{row}</Text>
              {side}
            </Box>
          ))}

          {/* Logo rows — all cyan */}
          {logo.map((line, i) => (
            <Box key={`l${i}`}>
              {side}
              <Text>{padStr}</Text>
              <Text color={CYAN} bold>{line}</Text>
              <Text>{' '.repeat(rightPadLen)}</Text>
              {side}
            </Box>
          ))}

          {/* Starfield below */}
          {starRowsBot.map((row, i) => (
            <Box key={`sb${i}`}>
              {side}
              <Text color={i % 2 === 0 ? DIM : CYAN}>{row}</Text>
              {side}
            </Box>
          ))}

          {/* Bottom edge */}
          {isFramed ? (
            <Box>
              <Text color={CYAN} bold>╚</Text>
              <Text color={CYAN}>{rule}</Text>
              <Text color={CYAN} bold>╝</Text>
            </Box>
          ) : null}

          {/* Prompt-hint row */}
          <Box>
            {bw >= 24 ? <Text color={CYAN} bold>❯ </Text> : null}
            {bw >= 60 ? (
              <Text color={CYAN} dimColor>type a directive — </Text>
            ) : null}
            {bw >= 24 ? <Text color={CYAN}>/help</Text> : null}
            {bw >= 40 ? <Text color={CYAN} dimColor> for commands</Text> : null}
            <Box flexGrow={1} />
            <Button
              key="hud-hide"
              label="— hide"
              hotkey="h"
              onPress={() => update($, bandHidden, () => true)}
            />
          </Box>
        </Box>
      )
    }

    // ─── COMPACT HUD once a turn has started ────────────────────────────
    const pulse = pulseGlyph(frame)
    const barWidth = 12
    const filled = e.props.isWorking ? (frame % barWidth) + 1 : 0
    const bar = Array.from({ length: barWidth }, (_, i) =>
      i < filled ? '█' : '░',
    ).join('')
    const elapsedMs =
      e.props.isWorking && t.startedAt !== null ? now - t.startedAt : 0

    return (
      <Box flexDirection="row" gap={1}>
        {bw >= 64 ? (
          <>
            <Text color={CYAN} bold>
              NEXUS
            </Text>
            <Text color={DIM}>∷</Text>
          </>
        ) : null}
        <Text color={e.props.isWorking ? GREEN : DIM}>
          {e.props.isWorking ? `⟨ ACTIVE ${pulse} ⟩` : '⟨ IDLE ◇ ⟩'}
        </Text>
        <Text color={DIM}>│</Text>
        <Text color={WHITE}>calls </Text>
        <Text color={CYAN} bold>
          {String(t.tools)}
        </Text>
        {t.errors > 0 ? (
          <>
            <Text color={DIM}>│</Text>
            <Text color={RED}>
              err <Text bold>{String(t.errors)}</Text>
            </Text>
          </>
        ) : null}
        <Text color={DIM}>│</Text>
        {e.props.isWorking ? (
          <Text color={YELLOW} tabular>
            ⧗ {fmtSec(elapsedMs)}
          </Text>
        ) : (
          <Text color={DIM} tabular>
            ⧗ last {fmtSec(t.seconds * 1000)}
          </Text>
        )}
        {e.props.isWorking && bw >= 88 ? (
          <Text color={CYAN}>
            <Text color={DIM}>⟦ </Text>
            {bar}
            <Text color={DIM}> ⟧</Text>
          </Text>
        ) : null}
        <Box flexGrow={1} />
        <Button
          key="hud-hide"
          label="— hide"
          hotkey="h"
          onPress={() => update($, bandHidden, () => true)}
        />
      </Box>
    )
  })
}
