import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

// The long-form articles: one topic, two languages, each its own indexable URL. They are written for
// what people search ("data portability", "how to export my data"), not for the brand, so what matters
// is that each one is a real article (body copy, Article markup, a reachable URL) rather than a stub.
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../..');
const read = (p) => readFileSync(join(ROOT, p), 'utf8');

const ARTICLES = [
  { en: 'data-portability.html', es: 'es/portabilidad-de-datos.html' },
  { en: 'choosing-a-data-export-tool.html', es: 'es/elegir-herramienta-exportar-datos.html' },
];
const pages = ARTICLES.flatMap((a) => [{ path: a.en, lang: 'en', pair: a }, { path: a.es, lang: 'es', pair: a }]);

const bodyOf = (html) => {
  const m = /<div class="doccol">([\s\S]*?)<\/main>/.exec(html);
  return m ? m[1] : '';
};
const visible = (html) => html.replace(/<(script|style)[\s\S]*?<\/\1>/g, ' ').replace(/<[^>]*>/g, ' ')
  .replace(/&[a-z]+;/g, ' ').replace(/\s+/g, ' ').trim();

test('every article exists in both languages, with its own canonical URL and hreflang pair', () => {
  for (const { path, lang, pair } of pages) {
    assert.ok(existsSync(join(ROOT, 'docs', path)), `docs/${path} is missing`);
    const html = read(`docs/${path}`);
    assert.match(html, new RegExp(`<html lang="${lang}">`), `${path}: wrong lang`);
    assert.ok(html.includes(`<link rel="canonical" href="https://habeas.dev/${path}" />`), `${path}: canonical`);
    assert.ok(html.includes(`hreflang="en" href="https://habeas.dev/${pair.en}"`), `${path}: no en alternate`);
    assert.ok(html.includes(`hreflang="es" href="https://habeas.dev/${pair.es}"`), `${path}: no es alternate`);
    assert.match(html, /<meta property="og:image" content="https:\/\/habeas\.dev\/og-image\.png"/, `${path}: og:image`);
    assert.match(html, /<script defer src="\/track\.js"><\/script>/, `${path}: no outbound tracking`);
    assert.match(html, /data-umami-event="install"/, `${path}: no install call to action`);
  }
});

test('every article declares itself as an Article, by a person, in its language', () => {
  for (const { path, lang } of pages) {
    const html = read(`docs/${path}`);
    const block = /<script type="application\/ld\+json">([\s\S]*?)<\/script>/.exec(html);
    assert.ok(block, `${path}: no JSON-LD`);
    const data = JSON.parse(block[1]);
    assert.equal(data['@type'], 'Article', `${path}: not an Article`);
    assert.equal(data.inLanguage, lang, `${path}: inLanguage`);
    assert.equal(data.author?.['@type'], 'Person', `${path}: author is not a person`);
    assert.match(data.datePublished || '', /^\d{4}-\d{2}-\d{2}$/, `${path}: no datePublished`);
    const h1 = /<h1>([\s\S]*?)<\/h1>/.exec(html);
    assert.ok(h1, `${path}: no h1`);
    assert.equal(data.headline, visible(h1[1]), `${path}: headline does not match the h1`);
  }
});

test('every article is a real article: laid out with a contents list and substantial body copy', () => {
  for (const { path } of pages) {
    const html = read(`docs/${path}`);
    assert.match(html, /<!-- toc:start -->/, `${path}: no contents list (add it to build-page-layout.mjs)`);
    const text = visible(bodyOf(html));
    assert.ok(text.length > 6000, `${path}: only ${text.length} chars of body copy`);
    assert.ok((bodyOf(html).match(/<h2/g) || []).length >= 4, `${path}: fewer than four sections`);
  }
});

test('the prose uses parentheses for asides, never em dashes', () => {
  // House style for anything written in the maintainer's name.
  for (const { path } of pages) {
    const text = visible(bodyOf(read(`docs/${path}`)));
    assert.ok(!text.includes('—'), `${path}: em dash in the body`);
  }
});

test('the Spanish articles use Spanish quotation marks', () => {
  for (const { path, lang } of pages) {
    if (lang !== 'es') continue;
    const text = visible(bodyOf(read(`docs/${path}`)));
    assert.ok(!/"[^"]{2,}"/.test(text), `${path}: straight quotes in Spanish prose`);
  }
});

test('the articles are reachable: from Why Habeas in the same language, and from llms.txt', () => {
  const whyEn = read('docs/why-habeas.html');
  const whyEs = read('docs/es/por-que-habeas.html');
  const llms = read('docs/llms.txt');
  for (const a of ARTICLES) {
    assert.ok(whyEn.includes(`href="/${a.en}"`), `why-habeas.html does not link /${a.en}`);
    assert.ok(whyEs.includes(`href="/${a.es}"`), `es/por-que-habeas.html does not link /${a.es}`);
    assert.ok(llms.includes(`https://habeas.dev/${a.en}`), `llms.txt does not list ${a.en}`);
  }
  // and the two articles point at each other, in the same language
  for (const { path, lang, pair } of pages) {
    const other = ARTICLES.find((a) => a !== pair)[lang];
    assert.ok(read(`docs/${path}`).includes(`href="/${other}"`), `${path}: does not link its sibling /${other}`);
  }
});
