import { expect, test } from 'claude-code/testing'

const band = (bodyColumns: number, maxRows: number, isWorking = false) =>
  ({
    plugin: 'neon-hud',
    component: 'AbovePrompt',
    requestId: 'neon-hud',
    surface: 'terminal',
    props: {
      hasSurvey: false,
      isCollapsed: false,
      isWorking,
      maxRows,
      bodyColumns,
      scroll: { offset: 0, bodyRows: maxRows },
      view: {},
    },
  }) as const

const SIZES = [
  { cols: 195, rows: 24, art: /██████╗██╗/, framed: true },
  { cols: 75, rows: 13, art: /██████╗██╗/, framed: true },
  { cols: 51, rows: 9, art: /██████╗██╗/, framed: true },
  { cols: 50, rows: 20, art: /╔═╗╦ {2}╔═╗/, framed: true },
  { cols: 75, rows: 7, art: /╔═╗╦ {2}╔═╗/, framed: true },
  { cols: 19, rows: 12, art: /╔═╗╦ {2}╔═╗/, framed: false },
  { cols: 75, rows: 4, art: /╔═╗╦ {2}╔═╗/, framed: false },
  { cols: 15, rows: 2, art: /CLAUDE/, framed: false },
]

for (const { cols, rows, art, framed } of SIZES) {
  test(`the banner fits ${cols}x${rows}`, async ($, on) => {
    on('clock.now', () => ({ value: 0 }))
    const ui = await $.ui.mount(band(cols, rows))
    expect((await ui.find({ type: 'Text', text: art })) !== undefined).toBe(true)
    const rule = await ui.find({ type: 'Text', text: /^═+$/ })
    expect(rule?.text.length).toBe(framed ? cols - 2 : undefined)
    await ui.unmount()
  })
}
