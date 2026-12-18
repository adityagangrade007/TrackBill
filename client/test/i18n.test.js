import test from 'node:test'
import assert from 'node:assert/strict'

// i18n.js reads localStorage and document; give it small stand-ins.
const store = {}
globalThis.localStorage = { getItem: (k) => store[k] ?? null, setItem: (k, v) => { store[k] = v } }
globalThis.document = { documentElement: {} }
const { t, setLang, getLang } = await import('../src/i18n.js')

test('English by default; Hindi after switching; unknown text stays English', () => {
  assert.equal(getLang(), 'en'); assert.equal(t('Dashboard'), 'Dashboard')
  setLang('hi'); assert.equal(getLang(), 'hi'); assert.equal(t('Dashboard'), 'डैशबोर्ड'); assert.equal(t('Some untranslated text'), 'Some untranslated text')
  assert.equal(document.documentElement.lang, 'hi')
  setLang('en'); assert.equal(t('Dashboard'), 'Dashboard')
})
