// Centimetres, top view. Each body part is an ellipsoid (centre + three radii).
const LowScan = (() => {
  const sensors = [
    { id: 'A', x: 0, y: 137 }, { id: 'B', x: -192, y: 0 },
    { id: 'C', x: 0, y: -137 }, { id: 'D', x: 192, y: 0 }
  ];
  const rays = 720;
  const scenes = {
    standing: '站立',
    wideStanding: '双脚分开站立',
    kneeling: '跪地',
    sitting: '坐地',
    lying: '躺地',
    empty: '空房间'
  };
  const shouldWarn = scene => scene === 'lying' || scene === 'sitting' || scene === 'kneeling';
  const widthThreshold = (calfWidth, multiplier = 1.5) => Math.round(calfWidth * multiplier * 100) / 100;
  const mirror = (part) => [part, part.map((n, i) => i === 1 ? -n : n)];
  const standing = offset => [
    ...mirror([4, offset, 5, 13, 5, 5]),
    ...mirror([0, offset, 26, 6, 6, 24])
  ];
  const bodies = {
    standing: standing(14),
    wideStanding: standing(36),
    kneeling: [
      ...mirror([-5, 12, 8, 23, 7, 8]),
      ...mirror([12, 12, 23, 9, 8, 21])
    ],
    sitting: [
      [-30, 0, 14, 17, 20, 14],
      ...mirror([-2, 10, 10, 26, 10, 10]),
      ...mirror([35, 11, 7, 24, 7, 7]),
      ...mirror([55, 11, 12, 6, 6, 12])
    ],
    lying: [
      [-74, 0, 11, 13, 10, 11],
      [-57, 0, 10, 10, 8, 8],
      [-31, 0, 13, 35, 20, 13],
      [0, 0, 12, 17, 18, 12],
      ...mirror([-25, 23, 8, 28, 6, 8]),
      ...mirror([26, 10, 10, 25, 9, 10]),
      ...mirror([64, 10, 7, 24, 7, 7]),
      ...mirror([83, 10, 12, 6, 6, 12])
    ],
    empty: []
  };

  // Keep the full body inside the room with 12 cm clearance for the wall sensors.
  function positionLimits(scene, angle, bodyScale = 1) {
    const radians = angle * Math.PI / 180;
    const cos = Math.cos(radians);
    const sin = Math.sin(radians);
    let minX = -188, maxX = 188, minY = -133, maxY = 133;
    for (const [x, y, , rx, ry] of bodies[scene]) {
      const cx = (x * cos - y * sin) * bodyScale;
      const cy = (x * sin + y * cos) * bodyScale;
      const ex = Math.hypot(rx * cos, ry * sin) * bodyScale;
      const ey = Math.hypot(rx * sin, ry * cos) * bodyScale;
      minX = Math.max(minX, Math.ceil(-188 - cx + ex));
      maxX = Math.min(maxX, Math.floor(188 - cx - ex));
      minY = Math.max(minY, Math.ceil(-133 - cy + ey));
      maxY = Math.min(maxY, Math.floor(133 - cy - ey));
    }
    return { minX, maxX, minY, maxY };
  }

  function section(scene, height, bodyScale) {
    const ellipses = [];
    for (const [x, y, z, rx, ry, rz] of bodies[scene]) {
      const scaleSquared = 1 - ((height / bodyScale - z) / rz) ** 2;
      if (scaleSquared <= 0) continue;
      const scale = Math.sqrt(scaleSquared) * bodyScale;
      ellipses.push({ x: x * bodyScale, y: y * bodyScale, rx: rx * scale, ry: ry * scale });
    }
    return ellipses;
  }

  // Transform rays into the body's local coordinate frame. Intersections
  // behind the closest surface are occluded, just as in a single-return scan.
  function scan(sensor, shapes, angle, x, y) {
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const ox = (sensor.x - x) * cos + (sensor.y - y) * sin;
    const oy = (sensor.y - y) * cos - (sensor.x - x) * sin;
    const points = [];
    for (let i = 0; i < rays; i++) {
      const bearing = i * 2 * Math.PI / rays;
      const dx = Math.cos(bearing - angle);
      const dy = Math.sin(bearing - angle);
      let nearest = Infinity;
      for (const shape of shapes) {
        const x = (ox - shape.x) / shape.rx;
        const y = (oy - shape.y) / shape.ry;
        const vx = dx / shape.rx;
        const vy = dy / shape.ry;
        const a = vx * vx + vy * vy;
        const b = x * vx + y * vy;
        const c = x * x + y * y - 1;
        const discriminant = b * b - a * c;
        if (discriminant < 0) continue;
        const distance = (-b - Math.sqrt(discriminant)) / a;
        if (distance > 0) nearest = Math.min(nearest, distance);
      }
      if (Number.isFinite(nearest)) {
        points.push({
          x: sensor.x + nearest * Math.cos(bearing),
          y: sensor.y + nearest * Math.sin(bearing),
          ray: i
        });
      }
    }
    return points;
  }

  function diameter(points) {
    let squared = 0;
    for (let i = 0; i < points.length; i++) {
      for (let j = 0; j < i; j++) {
        const dx = points[i].x - points[j].x;
        const dy = points[i].y - points[j].y;
        squared = Math.max(squared, dx * dx + dy * dy);
      }
    }
    return Math.sqrt(squared);
  }

  function widestCluster(points, sensor) {
    if (!points.length) return { points: [], width: 0 };

    // Start after a break, including when a cluster straddles 359.5° and 0°.
    const breaks = points.map((point, i) => {
      const prev = points[(i + points.length - 1) % points.length];
      const rayGap = (point.ray - prev.ray + rays) % rays;
      return rayGap !== 1 || Math.hypot(point.x - prev.x, point.y - prev.y) > 4;
    });
    const start = Math.max(0, breaks.indexOf(true));
    const clusters = [[]];
    for (let offset = 0; offset < points.length; offset++) {
      const i = (start + offset) % points.length;
      if (offset > 0 && breaks[i]) clusters.push([]);
      clusters.at(-1).push(points[i]);
    }

    let widest = { points: clusters[0], width: 0 };
    for (const cluster of clusters) {
      const mid = cluster[Math.floor(cluster.length / 2)];
      const direction = Math.atan2(mid.y - sensor.y, mid.x - sensor.x);
      // Project onto the axis across the view, perpendicular to the middle ray.
      let min = Infinity;
      let max = -Infinity;
      for (const point of cluster) {
        const lateral = -point.x * Math.sin(direction) + point.y * Math.cos(direction);
        min = Math.min(min, lateral);
        max = Math.max(max, lateral);
      }
      const width = max - min;
      if (width > widest.width) widest = { points: cluster, width };
    }
    return widest;
  }

  const totalWidth = views => views.reduce((sum, view) => sum + view.cluster.width, 0);

  function measure({ scene, height, angle, dual, sensorCount = dual ? 2 : 1, x = 0, y = 0, bodyScale = 1 }) {
    const shapes = section(scene, height, bodyScale);
    const radians = angle * Math.PI / 180;
    const views = sensors.slice(0, sensorCount).map(sensor => {
      const points = scan(sensor, shapes, radians, x, y);
      const cluster = widestCluster(points, sensor);
      return { sensor, points, span: diameter(points), cluster };
    });
    const separateSpan = Math.max(...views.map(view => view.span));
    // All sensors already report points in the same room coordinates.
    const span = views.length > 1 ? diameter(views.flatMap(view => view.points)) : separateSpan;
    const width = Math.max(...views.map(view => view.cluster.width));
    const widthSum = totalWidth(views);
    return { views, shapes, radians, span, separateSpan, width, widthSum, x, y };
  }

  function standingReference(height) {
    const { views, widthSum } = measure({ scene: 'standing', height, angle: 0, sensorCount: 4 });
    return { single: views[0].cluster.width, dual: totalWidth(views.slice(0, 2)), four: widthSum };
  }

  function inside(limits, x, y) {
    return x >= limits.minX && x <= limits.maxX && y >= limits.minY && y <= limits.maxY;
  }

  function roomSweep({
    height, angle, threshold, baselineThreshold = threshold, bodyScale = 1,
    metric = 'span', sensorCount = 2, baselineCount = 1, sampleEdges = false
  }) {
    const limits = positionLimits('lying', angle, bodyScale);
    const exceeds = (value, limit) => metric === 'span' ? value >= limit : value > limit;
    const evenlySpaced = (min, max, count) => Array.from({ length: count }, (_, i) =>
      Math.round(min + (max - min) * i / (count - 1)));
    const xs = sampleEdges ? evenlySpaced(limits.minX, limits.maxX, 7) : [-150, -100, -50, 0, 50, 100, 150];
    const ys = sampleEdges ? evenlySpaced(limits.minY, limits.maxY, 5) : [-100, -50, 0, 50, 100];
    const cells = [];
    for (const y of ys) {
      for (const x of xs) {
        let status = 'outside';
        if (inside(limits, x, y)) {
          const sample = { scene: 'lying', height, angle, x, y, bodyScale };
          const baseline = measure({ ...sample, sensorCount: baselineCount })[metric];
          const expanded = measure({ ...sample, sensorCount })[metric];
          const baselineDetects = exceeds(baseline, baselineThreshold);
          const expandedDetects = exceeds(expanded, threshold);
          if (baselineDetects) status = expandedDetects ? 'detected' : 'baselineOnly';
          else status = expandedDetects ? 'recovered' : 'missed';
        }
        cells.push({ x, y, status });
      }
    }
    return cells;
  }

  const trialCount = 400;
  const referenceSpanThreshold = 65;

  function runTrials({
    height, threshold, metric = 'width', dual = true, sensorCount = dual ? 2 : 1, count = trialCount, seed = 20261217
  }) {
    // A fixed seed lets each height/threshold use the same set of poses.
    let state = seed >>> 0;
    function integer(min, max) {
      state = (Math.imul(1664525, state) + 1013904223) >>> 0;
      return min + Math.floor((state / 2 ** 32) * (max - min + 1));
    }

    let example = null;
    const rows = [];
    for (const scene of ['lying', 'standing', 'kneeling', 'sitting', 'wideStanding']) {
      const expected = shouldWarn(scene);
      let spanErrors = 0;
      let widthErrors = 0;
      for (let trial = 0; trial < count; trial++) {
        const angle = integer(0, 359);
        const bodyScale = integer(80, 120) / 100;
        const { minX, maxX, minY, maxY } = positionLimits(scene, angle, bodyScale);
        const x = integer(minX, maxX);
        const y = integer(minY, maxY);
        const sample = { scene, angle, bodyScale, x, y, height, threshold, sensorCount };
        const result = measure(sample);
        if ((result.span >= referenceSpanThreshold) !== expected) spanErrors++;
        if ((result[metric] > threshold) !== expected) {
          widthErrors++;
          if (expected) example ??= sample;
        }
      }
      rows.push({ scene, count, spanErrors, widthErrors });
    }
    return { rows, example };
  }

  // One trial holds a single pose continuously from t=0.
  function phase(width, threshold, seconds, cancelled = false) {
    if (width <= threshold) return 'clear';
    if (cancelled) return 'cancelled';
    if (seconds >= 70) return 'alert';
    if (seconds >= 60) return 'warning';
    return 'watch';
  }
  return { scenes, shouldWarn, widthThreshold, measure, standingReference, phase, diameter, positionLimits, inside, roomSweep, runTrials, trialCount, referenceSpanThreshold };
})();

if (typeof module !== 'undefined') module.exports = LowScan;
