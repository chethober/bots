import assert from 'node:assert/strict';
import { parseBirthday, parseEvent, parsePoll, parseRemind } from '../tgcloud/lib/crewparse.js';
import { clockText, inWindow, minuteOfDay, nextYearly, offsetLabel, parseClock, parseDuration, parseOffset, parseWhen, untilWindowEnd } from '../tgcloud/lib/when.js';

assert.equal(parseDuration('30m'), 1800);
assert.equal(parseDuration('2h'), 7200);
assert.equal(parseDuration('1d'), 86400);
assert.equal(parseDuration('soon'), null);
assert.equal(parseClock('23:00'), 1380);
assert.equal(parseClock('7:05'), 425);
assert.equal(parseClock('25:00'), null);
assert.equal(parseOffset('+3:30'), 210);
assert.equal(parseOffset('-5'), -300);
assert.equal(parseOffset('0'), 0);
assert.equal(parseOffset('Tehran'), null);
assert.equal(offsetLabel(210), 'UTC+3:30');
assert.equal(clockText(425), '07:05');

// 2026-11-29 00:00 UTC
const base = Date.UTC(2026, 10, 29) / 1000;
assert.equal(minuteOfDay(base + 3600, 0), 60);
assert.equal(minuteOfDay(base + 3600, 210), 270);
assert.equal(inWindow(1400, 1380, 420), true);
assert.equal(inWindow(100, 1380, 420), true);
assert.equal(inWindow(600, 1380, 420), false);
assert.equal(inWindow(600, 600, 600), false);
assert.equal(untilWindowEnd(base + 23 * 3600 + 1800, 0, 1380, 420), 7.5 * 3600);

const soon = parseWhen(['30m'], 0, base);
assert.equal(soon.at, base + 1800);

const remind = parseRemind('30m call mom', 0, base);
assert.equal(remind.text, 'call mom');
assert.equal(remind.at, base + 1800);
assert.equal(parseRemind('', 0, base).error.code, 'remind_usage');
assert.equal(parseRemind('30m', 0, base).error.code, 'remind_text');
assert.equal(parseRemind('2020-01-01 10:00 old', 0, base).error.code, 'remind_past');

const poll = parsePoll('Where to eat? | Pizza | Sushi');
assert.equal(poll.question, 'Where to eat?');
assert.deepEqual(poll.options, ['Pizza', 'Sushi']);
assert.equal(parsePoll('Movie tonight?').yesNo, true);
assert.equal(parsePoll('').error.code, 'poll_usage');
assert.equal(parsePoll('Q | only one').error.code, 'poll_options');
assert.equal(parsePoll('Q | a | A').error.code, 'poll_duplicate');

assert.deepEqual(parseEvent('Pizza night | Friday 8pm'), { title: 'Pizza night', when: 'Friday 8pm' });
assert.equal(parseEvent('').error.code, 'event_usage');

const bday = parseBirthday('Ann 03-21');
assert.equal(bday.name, 'Ann');
assert.equal(bday.month, 3);
assert.equal(bday.day, 21);
assert.equal(parseBirthday('Ann').error.code, 'birthday_usage');
assert.ok(nextYearly({ month: 3, day: 21 }, 0, base) > base);
console.log('ok: crew');
