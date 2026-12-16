// Centimetres, top view. Each body part is an ellipsoid (centre + three radii).
const LowScan = (() => {
  const sensors = [{ x: 0, y: 137 }, { x: -192, y: 0 }];
  const scenes = {
    standing: '站立',
    kneeling: '跪地',
    sitting: '坐地',
    lying: '躺地',
    bag: '大包',
    empty: '空房间'
  };
  const mirror = (part) => [part, part.map((n, i) => i === 1 ? -n : n)];
  const bodies = {
    standing: [
      ...mirror([4, 14, 5, 13, 5, 5]),
      ...mirror([0, 14, 26, 6, 6, 24])
    ],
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
    bag: [[0, 0, 20, 42, 23, 20]],
    empty: []
  };

  function section(scene, height) {
    const ellipses = [];
    for (const [x, y, z, rx, ry, rz] of bodies[scene]) {
      const scaleSquared = 1 - ((height - z) / rz) ** 2;
      if (scaleSquared <= 0) continue;
      const scale = Math.sqrt(scaleSquared);
      ellipses.push({ x, y, rx: rx * scale, ry: ry * scale });
    }
    return ellipses;
  }

  // Transform rays into the body's local coordinate frame. Intersections
  // behind the closest surface are occluded, just as in a single-return scan.
  function scan(sensor, shapes, angle) {
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const ox = sensor.x * cos + sensor.y * sin;
    const oy = sensor.y * cos - sensor.x * sin;
    const points = [];
    for (let i = 0; i < 720; i++) {
      const bearing = i * Math.PI / 360;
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
          y: sensor.y + nearest * Math.sin(bearing)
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

  function measure({ scene, height, angle, dual }) {
    const shapes = section(scene, height);
    const radians = angle * Math.PI / 180;
    const views = sensors.slice(0, dual ? 2 : 1).map(sensor => {
      const points = scan(sensor, shapes, radians);
      return { sensor, points, span: diameter(points) };
    });
    const span = Math.max(...views.map(view => view.span));
    return { views, shapes, radians, span };
  }

  // One trial holds a single pose continuously from t=0.
  function phase(span, threshold, seconds, cancelled = false) {
    if (span < threshold) return 'clear';
    if (cancelled) return 'cancelled';
    if (seconds >= 70) return 'alert';
    if (seconds >= 60) return 'warning';
    return 'watch';
  }
  return { scenes, measure, phase, diameter };
})();

if (typeof module !== 'undefined') module.exports = LowScan;
