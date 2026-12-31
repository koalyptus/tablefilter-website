'use strict';

var fs = require('fs');
var path = require('path');
var Remarkable = require('remarkable');

var markdown = new Remarkable({
  html: false,
  linkify: true
});

markdown.renderer.rules.heading_open = function(tokens, index) {
  var text = tokens[index + 1].content;
  var slug = text.toLowerCase().replace(/[^\w -]/g, '').replace(/ /g, '-');
  return '<h' + tokens[index].hLevel + ' id="' + slug + '">';
};

exports.register = function(handlebars) {
  handlebars.registerHelper('trustedMarkdown', function(filename) {
    if (filename !== 'README.md') {
      throw new Error('Untrusted Markdown file: ' + filename);
    }

    var source = fs.readFileSync(path.join(__dirname, '..', '..', filename), 'utf8');
    return new handlebars.SafeString(markdown.render(source));
  });
};
