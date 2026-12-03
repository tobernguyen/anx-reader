// Calibre Ebook Translator's "Below original" EPUBs store adjacent passages.
export const EMBEDDED_HIDDEN_ATTR = 'data-anx-embedded-hidden'

const BLOCKS = 'p, h1, h2, h3, h4, h5, h6, li, dt, dd, blockquote, div'
const LIST_BLOCKS = 'li, dt, dd, td, th, caption'
const EXCLUDED = 'nav, script, style, pre, code, rt, rp, [hidden], .translated-text'
const XML_NS = 'http://www.w3.org/XML/1998/namespace'
const SCAN_SECTIONS = 12
const SCAN_BYTES = 1536 * 1024

const primaryLanguage = lang => {
  const tag = typeof lang === 'string' && lang.trim().split(/[-_]/)[0].toLowerCase()
  return tag && /^[a-z]{2,8}$/.test(tag) && tag !== 'und' ? tag : null
}

const language = element => primaryLanguage(element.getAttribute('lang') ||
  element.getAttributeNS(XML_NS, 'lang') || element.getAttribute('xml:lang'))

const inheritedLanguage = (element, fallback) => {
  for (let node = element; node; node = node.parentElement) {
    const lang = language(node)
    if (lang) return lang
  }
  return fallback
}

const sameFormat = (a, b) => a.localName === b.localName &&
  (a.getAttribute('class') ?? '') === (b.getAttribute('class') ?? '')
const translatedDirection = el => ['auto', 'ltr', 'rtl'].includes(el.getAttribute('dir'))
const isLeafBlock = el => !el.closest(EXCLUDED) && !el.querySelector(BLOCKS) && el.textContent.trim()
const hasText = (node, except) => Array.from(node.childNodes)
  .some(child => child !== except && (child.textContent ?? '').trim())
const hasInterveningText = (start, end) => {
  for (let node = start.nextSibling; node && node !== end; node = node.nextSibling)
    if (node.nodeType === Node.TEXT_NODE && node.data.trim()) return true
  return false
}

const readText = (root, exclude = new Set(), point) => {
  const walker = root.ownerDocument.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
    acceptNode: node => {
      if (node.nodeType === Node.TEXT_NODE || node.localName === 'br') {
        return exclude.has(node) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT
      }
      return exclude.has(node) || node.matches(EXCLUDED) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_SKIP
    },
  })
  let text = ''
  let offset = -1
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (node === point?.startContainer) offset = text.length + point.startOffset
    text += node.nodeValue ?? '\n'
  }
  return { text, offset }
}

const describe = (doc, sourceLang) => {
  const pairs = []
  const blocks = [...doc.body.querySelectorAll(BLOCKS)].filter(isLeafBlock)
  let previousPair
  for (const target of blocks) {
    const targetLang = language(target)
    if (!targetLang || targetLang === sourceLang || target.id) continue
    const previous = target.previousElementSibling
    if (!previous || !sameFormat(previous, target) || hasInterveningText(previous, target)) continue
    if (previousPair?.targets.at(-1) === previous && previousPair.lang === targetLang) {
      previousPair.targets.push(target)
    } else if (isLeafBlock(previous) && inheritedLanguage(previous, sourceLang) === sourceLang) {
      previousPair = { source: previous, targets: [target], lang: targetLang,
        strong: translatedDirection(target) && target.getAttribute('dir') !== previous.getAttribute('dir') }
      pairs.push(previousPair)
    }
  }
  // Calibre appends a break and a language-tagged span inside list and table
  // entries. Other inline foreign-language spans are ordinary book text.
  for (const span of doc.body.querySelectorAll('span[dir]')) {
    const lang = language(span)
    const source = span.parentElement
    const lineBreak = span.previousElementSibling
    if (!lang || lang === sourceLang || span.id || !translatedDirection(span) ||
        !source.matches(LIST_BLOCKS) || source.closest(EXCLUDED) ||
        inheritedLanguage(source, sourceLang) !== sourceLang ||
        lineBreak?.localName !== 'br' || span.nextElementSibling ||
        hasInterveningText(lineBreak, span) || hasInterveningText(span, null) || !hasText(source, span) ||
        !span.textContent.trim()) continue
    pairs.push({ source, targets: [span], lineBreak, lang, strong: true })
  }
  return { pairs, first: blocks[0], last: blocks.at(-1) }
}

const snapshot = (doc, sourceLang) => {
  const { pairs, first, last } = describe(doc, sourceLang)
  const edge = node => node && {
    name: node.localName,
    className: node.getAttribute('class') ?? '',
  }
  const firstLang = first && language(first)
  return {
    evidence: pairs.map(({ lang, strong }) => ({ lang, strong })),
    leading: firstLang && firstLang !== sourceLang && !first.id && {
      ...edge(first), lang: firstLang, text: readText(first).text,
      strong: translatedDirection(first),
    },
    trailing: last && inheritedLanguage(last, sourceLang) === sourceLang &&
      !pairs.some(pair => pair.source === last) && edge(last),
  }
}

const splitPair = (trailing, leading) => trailing && leading &&
  trailing.name === leading.name && trailing.className === leading.className

const segmentSentences = (text, lang) => {
  text = text.trimEnd()
  if (!text.trim()) return []
  if (typeof Intl.Segmenter === 'function') {
    return [...new Intl.Segmenter(lang, { granularity: 'sentence' }).segment(text)]
  }
  return [...text.matchAll(/[^.!?…。！？]+(?:[.!?…。！？]+["'”’»）)]*|$)|[.!?…。！？]+/gu)]
    .map(match => ({ segment: match[0], index: match.index }))
}

export const matchSentence = (sourceText, offset, sourceLang, targetText, targetLang) => {
  const source = segmentSentences(sourceText, sourceLang)
  const target = segmentSentences(targetText, targetLang)
  const index = source.findIndex(({ index, segment }) => offset >= index && offset < index + segment.length)
  if (index < 0 || !target.length) return null
  if (source.length === target.length) return target[index].segment.trim()

  // EPUBs store paragraph translations. CrossInk's relative midpoints let one
  // sentence map to several, or several source sentences share a translation.
  const start = source[index].index / sourceText.length
  const end = (source[index + 1]?.index ?? sourceText.length) / sourceText.length
  const middle = (start + end) / 2
  let closest
  let distance = Infinity
  const matches = target.filter(({ segment, index }) => {
    const midpoint = (index + segment.length / 2) / targetText.length
    const candidateDistance = Math.abs(midpoint - middle)
    if (candidateDistance < distance) {
      distance = candidateDistance
      closest = segment
    }
    return midpoint >= start && midpoint < end
  })
  return (matches.length ? matches.map(({ segment }) => segment).join('') : closest).trim()
}

export class EmbeddedTranslations {
  #sourceLang
  #sections
  #showBoth
  #onDetected
  #targetLang
  #counts = new Map()
  #counted = new Set()
  #edges = new Map()
  #documents = new WeakMap()

  constructor(book, showBoth, onDetected) {
    const lang = book.metadata?.language
    this.#sourceLang = primaryLanguage(Array.isArray(lang) ? lang[0] : lang)
    this.#sections = book.sections
    this.#showBoth = showBoth
    this.#onDetected = onDetected
  }

  #record(key, evidence) {
    if (this.#targetLang || this.#counted.has(key)) return
    this.#counted.add(key)
    for (const { lang, strong } of evidence) {
      const count = (this.#counts.get(lang) ?? 0) + 1
      this.#counts.set(lang, count)
      if (strong || count >= 3) {
        this.#targetLang = lang
        this.#onDetected()
        return
      }
    }
  }

  async #readSection(index) {
    const section = this.#sections[index]
    if (!section?.createDocument || section.linear === 'no') return
    try {
      const doc = await section.createDocument()
      if (doc?.body) return snapshot(doc, this.#sourceLang)
    } catch (error) {
      console.warn('Unable to inspect bilingual EPUB section', index, error)
    }
  }

  #section(index) {
    if (!this.#edges.has(index)) {
      if (this.#edges.size >= 24) this.#edges.delete(this.#edges.keys().next().value)
      this.#edges.set(index, this.#readSection(index))
    }
    return this.#edges.get(index)
  }

  #recordBoundary(index, previous, current) {
    if (splitPair(previous?.trailing, current?.leading)) {
      this.#record('boundary-' + index, [current.leading])
    }
  }

  async scan() {
    if (!this.#sourceLang) return
    let bytes = SCAN_BYTES
    let previous
    for (let index = 0; index < this.#sections.length && index < SCAN_SECTIONS; index++) {
      bytes -= this.#sections[index].size ?? 0
      if (bytes < 0) break
      const current = await this.#section(index)
      if (!current) {
        previous = null
        continue
      }
      this.#record(index, current.evidence)
      this.#recordBoundary(index, previous, current)
      if (this.#targetLang) break
      previous = current
    }
  }

  async prepare(index, detect = true) {
    if (!this.#sourceLang || this.#sections[index]?.linear === 'no') return
    if (this.#targetLang) return Promise.all([this.#section(index - 1), this.#section(index + 1)])
    if (!detect) return
    const current = await this.#section(index)
    if (!current) return
    this.#record(index, current.evidence)
    const [previous, next] = await Promise.all([
      this.#targetLang || current.leading ? this.#section(index - 1) : undefined,
      this.#targetLang || current.trailing ? this.#section(index + 1) : undefined,
    ])
    this.#recordBoundary(index, previous, current)
    this.#recordBoundary(index + 1, current, next)
    return [previous, next]
  }

  attach(doc, index, neighbors = []) {
    if (!this.#targetLang || !doc?.body || this.#sections[index]?.linear === 'no') return
    const { pairs, first, last } = describe(doc, this.#sourceLang)
    const originalByHidden = new Map()
    const bySource = new Map()
    for (const { source, targets, lineBreak, lang } of pairs) {
      if (lang !== this.#targetLang) continue
      for (const target of targets) originalByHidden.set(target, source)
      if (lineBreak) originalByHidden.set(lineBreak, source)
      bySource.set(source, { targets, excluded: new Set([...targets, lineBreak]) })
    }

    const [previous, next] = neighbors
    if (first && !first.id && language(first) === this.#targetLang && splitPair(previous?.trailing, {
      name: first.localName, className: first.getAttribute('class') ?? '',
    })) originalByHidden.set(first, null)

    if (last && !bySource.has(last) && inheritedLanguage(last, this.#sourceLang) === this.#sourceLang &&
        next?.leading?.lang === this.#targetLang && splitPair({
          name: last.localName, className: last.getAttribute('class') ?? '',
        }, next.leading)) {
      bySource.set(last, { text: next.leading.text, excluded: new Set() })
    }
    if (!bySource.size && !originalByHidden.size) return

    const style = doc.createElementNS('http://www.w3.org/1999/xhtml', 'style')
    style.textContent = '[' + EMBEDDED_HIDDEN_ATTR + '] { display: none !important; }'
    doc.head?.append(style)
    this.#documents.set(doc, { bySource, originalByHidden })
    this.#applyDisplay(doc)
  }

  #applyDisplay(doc) {
    const hidden = this.#documents.get(doc)?.originalByHidden
    if (hidden) for (const element of hidden.keys())
      element.toggleAttribute(EMBEDDED_HIDDEN_ATTR, !this.#showBoth)
  }

  setShowBoth(showBoth, doc) {
    this.#showBoth = showBoth
    this.#applyDisplay(doc)
  }

  translationAt(range) {
    if (this.#showBoth) return
    const { startContainer } = range
    const pairs = this.#documents.get(startContainer.ownerDocument)?.bySource
    if (!pairs) return
    for (let original = startContainer.parentElement; original; original = original.parentElement) {
      const pair = pairs.get(original)
      if (!pair) continue
      const { text, offset } = readText(original, pair.excluded, range)
      if (offset < 0) return
      const translation = pair.text ?? pair.targets.map(target => readText(target).text).join('\n')
      return matchSentence(text.trimEnd(), offset, this.#sourceLang, translation.trimEnd(), this.#targetLang)
    }
  }

  visibleAnchor(anchor) {
    if (this.#showBoth || !anchor) return anchor
    const node = anchor.startContainer ?? anchor
    const element = node.nodeType === Node.ELEMENT_NODE ? node : node.parentElement
    const hidden = element?.closest('[' + EMBEDDED_HIDDEN_ATTR + ']')
    if (!hidden) return anchor
    const doc = hidden.ownerDocument
    return this.#documents.get(doc)?.originalByHidden.get(hidden) ?? doc.body
  }
}
