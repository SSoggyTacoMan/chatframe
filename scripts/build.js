'use strict';

/*
  Production build for the static app.
  Copies public/ to dist/ and minifies CSS and JavaScript in place.
  There is no dev server bundling: local development keeps using public/.
*/

const fs = require('node:fs');
const path = require('node:path');
const esbuild = require('esbuild');

const ROOT = path.join(__dirname, '..');
const SOURCE = path.join(ROOT, 'public');
const OUT = path.join(ROOT, 'dist');

fs.rmSync(OUT, { recursive: true, force: true });
fs.cpSync(SOURCE, OUT, { recursive: true });

const JS_FILES = ['app.js', 'parser.js', 'renderer.js', 'theme-boot.js', 'sentry-init.js'];
const CSS_FILES = ['app.css'];

function size(file) {
  return fs.statSync(file).size;
}

for (const name of JS_FILES) {
  const source = path.join(OUT, name);
  const temp = source + '.min';
  esbuild.buildSync({
    entryPoints: [source],
    outfile: temp,
    minify: true,
    allowOverwrite: true,
    legalComments: 'none',
    target: ['es2020']
  });
  fs.renameSync(temp, source);
  console.log(`  ${name}: ${(size(source) / 1024).toFixed(1)} KB`);
}

for (const name of CSS_FILES) {
  const source = path.join(OUT, name);
  const temp = source + '.min';
  esbuild.buildSync({
    entryPoints: [source],
    outfile: temp,
    minify: true,
    allowOverwrite: true,
    legalComments: 'none'
  });
  fs.renameSync(temp, source);
  console.log(`  ${name}: ${(size(source) / 1024).toFixed(1)} KB`);
}

console.log(`Production output written to ${path.relative(ROOT, OUT)}/`);
