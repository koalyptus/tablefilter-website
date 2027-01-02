'use strict';

var assert = require('node:assert/strict');
var childProcess = require('node:child_process');
var fs = require('node:fs');
var os = require('node:os');
var path = require('node:path');
var test = require('node:test');
var vm = require('node:vm');

var root = path.join(__dirname, '..');
var grunt = require.resolve('grunt/bin/grunt');
var maintained = 'tf-538-f92f628bdfec101e3143.js';
var obsolete = 'tf-1-2aa33b10e0e549020c12.js';

function fixture() {
  var dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tablefilter-build-'));
  ['Gruntfile.js', 'package.json'].forEach(function(file) {
    fs.copyFileSync(path.join(root, file), path.join(dir, file));
  });
  ['src', 'tablefilter', 'ezEditTable', 'libs', 'node_modules'].forEach(function(name) {
    fs.symlinkSync(path.join(root, name), path.join(dir, name),
      process.platform === 'win32' ? 'junction' : 'dir');
  });
  return dir;
}

function build(dir) {
  var result = childProcess.spawnSync(process.execPath, [grunt, '--no-color'], {
    cwd: dir,
    encoding: 'utf8'
  });
  assert.equal(result.status, 0, result.stdout + result.stderr);
}

function checkOutput(dir) {
  var output = path.join(dir, 'dist', 'tablefilter');
  ['tablefilter.js', maintained, 'style/tablefilter.css'].forEach(function(file) {
    assert.deepEqual(fs.readFileSync(path.join(output, file)),
      fs.readFileSync(path.join(root, 'tablefilter', file)), file + ' matches maintained input');
  });
  assert.equal(fs.existsSync(path.join(output, obsolete)), false);
  assert.equal(fs.existsSync(path.join(output, 'tf-1-dca7dae32ca501c46faf.js')), false);
  assert.equal(fs.existsSync(path.join(output, 'tf-2-eaf25ea22f7cd033d053.js')), false);

  var sort = fs.readFileSync(path.join(dir, 'dist', 'sort.html'), 'utf8');
  assert.match(sort, /<script src="tablefilter\/tablefilter\.js"><\/script>/);
  assert.match(sort, /base_path: '\.\/tablefilter\/'/);
  assert.match(sort, /extensions: \[\{ name: 'sort' \}\]/);
}

test('Git ignores generated TableFilter output but keeps the maintained input', function() {
  var ignored = childProcess.spawnSync('git', ['check-ignore', '-q', 'dist/tablefilter/tablefilter.js'], {
    cwd: root
  });
  assert.equal(ignored.status, 0, 'dist/tablefilter/tablefilter.js is ignored');
  var input = childProcess.spawnSync('git', ['check-ignore', '-q', 'tablefilter/tablefilter.js'], {
    cwd: root
  });
  assert.equal(input.status, 1, 'tablefilter/tablefilter.js is not ignored');
});

test('build recreates maintained TableFilter output and removes stale generated assets', function() {
  var dir = fixture();
  try {
    var output = path.join(dir, 'dist', 'tablefilter');
    var unrelated = path.join(dir, 'dist', 'keep.txt');
    fs.mkdirSync(path.dirname(unrelated), {recursive: true});
    fs.writeFileSync(unrelated, 'keep');

    build(dir);
    checkOutput(dir);
    assert.equal(fs.readFileSync(unrelated, 'utf8'), 'keep');

    fs.mkdirSync(path.join(output, 'stale-dir'), {recursive: true});
    fs.writeFileSync(path.join(output, 'stale-dir', 'stale.js'), 'stale');
    fs.writeFileSync(path.join(output, obsolete), 'obsolete');
    fs.writeFileSync(path.join(output, 'tablefilter.js'), 'stale bundle');
    fs.writeFileSync(path.join(output, 'style', 'tablefilter.css'), 'stale style');
    build(dir);

    checkOutput(dir);
    assert.equal(fs.existsSync(path.join(output, 'stale-dir')), false);
    assert.equal(fs.readFileSync(unrelated, 'utf8'), 'keep');
  } finally {
    fs.rmSync(dir, {recursive: true, force: true});
  }
});

test('sort demo loads version 0.7.30 and its matching extension chunk', function() {
  var source = fs.readFileSync(path.join(root, 'src', 'templates', 'pages', 'sort.hbs'), 'utf8');
  var script = fs.readFileSync(path.join(root, 'src', 'templates', 'partials', 'tablefilter-script.hbs'), 'utf8');
  assert.match(script, /<script src="tablefilter\/tablefilter\.js"><\/script>/);
  assert.match(source, /base_path: '\.\/tablefilter\/'/);
  assert.match(source, /extensions: \[\{ name: 'sort' \}\]/);

  var bundle = fs.readFileSync(path.join(root, 'tablefilter', 'tablefilter.js'), 'utf8');
  var filename = bundle.match(/__webpack_require__\.u=function\(t\)\{return"tf-"\+t\+"-([^"]+)\.js"\}/);
  assert.ok(filename, 'bundle exposes a webpack chunk filename mapping');
  assert.match(bundle, /\.e\(538\)\.then\(function\(\)\{var r=\[s\(5538\)\("\.\/"\+i\)\]/);
  assert.equal('tf-538-' + filename[1] + '.js', maintained);
  assert.equal(fs.existsSync(path.join(root, 'tablefilter', maintained)), true);
  assert.equal(fs.existsSync(path.join(root, 'tablefilter', obsolete)), false);

  var row = {cells: []};
  var globals = {document: {
    currentScript: {src: 'https://www.tablefilter.com/tablefilter/tablefilter.js'},
    querySelectorAll: function() { return [row]; }
  }};
  globals.self = globals;
  var context = vm.createContext(globals);
  vm.runInContext(bundle, context);
  var table = {
    id: 'data-types', nodeName: 'TABLE', rows: [row],
    getElementsByTagName: function() { return []; }
  };
  assert.equal(new globals.TableFilter(table).version, '0.7.30');
});
