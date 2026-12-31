'use strict';

var fs = require('fs');
var path = require('path');
var Remarkable = require('remarkable');

var repositoryRoot = fs.realpathSync(path.join(__dirname, '..', '..'));
var markdown = new Remarkable({
  html: false,
  linkify: true
});

function withinRepository(filename) {
  var relative = path.relative(repositoryRoot, filename);
  return relative !== '..' && !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative);
}

markdown.renderer.rules.heading_open = function(tokens, index) {
  var text = tokens[index + 1].content;
  var slug = text.toLowerCase().replace(/[^\w -]/g, '').replace(/ /g, '-');
  return '<h' + tokens[index].hLevel + ' id="' + slug + '">';
};

exports.register = function(handlebars) {
  handlebars.registerHelper('trustedMarkdown', function(filename) {
    if (typeof filename !== 'string' || !filename) {
      throw new Error('Markdown filename must be a non-empty string');
    }

    var resolved = path.resolve(repositoryRoot, filename);
    if (!withinRepository(resolved)) {
      throw new Error('Markdown file is outside the repository: ' + filename);
    }

    var realPath = fs.realpathSync(resolved);
    if (!withinRepository(realPath)) {
      throw new Error('Markdown file is outside the repository: ' + filename);
    }

    var source = fs.readFileSync(realPath, 'utf8');
    return new handlebars.SafeString(markdown.render(source));
  });
};
