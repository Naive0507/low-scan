const get = id => document.getElementById(id);
const canvas = document.querySelector('canvas');
const ctx = canvas.getContext('2d');
const colors = ['#53f6cc', '#ffbf63', '#91c7ff', '#f4aafd'];
const speeds = [1, 5, 10];
let scene = 'standing';
let speed = 1;
let seconds = 0;
let running = false;
let cancelled = false;
let previousTime;
let measurement;
let settings;
let frame;

function line(x1, y1, x2, y2, color, width) {
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
}

function dot(x, y, radius, color) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, 2 * Math.PI);
  ctx.fill();
}

function draw({ views, shapes, radians, x, y }) {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.translate(800, 560);
  ctx.scale(3.6, 3.6);
  for (let x = -200; x <= 200; x += 25) line(x, -145, x, 145, '#23364c', .5);
  for (let y = -125; y <= 125; y += 25) line(-200, y, 200, y, '#23364c', .5);
  ctx.strokeStyle = '#4c6483';
  ctx.lineWidth = 1;
  ctx.strokeRect(-200, -145, 400, 290);

  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(radians);
  ctx.fillStyle = '#657d9a';
  for (const part of shapes) {
    ctx.beginPath();
    ctx.ellipse(part.x, part.y, part.rx, part.ry, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
  views.forEach(({ sensor, points, cluster }, i) => {
    const color = colors[i];
    for (const [index, point] of points.entries()) {
      if (index % 3 === 0) line(sensor.x, sensor.y, point.x, point.y, color + '42', .48);
      dot(point.x, point.y, 1.5, color);
    }
    for (const [index, point] of cluster.points.entries()) {
      if (index === 0) continue;
      const previous = cluster.points[index - 1];
      line(previous.x, previous.y, point.x, point.y, color, 1.8);
    }
    dot(sensor.x, sensor.y, 7, color + '40');
    dot(sensor.x, sensor.y, 3.5, color);
    ctx.fillStyle = color;
    ctx.font = 'bold 10px sans-serif';
    ctx.fillText(sensor.id, sensor.x + 10, sensor.y + 3);
  });
}

function options() {
  const height = Number(get('height').value);
  const multiplier = Number(get('widthMultiplier').value);
  const sensorCount = Number(get('sensorCount').value);
  const references = LowScan.standingReference(height);
  const reference = sensorCount === 4 ? references.four : sensorCount === 2 ? references.dual : references.single;
  const dualThreshold = LowScan.widthThreshold(references.dual, multiplier);
  const fourThreshold = LowScan.widthThreshold(references.four, multiplier);
  return {
    scene, angle: Number(get('angle').value), height,
    multiplier, sensorCount, reference,
    dualThreshold, fourThreshold, threshold: LowScan.widthThreshold(reference, multiplier),
    x: Number(get('x').value), y: Number(get('y').value), bodyScale: Number(get('size').value) / 100
  };
}

function compare(config) {
  get('rows').replaceChildren();
  const cases = [
    ['standing', 0], ['wideStanding', 90], ['kneeling', 0], ['sitting', 0],
    ['lying', 0], ['lying', 45], ['lying', 90]
  ];
  for (const [pose, angle] of cases) {
    const row = document.createElement('button');
    row.className = 'row';
    const label = LowScan.scenes[pose] + ' · ' + angle + '°';
    if (!LowScan.inside(LowScan.positionLimits(pose, angle, config.bodyScale), config.x, config.y)) {
      row.disabled = true;
      row.textContent = label + '　超出放置范围';
      get('rows').append(row);
      continue;
    }
    const { widthSum: width } = LowScan.measure({ ...config, scene: pose, angle });
    const positive = width > config.threshold;
    const expected = LowScan.shouldWarn(pose);
    const result = positive ? (expected ? '预警' : '误报') : (expected ? '漏报' : '正常');
    const style = positive ? 'issue' : expected ? 'miss' : '';
    const scale = config.sensorCount * 70;
    row.innerHTML = `<span>${label}</span>
      <span class="track"><i style="width:${Math.min(100, 100 * width / scale)}%"></i>
      <b style="left:${100 * config.threshold / scale}%"></b></span>
      <span>${width.toFixed(1)} cm</span><span class="${style}">${result}</span>`;
    row.onclick = () => {
      choose(pose, angle);
      canvas.scrollIntoView({ block: 'center' });
    };
    get('rows').append(row);
  }
}

function choose(pose, angle) {
  scene = pose;
  get('angle').value = angle;
  refresh();
}

const cellLabels = {
  detected: ['✓', '两台和四台均检出'], recovered: ['＋', '仅四台检出'],
  baselineOnly: ['△', '仅两台检出'], missed: ['×', '两种布置均漏报'], outside: ['—', '超出放置范围']
};
let lastMapKey;
function updateMap(config) {
  const key = [config.height, config.angle, config.multiplier, config.bodyScale].join('/');
  const grid = get('map');
  if (key !== lastMapKey) {
    lastMapKey = key;
    grid.replaceChildren();
    const cells = LowScan.roomSweep({
      ...config, threshold: config.fourThreshold, baselineThreshold: config.dualThreshold,
      metric: 'widthSum', sensorCount: 4, baselineCount: 2, sampleEdges: true
    });
    for (const { x, y, status } of cells) {
      const button = document.createElement('button');
      button.dataset.position = [x, y].join(',');
      button.className = status;
      button.disabled = status === 'outside';
      button.textContent = cellLabels[status][0];
      button.title = '(' + x + ', ' + y + ') cm · ' + cellLabels[status][1];
      button.setAttribute('aria-label', button.title);
      button.onclick = () => {
        scene = 'lying';
        refresh(x, y);
        canvas.scrollIntoView({ block: 'center' });
      };
      grid.append(button);
    }
    const valid = cells.filter(c => c.status !== 'outside').length;
    const missed = cells.filter(c => c.status === 'missed').length;
    const recovered = cells.filter(c => c.status === 'recovered').length;
    const baselineOnly = cells.filter(c => c.status === 'baselineOnly').length;
    get('mapStats').textContent = valid + ' 个有效位置 · 两台漏报 ' + (missed + recovered) + ' 个 · 四台漏报 ' + (missed + baselineOnly) + ' 个';
  }
  for (const button of grid.children) {
    const selected = scene === 'lying' && button.dataset.position === [config.x, config.y].join(',');
    button.setAttribute('aria-current', String(selected));
  }
}

function refresh(x = Number(get('x').value), y = Number(get('y').value)) {
  running = false;
  seconds = 0;
  cancelled = false;
  const limits = LowScan.positionLimits(scene, Number(get('angle').value), Number(get('size').value) / 100);
  for (const [id, value, min, max] of [['x', x, limits.minX, limits.maxX], ['y', y, limits.minY, limits.maxY]]) {
    get(id).min = min;
    get(id).max = max;
    get(id).value = Math.max(min, Math.min(max, value));
    get(id + 'Val').value = get(id).value + ' cm';
  }
  get('sizeVal').value = get('size').value + '%';
  const config = settings = options();
  measurement = LowScan.measure(config);
  for (const button of get('poses').children) {
    button.setAttribute('aria-pressed', button.dataset.scene === scene);
  }
  get('angleVal').value = config.angle + '°';
  get('heightVal').value = config.height + ' cm';
  get('standingReference').value = config.reference.toFixed(2) + ' cm';
  get('thresholdVal').value = '阈值 ' + config.threshold.toFixed(2) + ' cm';
  get('mode').textContent = LowScan.scenes[scene] + ' · ' + config.angle + '° · 离地 ' + config.height + ' cm';
  for (const item of document.querySelectorAll('[data-sensor-count]')) {
    item.hidden = Number(item.dataset.sensorCount) > config.sensorCount;
  }
  get('widthLabel').textContent = config.sensorCount > 1 ? '各台单段宽度之和' : '最宽的一段回波';
  get('width').textContent = measurement.widthSum.toFixed(2) + ' cm';
  get('comparison').textContent = measurement.widthSum > config.threshold ? '超过阈值' : '未超过阈值';
  get('spanReference').textContent = '整体跨度（对照） ' + measurement.span.toFixed(1) + ' cm';
  get('breakdown').textContent = measurement.views.map(v =>
    v.sensor.id + ' ' + v.cluster.width.toFixed(4) + ' cm').join('  /  ');
  draw(measurement);
  compare(config);
  updateMap(config);
  showTime();
}

function showTime() {
  const phase = LowScan.phase(measurement.widthSum, settings.threshold, seconds, cancelled);
  const messages = {
    clear: ['未达阈值', '当前轮廓不会触发预警。'],
    watch: ['观察中', '保持当前姿态，距预警还有 ' + Math.ceil(60 - seconds) + ' 秒。'],
    warning: ['请确认安全', '低位轮廓已持续 60 秒，' + Math.ceil(70 - seconds) + ' 秒后模拟报警。'],
    alert: ['已模拟报警', '观察 60 秒，预警 10 秒，期间无人取消。'],
    cancelled: ['已取消预警', '本轮已结束，可以重新模拟。']
  };
  const [title, reason] = messages[phase];
  if (get('state').textContent !== title) get('state').textContent = title;
  get('state').dataset.phase = phase;
  get('reason').textContent = reason;
  get('time').value = seconds;
  get('timeVal').value = seconds.toFixed(1) + ' / 70 s';
  get('play').textContent = running ? '暂停' :
    cancelled || seconds >= 70 ? '重新模拟' : seconds > 0 ? '继续模拟' : '开始模拟';
  get('cancel').disabled = phase !== 'warning';
}

function tick(now) {
  if (!running) return;
  seconds = Math.min(70, seconds + Math.max(0, now - previousTime) * speed / 1000);
  previousTime = now;
  running = seconds < 70;
  showTime();
  if (running) frame = requestAnimationFrame(tick);
}

function seek(value) {
  running = false;
  cancelled = false;
  seconds = value;
  showTime();
}

get('play').onclick = () => {
  if (seconds >= 70 || cancelled) seek(0);
  running = !running;
  if (running) {
    cancelAnimationFrame(frame);
    previousTime = performance.now();
    frame = requestAnimationFrame(tick);
  }
  showTime();
};
get('cancel').onclick = () => {
  running = false;
  cancelled = true;
  showTime();
};
get('time').oninput = event => seek(Number(event.target.value));
get('jump').onclick = () => seek(60);
get('speed').onclick = () => {
  speed = speeds[(speeds.indexOf(speed) + 1) % speeds.length];
  get('speed').textContent = speed + '×';
};
let replaySample;
get('runTrials').onclick = () => {
  const { height, dualThreshold, fourThreshold, multiplier } = settings;
  const shared = { height, metric: 'widthSum' };
  const two = LowScan.runTrials({ ...shared, threshold: dualThreshold, sensorCount: 2 });
  const four = LowScan.runTrials({ ...shared, threshold: fourThreshold, sensorCount: 4 });
  const format = (errors, count) => errors + ' / ' + count + ' (' + (100 * errors / count).toFixed(1) + '%)';
  get('trialRows').replaceChildren();
  for (const [i, { scene, count, widthErrors }] of two.rows.entries()) {
    const row = get('trialRows').insertRow();
    const name = document.createElement('th');
    name.scope = 'row';
    name.textContent = LowScan.scenes[scene];
    row.append(name);
    row.insertCell().textContent = LowScan.shouldWarn(scene) ? '漏报' : '误报';
    row.insertCell().textContent = format(widthErrors, count);
    row.insertCell().textContent = format(four.rows[i].widthErrors, count);
  }
  get('trialSettings').textContent = (two.rows.length * LowScan.trialCount) + ' 个相同样本 · 离地 ' + height +
    ' cm · ' + multiplier + ' 倍 · 两台阈值 ' + dualThreshold.toFixed(2) + ' cm · 四台阈值 ' + fourThreshold.toFixed(2) + ' cm';
  get('trialTable').hidden = false;
  const example = four.example ?? two.example;
  replaySample = example && { ...example, multiplier };
  get('replayTrial').hidden = !replaySample;
  if (replaySample) {
    get('replayTrial').textContent = '回放' + (replaySample.sensorCount === 4 ? '四台' : '两台') +
      '漏报 · ' + LowScan.scenes[replaySample.scene];
  }
};
get('replayTrial').onclick = () => {
  if (!replaySample) return;
  const { angle, bodyScale, x, y, height, multiplier, sensorCount } = replaySample;
  scene = replaySample.scene;
  get('angle').value = angle;
  get('size').value = Math.round(bodyScale * 100);
  get('height').value = height;
  get('widthMultiplier').value = multiplier;
  get('sensorCount').value = sensorCount;
  refresh(x, y);
  canvas.scrollIntoView({ block: 'center' });
};
get('reset').onclick = () => {
  for (const id of ['angle', 'height', 'size', 'x', 'y']) get(id).value = get(id).defaultValue;
  get('widthMultiplier').value = get('widthMultiplier').querySelector('[selected]').value;
  get('sensorCount').value = get('sensorCount').querySelector('[selected]').value;
  speed = 1;
  replaySample = null;
  get('trialSettings').textContent = '';
  get('trialTable').hidden = true;
  get('replayTrial').hidden = true;
  get('speed').textContent = '1×';
  choose('standing', 0);
};
for (const [key, name] of Object.entries(LowScan.scenes)) {
  const button = document.createElement('button');
  button.textContent = name;
  button.dataset.scene = key;
  button.onclick = () => choose(key, get('angle').value);
  get('poses').append(button);
}
for (const button of document.querySelectorAll('[data-angle]')) {
  button.onclick = () => choose(scene, button.dataset.angle);
}
for (const id of ['angle', 'height', 'widthMultiplier', 'sensorCount', 'x', 'y', 'size']) get(id).oninput = () => refresh();
refresh();
