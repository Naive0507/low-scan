const test = require('node:test');
const assert = require('node:assert/strict');
const { shouldWarn, measure, phase, diameter, roomSweep, positionLimits, inside, runTrials } = require('./model');

const defaults = { scene: 'lying', height: 12, angle: 0, dual: false };

test('uniform scaling changes the height slice as well as the footprint', () => {
  const original = measure(defaults);
  const scaled = measure({ ...defaults, height: 14.4, bodyScale: 1.2 });
  assert.equal(original.shapes.length, scaled.shapes.length);
  for (const [i, shape] of scaled.shapes.entries()) {
    assert.ok(Math.abs(shape.rx - original.shapes[i].rx * 1.2) < 1e-8);
  }
  assert.ok(positionLimits('lying', 0, 1.2).maxX < positionLimits('lying', 0).maxX);
});

test('merging complementary views recovers an off-centre missed pose', () => {
  const cells = roomSweep({ height: 12, angle: 45, threshold: 110 });
  const at = (x, y) => cells.find(c => c.x === x && c.y === y);
  assert.equal(cells.length, 35);
  assert.equal(cells.filter(c => c.status !== 'outside').length, 15);
  assert.equal(at(-100, 50).status, 'recovered');
  assert.equal(at(-50, 50).status, 'recovered');
  const result = measure({ ...defaults, angle: 45, dual: true, x: -100, y: 50 });
  assert.ok(result.separateSpan < 110);
  assert.ok(result.span > 170);
  const limits = positionLimits('lying', 45);
  for (const { x, y, status } of cells) {
    assert.equal(inside(limits, x, y), status !== 'outside');
  }
});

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

test('the demo threshold warns for sitting and lying after a minute', () => {
  for (const scene of ['lying', 'sitting', 'kneeling', 'standing', 'empty']) {
    const expected = ['lying', 'sitting'].includes(scene);
    const { span } = measure({ ...defaults, scene, dual: true });
    assert.equal(shouldWarn(scene), expected);
    assert.equal(phase(span, 65, 59.99), expected ? 'watch' : 'clear');
    assert.equal(phase(span, 65, 60), expected ? 'warning' : 'clear');
    assert.equal(phase(span, 65, 70), expected ? 'alert' : 'clear');
  }
});

test('paired trials are reproducible and replay a valid missed pose', () => {
  const config = { height: 12, threshold: 110, count: 120 };
  const result = runTrials(config);
  assert.deepEqual(result, runTrials(config));
  const [lying, ...otherPoses] = result.rows;
  assert.equal(lying.scene, 'lying');
  assert.ok(lying.singleErrors > lying.dualErrors);
  for (const row of otherPoses) {
    assert.equal(row.count, config.count);
    if (shouldWarn(row.scene)) {
      assert.ok(row.dualErrors <= row.separateErrors && row.separateErrors <= row.singleErrors);
    } else {
      assert.ok(row.dualErrors >= row.separateErrors && row.separateErrors >= row.singleErrors);
    }
  }
  const { scene, angle, bodyScale, x, y } = result.example;
  assert.ok(inside(positionLimits(scene, angle, bodyScale), x, y));
  assert.ok(measure(result.example).span < config.threshold);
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
