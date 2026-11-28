// Self-check for builds.js. Run: node test/builds.test.js
const assert = require('assert');
const { cleanBuilds, buildText, parseBuild } = require('../builds');

assert.deepStrictEqual(cleanBuilds(null), {});
assert.deepStrictEqual(cleanBuilds([['a']]), {});
assert.deepStrictEqual(cleanBuilds('x'), {});
assert.deepStrictEqual(cleanBuilds({
  ' Build Oguri ': ['A', 'B', 'A', 3, '', 'x'.repeat(101)],
  '': ['A'],
  ['n'.repeat(61)]: ['A'],
  bad: 'A',
  empty: [],
}), { 'Build Oguri': ['A', 'B'], empty: [] });
const text = buildText('Build Oguri', ['A', 'B']);
assert.strictEqual(text, 'UmaScreen build: Build Oguri\n- A\n- B');
assert.deepStrictEqual(parseBuild(text), { name: 'Build Oguri', skills: ['A', 'B'] });
assert.deepStrictEqual(parseBuild('Mi build\r\n\n• A \n* B\nC'), { name: 'Mi build', skills: ['A', 'B', 'C'] });
assert.strictEqual(parseBuild('  \n'), null);
assert.strictEqual(parseBuild('UmaScreen build:'), null);
console.log('builds: ok');
