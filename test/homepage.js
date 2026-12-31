'use strict';

var assert = require('node:assert/strict');
var fs = require('node:fs');
var os = require('node:os');
var path = require('node:path');
var test = require('node:test');
var handlebars = require('handlebars').create();
var parse5 = require('parse5');
var trustedMarkdown = require('../src/helpers/trusted-markdown');

function find(node, predicate) {
  if (predicate(node)) {
    return node;
  }
  return (node.childNodes || []).reduce(function(found, child) {
    return found || find(child, predicate);
  }, null);
}

function elements(node, name) {
  return (node.childNodes || []).reduce(function(found, child) {
    return found.concat(child.tagName === name ? [child] : [], elements(child, name));
  }, []);
}

function attribute(node, name) {
  return (node.attrs || []).find(function(attr) {
    return attr.name === name;
  });
}

function text(node) {
  return node.nodeName === '#text' ? node.value : (node.childNodes || []).map(text).join('');
}

async function homepage() {
  var html;
  if (process.env.HOMEPAGE_URL) {
    var response = await fetch(process.env.HOMEPAGE_URL);
    assert.equal(response.ok, true, 'homepage returns HTTP success');
    assert.match(response.headers.get('content-type'), /text\/html/i);
    html = await response.text();
  } else {
    html = fs.readFileSync(path.join(__dirname, '..', 'dist', 'index.html'), 'utf8');
  }
  var document = parse5.parse(html, {sourceCodeLocationInfo: true});
  var main = find(document, function(node) {
    return node.tagName === 'div' && attribute(node, 'role')?.value === 'main';
  });
  assert.ok(main, 'layout main content exists');
  return {html: html, main: main};
}

test('homepage renders README headings, paragraphs, links and lists as HTML', async function() {
  var {html, main} = await homepage();
  assert.equal(text(find(main, function(node) {
    return node.tagName === 'h1';
  })), 'TableFilter');
  assert.ok(elements(main, 'h2').some(function(node) {
    return text(node) === 'Features';
  }));
  assert.ok(elements(main, 'h2').some(function(node) {
    return text(node) === 'Getting started';
  }));
  assert.ok(elements(main, 'p').some(function(node) {
    return text(node).includes('A Javascript library making HTML tables filterable');
  }));
  assert.ok(elements(main, 'a').some(function(node) {
    return text(node) === 'HTML Table Filter generator' &&
      attribute(node, 'href').value === 'http://tablefilter.free.fr';
  }));
  assert.ok(elements(main, 'ul').length > 0);
  assert.ok(elements(main, 'li').length > 0);
  assert.doesNotMatch(text(main), /&lt;\/?(?:h1|h2|p|a)(?:\s|&gt;|&#x3d;)/i);
  assert.doesNotMatch(html.slice(main.sourceCodeLocation.startTag.endOffset, main.sourceCodeLocation.endTag.startOffset),
    /&lt;\/?(?:h1|h2|p|a)(?:\s|&gt;|&#x3d;)/i);
});

test('homepage keeps fenced HTML escaped and visible as code', async function() {
  var {html, main} = await homepage();
  var blocks = elements(main, 'pre').map(function(pre) {
    return find(pre, function(node) { return node.tagName === 'code'; });
  }).filter(Boolean);
  var scriptExample = blocks.find(function(code) {
    return text(code).includes('<script src="path_to/node_modules/tablefilter/dist/tablefilter/tablefilter.js"></script>');
  });
  assert.ok(scriptExample, 'README HTML fence is visible as code');
  assert.ok(text(scriptExample).includes('<script src='));
  assert.equal(elements(scriptExample, 'script').length, 0);
  assert.equal(elements(main, 'script').length, 0);
  var location = scriptExample.sourceCodeLocation;
  var source = html.slice(location.startTag.endOffset, location.endTag.startOffset);
  assert.match(source, /&lt;script src=/);
  assert.match(source, /&lt;\/script&gt;/);
  assert.doesNotMatch(source, /<script(?:\s|>)/i);
  assert.ok(blocks.some(function(code) {
    return text(code).includes('<script>') && text(code).includes('tf.init();');
  }));
});

test('Markdown files can be rendered from anywhere inside the repository', function() {
  trustedMarkdown.register(handlebars);
  var render = handlebars.compile('{{trustedMarkdown filename}}');
  assert.match(render({filename: 'README.md'}), /<h1 id="tablefilter">TableFilter<\/h1>/);
  assert.match(render({filename: 'src/content/markdown.md'}), /<h1 id="a-heading">A heading<\/h1>/);
  assert.match(render({filename: path.join(__dirname, '..', 'src', 'content', 'markdown.md')}),
    /<h1 id="a-heading">A heading<\/h1>/);
  assert.match(render({filename: 'src/content/markdown.md'}), /&lt;aside&gt;/);
  assert.doesNotMatch(render({filename: 'src/content/markdown.md'}), /<aside>/);
});

test('Markdown paths cannot escape the repository, including through symlinks', function() {
  trustedMarkdown.register(handlebars);
  var render = handlebars.compile('{{trustedMarkdown filename}}');
  var external = fs.mkdtempSync(path.join(os.tmpdir(), 'tablefilter-markdown-'));
  var links = fs.mkdtempSync(path.join(__dirname, 'markdown-links-'));
  var externalFile = path.join(external, 'outside.md');
  fs.writeFileSync(externalFile, '# Outside');

  try {
    var externalLink = path.join(links, 'external');
    var internalLink = path.join(links, 'internal');
    fs.symlinkSync(external, externalLink, process.platform === 'win32' ? 'junction' : 'dir');
    fs.symlinkSync(path.join(__dirname, '..', 'src', 'content'), internalLink,
      process.platform === 'win32' ? 'junction' : 'dir');
    assert.throws(function() {
      render({filename: path.join('..', path.basename(path.dirname(__dirname)) + '-outside', 'README.md')});
    }, /Markdown file is outside the repository/);
    assert.throws(function() {
      render({filename: externalFile});
    }, /Markdown file is outside the repository/);
    assert.throws(function() {
      render({filename: path.join(externalLink, 'outside.md')});
    }, /Markdown file is outside the repository/);
    assert.match(render({filename: path.join(internalLink, 'markdown.md')}),
      /<h1 id="a-heading">A heading<\/h1>/);
  } finally {
    fs.rmSync(links, {recursive: true, force: true});
    fs.rmSync(external, {recursive: true, force: true});
  }

  assert.throws(function() {
    render({filename: ''});
  }, /Markdown filename must be a non-empty string/);
  assert.throws(function() {
    render({filename: 'src/content/missing.md'});
  }, {code: 'ENOENT'});
});
