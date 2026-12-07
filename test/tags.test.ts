import assert from 'node:assert/strict'
import { test } from 'node:test'
import { applyMoves, extractTags, parseTag } from '../src/tags.ts'

const lim = { maxSpm: 80, minDepth: 20, maxDepth: 90 }
const base = { spm: 40, depth: 50, pos: 50, shape: 'sine' as const }

test('parseTag: canonical forms', () => {
  assert.deepEqual(parseTag('speed 60'), [{ kind: 'speed', value: 60 }])
  assert.deepEqual(parseTag('depth 70'), [{ kind: 'depth', value: 70 }])
  assert.deepEqual(parseTag('pos high'), [{ kind: 'pos', value: 75 }])
  assert.deepEqual(parseTag('shape pulse'), [{ kind: 'shape', value: 'pulse' }])
  assert.deepEqual(parseTag('move 60 70'), [{ kind: 'speed', value: 60 }, { kind: 'depth', value: 70 }])
  assert.deepEqual(parseTag('stop'), [{ kind: 'stop' }])
  assert.deepEqual(parseTag('edge'), [{ kind: 'edge' }])
  assert.deepEqual(parseTag('end'), [{ kind: 'end' }])
})

test('parseTag: tolerant of case, spaces, :, =, %, commas, glued numbers', () => {
  for (const t of ['Speed: 60', ' SPEED=60 ', 'speed60', 'spm 60', 'speed: 60 '])
    assert.deepEqual(parseTag(t), [{ kind: 'speed', value: 60 }], t)
  for (const t of ['depth 70%', 'Depth: 70 %', 'depth=70%', 'DEPTH 0.7'])
    assert.deepEqual(parseTag(t), [{ kind: 'depth', value: 70 }], t)
  assert.deepEqual(parseTag('move 60, 70%'), [{ kind: 'speed', value: 60 }, { kind: 'depth', value: 70 }])
  assert.deepEqual(parseTag('move speed 60 depth 70'), [{ kind: 'speed', value: 60 }, { kind: 'depth', value: 70 }])
  assert.deepEqual(parseTag('speed 60 depth 70'), [{ kind: 'speed', value: 60 }, { kind: 'depth', value: 70 }])
  assert.deepEqual(parseTag('position: 30'), [{ kind: 'pos', value: 30 }])
  assert.deepEqual(parseTag('speed +10'), [{ kind: 'speed', value: 10, rel: true }])
  assert.deepEqual(parseTag('speed fast'), [{ kind: 'speed', value: 0.8, frac: true }])
  assert.deepEqual(parseTag('Stop'), [{ kind: 'stop' }])
})

test('parseTag: not a movement tag', () => {
  for (const t of ['laughing', 'рычит', 'excited', 'speed', 'speed banana', 'move', 'stop right now please', ''])
    assert.equal(parseTag(t), null, t)
})

test('extractTags: strips movement and emotion tags, keeps sound tags for the voice only', () => {
  const ex = extractTags('[speed 60] Come here [laughing], now. [excited]')
  assert.deepEqual(ex.moves, [{ kind: 'speed', value: 60 }])
  assert.match(ex.speech, /\[laughing\]/)
  assert.doesNotMatch(ex.speech, /speed|excited/)
  assert.doesNotMatch(ex.text, /\[/)
  assert.deepEqual(ex.chips.map(c => c.kind), ['move', 'sound', 'emotion'])
})

test('extractTags: Russian sound tags pass through, movement tags apply, botched moves are dropped', () => {
  const ex = extractTags('[рычит] Иди сюда [speed 80] [speed fast-ish] [шепчет] быстрее [pos 1o]')
  assert.deepEqual(ex.moves, [{ kind: 'speed', value: 80 }])
  assert.match(ex.speech, /\[рычит\].*\[шепчет\]/)
  assert.doesNotMatch(ex.speech, /speed|pos/)
  assert.doesNotMatch(ex.text, /рычит|шепчет|\[/)
  assert.deepEqual(ex.chips.map(c => `${c.kind}:${c.label}`), ['sound:рычит', 'move:speed 80', 'unknown:speed fast-ish', 'sound:шепчет', 'unknown:pos 1o'])
})

test('extractTags: a dangling tag at the end is dropped', () => {
  assert.equal(extractTags('Faster [spe').speech.trim(), 'Faster')
})

test('applyMoves: clamps to the limits', () => {
  let r = applyMoves(base, [{ kind: 'speed', value: 200 }, { kind: 'depth', value: 5 }], lim)
  assert.equal(r.state.spm, 80)
  assert.equal(r.state.depth, 20)
  r = applyMoves(base, [{ kind: 'depth', value: 100 }, { kind: 'pos', value: 140 }], lim)
  assert.equal(r.state.depth, 90)
  assert.equal(r.state.pos, 100)
  r = applyMoves(base, [{ kind: 'speed', value: -100, rel: true }], lim)
  assert.equal(r.state.spm, 0)
  r = applyMoves(base, [{ kind: 'speed', value: 1, frac: true }], lim)
  assert.equal(r.state.spm, 80)
})

test('applyMoves: stop, edge, end flags', () => {
  let r = applyMoves(base, [{ kind: 'stop' }], lim)
  assert.equal(r.state.spm, 0)
  r = applyMoves(base, [{ kind: 'edge' }], lim)
  assert.ok(r.edge)
  assert.equal(r.state.spm, 40, 'edge keeps the speed to come back to')
  r = applyMoves(base, [{ kind: 'edge' }, { kind: 'speed', value: 50 }], lim)
  assert.ok(!r.edge, 'a later speed cancels the edge')
  r = applyMoves(base, [{ kind: 'stop' }, { kind: 'end' }], lim)
  assert.ok(r.end)
})

test('[more N] asks for a longer session, whatever the spelling', () => {
  assert.deepEqual(parseTag('more 10'), [{ kind: 'more', minutes: 10 }])
  assert.deepEqual(parseTag('extend: 15 min'), [{ kind: 'more', minutes: 15 }])
  assert.deepEqual(parseTag('more'), [{ kind: 'more', minutes: 10 }])
  assert.deepEqual(parseTag('more 500'), [{ kind: 'more', minutes: 60 }])
  const r = applyMoves({ spm: 60, depth: 60, pos: 50, shape: 'sine' }, [{ kind: 'more', minutes: 10 }, { kind: 'end' }], { maxSpm: 150, minDepth: 20, maxDepth: 100 })
  assert.equal(r.moreMin, 10)
})

test('parseTag: extra axes, tolerant like the stroke tags', () => {
  assert.deepEqual(parseTag('twist 20'), [{ kind: 'axis', axis: 'twist', spm: 20 }])
  assert.deepEqual(parseTag('Twist: 20'), [{ kind: 'axis', axis: 'twist', spm: 20 }])
  assert.deepEqual(parseTag('twist20'), [{ kind: 'axis', axis: 'twist', spm: 20 }])
  assert.deepEqual(parseTag('roll speed 12'), [{ kind: 'axis', axis: 'roll', spm: 12 }])
  assert.deepEqual(parseTag('roll speed=x0.5'), [{ kind: 'axis', axis: 'roll', ratio: 0.5 }])
  assert.deepEqual(parseTag('roll speed x2'), [{ kind: 'axis', axis: 'roll', ratio: 2 }])
  assert.deepEqual(parseTag('roll speed 0.5x'), [{ kind: 'axis', axis: 'roll', ratio: 0.5 }])
  assert.deepEqual(parseTag('pitch x0.5'), [{ kind: 'axis', axis: 'pitch', ratio: 0.5 }])
  assert.deepEqual(parseTag('surge depth 40%'), [{ kind: 'axis', axis: 'surge', depth: 40 }])
  assert.deepEqual(parseTag('sway pos high'), [{ kind: 'axis', axis: 'sway', pos: 75 }])
  assert.deepEqual(parseTag('sway pos: 30'), [{ kind: 'axis', axis: 'sway', pos: 30 }])
  assert.deepEqual(parseTag('twist shape ease'), [{ kind: 'axis', axis: 'twist', shape: 'ease' }])
  assert.deepEqual(parseTag('twist phase 25%'), [{ kind: 'axis', axis: 'twist', phase: 25 }])
  assert.deepEqual(
    parseTag('TWIST speed 20, depth 30%, pos mid shape sharp phase=50'),
    [{ kind: 'axis', axis: 'twist', spm: 20, depth: 30, pos: 50, shape: 'sharp', phase: 50 }],
  )
  assert.deepEqual(parseTag('twist 20 depth 30'), [{ kind: 'axis', axis: 'twist', spm: 20, depth: 30 }])
})

test('parseTag: an extra axis held still, and botched axis tags', () => {
  for (const w of ['still', 'stop', 'off', 'Still'])
    assert.deepEqual(parseTag(`roll ${w}`), [{ kind: 'axis', axis: 'roll', still: true }], w)
  for (const t of ['twist', 'twist banana', 'twist speed', 'twist 20 30', 'twist depth +10'])
    assert.equal(parseTag(t), null, t)
})

test('parseTag: a stop word anywhere in an axis tag means still', () => {
  for (const t of ['twist 20 stop', 'twist speed 20 still', 'twist stop 20', 'roll speed 20 depth 30 off', 'twist stop now'])
    assert.deepEqual(parseTag(t), [{ kind: 'axis', axis: t.split(' ')[0], still: true }], t)
})

test('parseTag: an axis key left without a value is botched', () => {
  for (const t of ['twist speed', 'twist 20 depth', 'roll speed 20 shape', 'sway pos 30 phase'])
    assert.equal(parseTag(t), null, t)
})

test('parseTag: patterns and [axes off]', () => {
  assert.deepEqual(parseTag('pattern circle'), [{ kind: 'pattern', name: 'circle' }])
  assert.deepEqual(parseTag('Pattern: Rock'), [{ kind: 'pattern', name: 'rock' }])
  assert.deepEqual(parseTag('pattern swirl'), [{ kind: 'pattern', name: 'swirl' }])
  assert.deepEqual(parseTag('pattern off'), [{ kind: 'pattern', name: 'off' }])
  for (const t of ['pattern figure8', 'pattern figure 8', 'pattern figure-8', 'pattern=figure_8'])
    assert.deepEqual(parseTag(t), [{ kind: 'pattern', name: 'figure8' }], t)
  assert.deepEqual(parseTag('axes off'), [{ kind: 'pattern', name: 'off' }])
  assert.deepEqual(parseTag('axes still'), [{ kind: 'pattern', name: 'off' }])
  assert.equal(parseTag('pattern zigzag'), null)
  assert.equal(parseTag('axes'), null)
  assert.equal(parseTag('axes on'), null)
})

test('parseTag: [pattern pulse] is still a stroke shape', () => {
  assert.deepEqual(parseTag('pattern pulse'), [{ kind: 'shape', value: 'pulse' }])
})

test('extractTags: an axis tag and a stroke tag in one reply keep both', () => {
  const ex = extractTags('[speed 40] Nice and slow [twist 20 depth 30] for you [pattern circle] now.')
  assert.deepEqual(ex.moves, [
    { kind: 'speed', value: 40 },
    { kind: 'axis', axis: 'twist', spm: 20, depth: 30 },
    { kind: 'pattern', name: 'circle' },
  ])
  assert.deepEqual(ex.chips.map(c => c.kind), ['move', 'move', 'move'])
})

test('extractTags: axis, pattern and axes tags never reach the voice or the log', () => {
  const ex = extractTags('Hold on [roll still] and [axes off] then [twist x0.5] [pattern rock] [surge 3 depth 20] ok [sigh]')
  assert.equal(ex.moves.length, 5)
  assert.doesNotMatch(ex.speech, /roll|axes|twist|pattern|surge/)
  assert.match(ex.speech, /\[sigh\]/)
  assert.doesNotMatch(ex.text, /\[/)
  assert.deepEqual(ex.chips.map(c => c.kind), ['move', 'move', 'move', 'move', 'move', 'sound'])
})

test('extractTags: an unknown pattern and botched axis tags are dropped, the text stays clean', () => {
  const ex = extractTags('Closer [pattern zigzag] now [twist banana] [axes maybe] [sway] please.')
  assert.deepEqual(ex.moves, [])
  assert.doesNotMatch(ex.speech, /pattern|twist|axes|sway|\[/)
  assert.deepEqual(ex.chips.map(c => c.kind), ['unknown', 'unknown', 'unknown', 'unknown'])
})

test('extractTags: control words with trailing punctuation are dropped, never spoken', () => {
  const ex = extractTags('Closer [twist.] now [roll,] and [sway-ish] then [pattern!] [twist speed] [twist 20 stop] ok.')
  assert.deepEqual(ex.moves, [{ kind: 'axis', axis: 'twist', still: true }])
  assert.doesNotMatch(ex.speech, /twist|roll|sway|pattern|\[/)
  assert.doesNotMatch(ex.text, /\[/)
  assert.deepEqual(ex.chips.map(c => c.kind), ['unknown', 'unknown', 'unknown', 'unknown', 'unknown', 'move'])
})

test('extractTags: sound tags with punctuation still reach the voice', () => {
  const ex = extractTags('Oh [sighs.] you [moan...] there [laughs!] mm [смеётся.] yes [breathing heavily,]')
  assert.deepEqual(ex.moves, [])
  assert.match(ex.speech, /\[sighs\.\].*\[moan\.\.\.\].*\[laughs!\].*\[смеётся\.\].*\[breathing heavily,\]/)
  assert.deepEqual(ex.chips.map(c => c.kind), ['sound', 'sound', 'sound', 'sound', 'sound'])
})

test('extractTags: Russian and English sound tags still pass through next to axis tags', () => {
  const ex = extractTags('[рычит] Иди сюда [twist 20] [laughing] ближе [roll still] [шепчет]')
  assert.deepEqual(ex.moves, [{ kind: 'axis', axis: 'twist', spm: 20 }, { kind: 'axis', axis: 'roll', still: true }])
  assert.match(ex.speech, /\[рычит\].*\[laughing\].*\[шепчет\]/)
  assert.doesNotMatch(ex.speech, /twist|roll/)
})

test('extractTags: a dangling axis tag at the end is dropped', () => {
  const ex = extractTags('Slowly now [twist 2')
  assert.equal(ex.speech.trim(), 'Slowly now')
  assert.deepEqual(ex.moves, [])
})

test('applyMoves: axis and pattern moves change nothing', () => {
  const r = applyMoves(base, [{ kind: 'axis', axis: 'twist', spm: 20 }, { kind: 'pattern', name: 'circle' }], lim)
  assert.deepEqual(r.state, base)
  assert.ok(!r.changed && !r.moved && !r.stop && !r.edge)
})
