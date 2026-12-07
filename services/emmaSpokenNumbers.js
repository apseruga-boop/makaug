'use strict';

// Which card the visitor (or Emma's tool call) means: "6", "six", "number 6",
// "the sixth one", "the last one", "second to last". Both functions are
// self-contained so the test page can ship them to the browser as they are
// (fn.toString()), and the same code is tested here.

function cardNumberFrom(value, count) {
  var max = Math.max(0, Math.floor(Number(count) || 0));
  var fit = function (n) { return n >= 1 && (!max || n <= max) ? n : 0; };
  if (typeof value === 'number') return Number.isFinite(value) ? fit(Math.round(value)) : 0;
  var text = String(value == null ? '' : value).toLowerCase().replace(/[^a-z0-9\s-]/g, ' ').replace(/-/g, ' ').replace(/\s+/g, ' ').trim();
  if (!text) return 0;
  if (/\b(second|2nd) (to )?last\b|\bone before (the )?last\b|\bpenultimate\b/.test(text)) return max > 1 ? max - 1 : 0;
  if (/\b(last|final)\b/.test(text)) return max;
  var digits = /\b(\d{1,2})(st|nd|rd|th)?\b/.exec(text);
  if (digits) return fit(Number(digits[1]));
  var words = { one: 1, first: 1, two: 2, second: 2, three: 3, third: 3, four: 4, fourth: 4, five: 5, fifth: 5,
    six: 6, sixth: 6, seven: 7, seventh: 7, eight: 8, eighth: 8, nine: 9, ninth: 9, ten: 10, tenth: 10 };
  var parts = text.split(' ');
  for (var i = 0; i < parts.length; i += 1) { if (words[parts[i]]) return fit(words[parts[i]]); }
  return 0;
}

// The card a spoken sentence asks to open, or 0. Needs an "open / show me /
// more about / details" request AND a clear card reference, so "show me two
// bedroom houses" is never taken for card two.
function openRequestIn(sentence, count) {
  var max = Math.max(0, Math.floor(Number(count) || 0));
  if (!max) return 0;
  var text = String(sentence == null ? '' : sentence).toLowerCase().replace(/[^a-z0-9\s'-]/g, ' ').replace(/-/g, ' ').replace(/\s+/g, ' ').trim();
  if (!text) return 0;
  var ask = /\b(open|opening|show|see|view|look at|tell me (more )?about|more (detail|details|info|information) (on|about|for)|more about|details (of|on|for|about)|zoom (in )?on|go to|pick|choose|take|like|interested in)\b/.test(text)
    || /\bin (more )?detail\b/.test(text);
  if (!ask) return 0;
  var num = '(\\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten)';
  var ord = '(first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|\\d{1,2}(st|nd|rd|th))';
  var patterns = [
    new RegExp('\\b(second|2nd) (to )?last( one| card| listing| property)?\\b'),
    new RegExp('\\b(the )?(last|final) (one|card|listing|property|house|place)\\b'),
    new RegExp('\\b(card|number|no|listing|option) ' + num + '\\b'),
    new RegExp('\\bthe ' + ord + '( one| card| listing| property| house| place)?\\b'),
    new RegExp('\\b' + ord + ' (one|card|listing|property|house|place)\\b'),
    new RegExp('\\b' + num + ' (one|card)\\b'),
    new RegExp('\\b' + num + ' (in (more )?detail|please)\\b'),
    new RegExp('\\b(open|opening|open up) (up )?(the )?' + num + '\\b(?! (bed|bedroom|bedrooms|room|rooms|million|thousand|hundred|acre|acres|decimal|decimals|storey|story|floor))'),
    new RegExp('\\b(open|opening|open up) (up )?(the )?' + ord + '\\b')
  ];
  for (var i = 0; i < patterns.length; i += 1) {
    var m = patterns[i].exec(text);
    if (m) {
      var n = cardNumberFrom(m[0], max);
      if (n) return n;
    }
  }
  return 0;
}

module.exports = { cardNumberFrom, openRequestIn };
