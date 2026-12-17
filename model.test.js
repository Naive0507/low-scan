const test = require('node:test');
const assert = require('node:assert/strict');
const { shouldWarn, widthThreshold, measure, standingReference, phase, diameter, roomSweep, positionLimits, inside, runTrials } = require('./model');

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

test('spacing the feet does not inflate the width used for an alert', () => {
  const narrow = measure({ ...defaults, scene: 'standing', angle: 90, dual: true });
  const wide = measure({ ...defaults, scene: 'wideStanding', angle: 90, dual: true });
  assert.ok(wide.span > 65 && wide.span > 2 * narrow.span);
  const threshold = widthThreshold(10, 1.2);
  assert.ok(narrow.width < threshold && wide.width < threshold);
  assert.equal(phase(wide.width, threshold, 70), 'clear');
});

test('the demo threshold warns for kneeling, sitting and lying after a minute', () => {
  const threshold = widthThreshold(10, 1.2);
  for (const scene of ['lying', 'sitting', 'kneeling', 'standing', 'wideStanding', 'empty']) {
    const expected = ['lying', 'sitting', 'kneeling'].includes(scene);
    const { width } = measure({ ...defaults, scene, dual: true });
    assert.equal(shouldWarn(scene), expected);
    assert.equal(phase(width, threshold, 59.99), expected ? 'watch' : 'clear');
    assert.equal(phase(width, threshold, 60), expected ? 'warning' : 'clear');
    assert.equal(phase(width, threshold, 70), expected ? 'alert' : 'clear');
    if (expected) assert.equal(phase(width, threshold, 70, true), 'cancelled');
  }
});

test('paired trials are reproducible and replay a valid missed pose', () => {
  const config = { height: 12, threshold: 40, count: 120 };
  const result = runTrials(config);
  assert.deepEqual(result, runTrials(config));
  assert.equal(result.rows.length, 5);
  for (const row of result.rows) assert.equal(row.count, config.count);
  const wide = result.rows.find(row => row.scene === 'wideStanding');
  assert.ok(wide.spanErrors > 0 && wide.widthErrors === 0);
  const { scene, angle, bodyScale, x, y } = result.example;
  assert.ok(inside(positionLimits(scene, angle, bodyScale), x, y));
  assert.ok(measure(result.example).width <= config.threshold);
});

test('selectable width ratios set the strict threshold for the warning timer', () => {
  assert.equal(widthThreshold(10, 1.2), 12);
  assert.equal(widthThreshold(10, 1.3), 13);
  assert.equal(widthThreshold(10.5, 1.3), 13.65);
  const threshold = widthThreshold(10, 1.5);
  assert.equal(threshold, 15);
  assert.equal(widthThreshold(12, 1.5), 18);
  assert.equal(phase(14.99, threshold, 70), 'clear');
  assert.equal(phase(15, threshold, 70), 'clear');
  assert.equal(phase(15.01, threshold, 59.99), 'watch');
  assert.equal(phase(15.01, threshold, 60), 'warning');
  assert.equal(phase(15.01, threshold, 69.99), 'warning');
  assert.equal(phase(15.01, threshold, 70), 'alert');
  assert.equal(phase(15.01, threshold, 70, true), 'cancelled');
});

test('10 cm scan uses the sum of matching standing widths as the reference', () => {
  const reference = standingReference(10);
  assert.ok(Math.abs(reference.dual - 16.84664513143651) < 1e-8);
  const threshold = widthThreshold(reference.dual, 1.3);
  assert.equal(threshold, 21.9);
  assert.equal(widthThreshold(reference.single, 1.3), 11.04);
  assert.equal(phase(reference.dual, threshold, 70), 'clear');
  const kneeling = measure({ ...defaults, scene: 'kneeling', height: 10, dual: true });
  assert.equal(phase(kneeling.widthSum, threshold, 60), 'warning');
});

test('four walls cover a corner lying pose missed by two radars', () => {
  const height = 10;
  const reference = standingReference(height);
  assert.equal(widthThreshold(reference.four, 1.3), 43.8);
  const cells = roomSweep({
    height, angle: 130, bodyScale: 0.8, metric: 'widthSum', sampleEdges: true,
    sensorCount: 4, baselineCount: 2, threshold: 43.8, baselineThreshold: 21.9
  });
  const corner = cells[6];
  assert.deepEqual(corner, { x: 140, y: -78, status: 'recovered' });
  const result = measure({ scene: 'lying', height, angle: 130, bodyScale: 0.8, x: corner.x, y: corner.y, sensorCount: 4 });
  assert.deepEqual(result.views.map(view => view.sensor.id), ['A', 'B', 'C', 'D']);
  assert.ok(result.widthSum > 43.8);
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
