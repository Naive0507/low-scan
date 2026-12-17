const get = id => document.getElementById(id);
const canvas = document.querySelector('canvas');
const ctx = canvas.getContext('2d');
const colors = ['#53f6cc', '#ffbf63'];
const speeds = [1, 5, 10];
let scene = 'lying';
let speed = 1;
let seconds = 0;
let running = false;
let cancelled = false;
let previousTime;
let measurement;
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
  views.forEach(({ sensor, points }, i) => {
    const color = colors[i];
    for (const [index, point] of points.entries()) {
      if (index % 3 === 0) line(sensor.x, sensor.y, point.x, point.y, color + '42', .48);
      dot(point.x, point.y, 1.5, color);
    }
    dot(sensor.x, sensor.y, 7, color + '40');
    dot(sensor.x, sensor.y, 3.5, color);
    ctx.fillStyle = color;
    ctx.font = 'bold 10px sans-serif';
    ctx.fillText(i ? 'B' : 'A', sensor.x + 10, sensor.y + 3);
  });
}

function options() {
  return {
    scene, angle: Number(get('angle').value), height: Number(get('height').value),
    threshold: Number(get('threshold').value), dual: get('dual').checked,
    x: Number(get('x').value), y: Number(get('y').value), bodyScale: Number(get('size').value) / 100
  };
}

function compare(config) {
  get('rows').replaceChildren();
  const cases = [
    ['standing', 0], ['kneeling', 0], ['sitting', 0],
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
    const { span } = LowScan.measure({ ...config, scene: pose, angle });
    const positive = span >= config.threshold;
    const expected = LowScan.shouldWarn(pose);
    const result = positive ? (expected ? '预警' : '误报') : (expected ? '漏报' : '正常');
    const style = positive ? 'issue' : expected ? 'miss' : '';
    row.innerHTML = `<span>${label}</span>
      <span class="track"><i style="width:${Math.min(100, span / 2)}%"></i>
      <b style="left:${config.threshold / 2}%"></b></span>
      <span>${span.toFixed(1)} cm</span><span class="${style}">${result}</span>`;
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
  detected: ['✓', '单雷达检出'], recovered: ['＋', '合并回波后检出'],
  missed: ['×', '合并后仍漏报'], outside: ['—', '超出放置范围']
};
let lastMapKey;
function updateMap(config) {
  const key = [config.height, config.angle, config.threshold, config.bodyScale].join('/');
  const grid = get('map');
  if (key !== lastMapKey) {
    lastMapKey = key;
    grid.replaceChildren();
    const cells = LowScan.roomSweep(config);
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
    get('mapStats').textContent = valid + ' 个有效位置 · A 漏报 ' + (missed + recovered) + ' 个 · 合并后漏报 ' + missed + ' 个';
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
  const config = options();
  measurement = LowScan.measure(config);
  for (const button of get('poses').children) {
    button.setAttribute('aria-pressed', button.dataset.scene === scene);
  }
  get('angleVal').value = config.angle + '°';
  get('heightVal').value = config.height + ' cm';
  get('thresholdVal').value = config.threshold + ' cm';
  get('mode').textContent = LowScan.scenes[scene] + ' · ' + config.angle + '° · 离地 ' + config.height + ' cm';
  get('second').hidden = !config.dual;
  get('spanLabel').textContent = config.dual ? '合并跨度' : '可见跨度';
  get('span').textContent = measurement.span.toFixed(1) + ' cm';
  get('comparison').textContent = measurement.span >= config.threshold ? '达到阈值' : '低于阈值';
  get('breakdown').textContent = measurement.views.map((v, i) =>
    (i ? 'B ' : 'A ') + v.span.toFixed(1) + ' cm').join('  /  ');
  draw(measurement);
  compare(config);
  updateMap(config);
  showTime();
}

function showTime() {
  const phase = LowScan.phase(measurement.span, options().threshold, seconds, cancelled);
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
  const { height, threshold } = options();
  const { rows, example, recoveredExample } = LowScan.runTrials({ height, threshold });
  const format = (errors, count) => errors + ' / ' + count + ' (' + (100 * errors / count).toFixed(1) + '%)';
  get('trialRows').replaceChildren();
  for (const { scene, count, singleErrors, separateErrors, dualErrors } of rows) {
    const row = get('trialRows').insertRow();
    const name = document.createElement('th');
    name.scope = 'row';
    name.textContent = LowScan.scenes[scene];
    row.append(name);
    row.insertCell().textContent = LowScan.shouldWarn(scene) ? '漏报' : '误报';
    row.insertCell().textContent = format(singleErrors, count);
    row.insertCell().textContent = format(separateErrors, count);
    row.insertCell().textContent = format(dualErrors, count);
  }
  get('trialSettings').textContent = '共 ' + (rows.length * LowScan.trialCount) + ' 次模拟 · 高度 ' + height + ' cm · 阈值 ' + threshold + ' cm';
  get('trialTable').hidden = false;
  replaySample = example?.dual ? example : recoveredExample ?? example;
  get('replayTrial').hidden = !replaySample;
  if (replaySample) {
    const outcome = replaySample === recoveredExample ? '合并补检' : replaySample.dual ? '双雷达漏报' : '单雷达漏报';
    get('replayTrial').textContent = '回放' + outcome + ' · ' + LowScan.scenes[replaySample.scene];
  }
};
get('replayTrial').onclick = () => {
  if (!replaySample) return;
  const { angle, bodyScale, x, y, height, threshold, dual } = replaySample;
  scene = replaySample.scene;
  get('angle').value = angle;
  get('size').value = Math.round(bodyScale * 100);
  get('height').value = height;
  get('threshold').value = threshold;
  get('dual').checked = dual;
  refresh(x, y);
  canvas.scrollIntoView({ block: 'center' });
};
get('reset').onclick = () => {
  for (const id of ['angle', 'height', 'threshold', 'size', 'x', 'y']) get(id).value = get(id).defaultValue;
  get('dual').checked = get('dual').defaultChecked;
  speed = 1;
  replaySample = null;
  get('trialSettings').textContent = '';
  get('trialTable').hidden = true;
  get('replayTrial').hidden = true;
  get('speed').textContent = '1×';
  choose('lying', 0);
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
for (const id of ['angle', 'height', 'threshold', 'dual', 'x', 'y', 'size']) get(id).oninput = () => refresh();
refresh();
