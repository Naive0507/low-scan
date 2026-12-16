const test = require('node:test');
const assert = require('node:assert/strict');
const { measure, phase, diameter } = require('./model');

const defaults = { scene: 'lying', height: 12, angle: 0, dual: false };

test('span measures the farthest visible pair in centimetres', () => {
  assert.equal(diameter([{x: 0, y: 0}, {x: 3, y: 4}, {x: 2, y: 2}]), 5);
  assert.equal(measure({ ...defaults, scene: 'empty' }).span, 0);
});

test('turning the feet towards A hides part of the body', () => {
  const facing = { ...defaults, angle: 90 };
  assert.ok(measure(defaults).span > 160);
  assert.ok(measure(facing).span < 80);
  assert.ok(measure({ ...facing, dual: true }).span > 160);
});

test('changing the height changes the slice', () => {
  assert.ok(measure({ ...defaults, height: 25 }).span < 110);
});

test('the same threshold applies to a bag and a lying person', () => {
  const bag = measure({ ...defaults, scene: 'bag' });
  assert.equal(phase(bag.span, 110, 70), 'clear');
  assert.equal(phase(bag.span, 65, 70), 'alert');
});

test('warning starts at 60 seconds, cancellation stops escalation', () => {
  assert.equal(phase(109, 110, 70), 'clear');
  assert.equal(phase(110, 110, 59.99), 'watch');
  assert.equal(phase(110, 110, 60), 'warning');
  assert.equal(phase(110, 110, 69.99), 'warning');
  assert.equal(phase(110, 110, 70), 'alert');
  assert.equal(phase(110, 110, 70, true), 'cancelled');
});

test('reproduce the angle sweep at the centre of the room', () => {
  for (const dual of [false, true]) {
    let missed = 0;
    for (let angle = 0; angle <= 180; angle++) {
      const { span } = measure({ ...defaults, angle, dual });
      if (span < 110) missed++;
    }
    console.log(`${dual ? 'A+B' : 'A'} missed ${missed} / 181 simulated lying orientations`);
    assert.equal(missed, dual ? 0 : 23);
  }
});
