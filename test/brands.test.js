import test from 'node:test';
import assert from 'node:assert/strict';

import { brandFromTitle } from '../src/brands.js';

const known = ['Harley Benton', 'Thomann', 'the t.bone', 'Daddario', 'Boss'];

test('a brand already seen on another article is the one in the title', () => {
  assert.equal(brandFromTitle('Harley Benton MP-100 MIDI Foot Controller', known), 'Harley Benton');
  assert.equal(brandFromTitle('the t.bone SC950', known), 'the t.bone', 'two words, and it is the whole brand');
  assert.equal(brandFromTitle('Thomann Gibson Robot Power Set', known), 'Thomann');
  assert.equal(brandFromTitle('Daddario 50E09 Guitar Strap', known), 'Daddario');
});

test('a brand nobody else carried is the first word of the title', () => {
  assert.equal(brandFromTitle('Digitech Talker', known), 'Digitech');
  assert.equal(brandFromTitle('AKG K-171 / K-171 MKII Ear Pad', known), 'AKG');
  assert.equal(brandFromTitle('Electro Harmonix Pedal Bag', known), 'Electro Harmonix');
});

test('a title with no word in it gets no brand', () => {
  assert.equal(brandFromTitle('', known), null);
  assert.equal(brandFromTitle('5050', known), null);
});
