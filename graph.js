/*
 * SEMESTER:        EECS 581 Fall 2026
 * PROJECT:         Project 3 - Calculator
 * FILE:            graph.js
 *
 * DESCRIPTION:     Implements interactive 2D graphing of single-variable expressions with input validation, panning, zooming, and view reset.
 * INPUT:           Single-variable expressions in x; plot, pan, zoom, and reset actions.
 * OUTPUT:          A 2D graph rendered on a canvas, view-scale information, and input-validation messages.
 * 
 * SOURCES:         TBD
 * 
 * AUTHOR:          Joshua Fakunmoju
 * CREATION DATE:   11/12/2026
 */


/* Requirements 06, 19, 22, 24: plotting, per-graph customization, saved views, comparison. */
(function () {
  'use strict';

  const $ = id => document.getElementById(id);
  const form = $('graphForm');
  const input = $('graphExpr');
  const canvas = $('graphCanvas');
  const status = $('graphStatus');
  const viewLabel = $('graphView');
  const toggle = $('graphToggle');
  const panel = $('graphPanel');
  const modeSelect = $('modeSelect');
  const historyList = $('graphHistoryList');
  const historyEmpty = $('graphHistoryEmpty');
  const compareModeSelect = $('graphCompareMode');
  const compareStatus = $('graphCompareStatus');
  const compareView = $('graphCompareView');
  const title = $('graphTitle');
  const rangeStatus = $('graphRangeStatus');
  const controls = {
    label: $('graphLabel'),
    color: $('graphColor'),
    grid: $('graphGrid'),
    tickLabels: $('graphTickLabels'),
    xMin: $('graphXMin'),
    xMax: $('graphXMax'),
    yMin: $('graphYMin'),
    yMax: $('graphYMax')
  };
  if (!form || !input || !canvas || !canvas.getContext || !toggle || !panel || !modeSelect || !historyList || !compareView) return;

  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const STORAGE_KEY = 'calculator-graph-history-v1';
  const MAX_COMPARE = 4;
  const MAX_COORDINATE = 1e12;
  const MIN_SPAN = 1e-9;
  const COLOR_KEYS = ['teal', 'blue', 'orange', 'purple', 'rose'];
  const COLOR_TOKENS = {
    teal: '--graph-teal', blue: '--graph-blue', orange: '--graph-orange',
    purple: '--graph-purple', rose: '--graph-rose'
  };
  let store = { version: 1, graphs: [], activeId: null, selectedIds: [], compareMode: 'separate' };
  let activeGraph = null;
  let curve = null;
  let currentExpression = input.value.trim() || 'x^2';
  let viewBounds = null;
  let dragging = null;
  let saveTimer = 0;

  class GraphSyntaxError extends Error {}

  function tokenize(source) {
    const tokens = [];
    let i = 0;
    while (i < source.length) {
      const rest = source.slice(i);
      if (/^\s+/.test(rest)) { i += /^\s+/.exec(rest)[0].length; continue; }
      let match = /^(?:\d+\.?\d*|\.\d+)/.exec(rest);
      if (match) {
        tokens.push({ type: 'number', value: Number(match[0]), at: i });
        i += match[0].length;
      } else if (source[i] === 'π') {
        tokens.push({ type: 'name', value: 'pi', at: i++ });
      } else if ((match = /^[A-Za-z_]+/.exec(rest))) {
        tokens.push({ type: 'name', value: match[0].toLowerCase(), at: i });
        i += match[0].length;
      } else if (source.slice(i, i + 2) === '**') {
        tokens.push({ type: 'op', value: '^', at: i });
        i += 2;
      } else if ('+-−×*/÷^()'.includes(source[i])) {
        const c = source[i++];
        tokens.push({ type: c === '(' || c === ')' ? 'paren' : 'op', value: ({ '−': '-', '×': '*', '÷': '/' })[c] || c, at: i - 1 });
      } else {
        throw new GraphSyntaxError(`Unsupported character “${source[i]}” at column ${i + 1}.`);
      }
      if (tokens.length > 256) throw new GraphSyntaxError('This function is too long to plot.');
    }
    tokens.push({ type: 'end', value: '', at: source.length });
    return tokens;
  }

  function parse(source) {
    const cleaned = source.trim().replace(/^y\s*=\s*/i, '');
    if (!cleaned) throw new GraphSyntaxError('Enter a function of x, such as x^2 or sin(x).');
    const tokens = tokenize(cleaned);
    let index = 0;
    let depth = 0;
    const peek = () => tokens[index];
    const take = () => tokens[index++];
    const isOp = (...ops) => peek().type === 'op' && ops.includes(peek().value);
    const startsAtom = () => peek().type === 'number' || peek().type === 'name' || (peek().type === 'paren' && peek().value === '(');

    function expression() {
      let node = term();
      while (isOp('+', '-')) {
        const op = take().value;
        node = { type: 'binary', op, left: node, right: term() };
      }
      return node;
    }
    function term() {
      let node = unary();
      while (true) {
        if (isOp('*', '/')) {
          const op = take().value;
          node = { type: 'binary', op, left: node, right: unary() };
        } else if (startsAtom()) {
          node = { type: 'binary', op: '*', left: node, right: unary() };
        } else return node;
      }
    }
    function unary() {
      if (isOp('-')) { take(); return { type: 'negate', value: unary() }; }
      if (isOp('+')) { take(); return unary(); }
      return power();
    }
    function power() {
      const base = atom();
      if (isOp('^')) { take(); return { type: 'binary', op: '^', left: base, right: unary() }; }
      return base;
    }
    function atom() {
      const token = take();
      if (token.type === 'number') return { type: 'number', value: token.value };
      if (token.type === 'name') {
        if (token.value === 'x') return { type: 'x' };
        if (token.value === 'pi') return { type: 'number', value: Math.PI };
        if (token.value === 'e') return { type: 'number', value: Math.E };
        if (/^(sin|cos|tan|asin|acos|atan|sqrt|ln|log|exp|abs)$/.test(token.value)) {
          if (peek().type !== 'paren' || peek().value !== '(') {
            throw new GraphSyntaxError(`“${token.value}” needs parentheses, e.g. ${token.value}(x).`);
          }
          take();
          if (++depth > 64) throw new GraphSyntaxError('The function is nested too deeply.');
          const argument = expression();
          depth--;
          if (peek().type !== 'paren' || peek().value !== ')') throw new GraphSyntaxError('A closing “)” is missing.');
          take();
          return { type: 'call', name: token.value, argument };
        }
        throw new GraphSyntaxError(`Unknown name “${token.value}”. Use x, pi, e, or a calculator function.`);
      }
      if (token.type === 'paren' && token.value === '(') {
        if (++depth > 64) throw new GraphSyntaxError('The function is nested too deeply.');
        const inside = expression();
        depth--;
        if (peek().type !== 'paren' || peek().value !== ')') throw new GraphSyntaxError('A closing “)” is missing.');
        take();
        return inside;
      }
      if (token.type === 'end') throw new GraphSyntaxError('The function ends early; add a value or closing parenthesis.');
      throw new GraphSyntaxError(`Unexpected “${token.value}” at column ${token.at + 1}.`);
    }

    const tree = expression();
    if (peek().type !== 'end') throw new GraphSyntaxError(`Unexpected “${peek().value}” at column ${peek().at + 1}.`);
    return { tree, expression: cleaned };
  }

  function evaluate(node, x, degrees) {
    switch (node.type) {
      case 'number': return node.value;
      case 'x': return x;
      case 'negate': return -evaluate(node.value, x, degrees);
      case 'binary': {
        const a = evaluate(node.left, x, degrees);
        const b = evaluate(node.right, x, degrees);
        if (node.op === '+') return a + b;
        if (node.op === '-') return a - b;
        if (node.op === '*') return a * b;
        if (node.op === '/') return a / b;
        return Math.pow(a, b);
      }
      case 'call': {
        const value = evaluate(node.argument, x, degrees);
        const radians = degrees ? value * Math.PI / 180 : value;
        switch (node.name) {
          case 'sin': return Math.sin(radians);
          case 'cos': return Math.cos(radians);
          case 'tan': return Math.tan(radians);
          case 'asin': return (degrees ? 180 / Math.PI : 1) * Math.asin(value);
          case 'acos': return (degrees ? 180 / Math.PI : 1) * Math.acos(value);
          case 'atan': return (degrees ? 180 / Math.PI : 1) * Math.atan(value);
          case 'sqrt': return Math.sqrt(value);
          case 'ln': return Math.log(value);
          case 'log': return Math.log10(value);
          case 'exp': return Math.exp(value);
          case 'abs': return Math.abs(value);
        }
      }
    }
    return NaN;
  }

  function isValidBounds(bounds) {
    if (!bounds) return false;
    const values = [bounds.xMin, bounds.xMax, bounds.yMin, bounds.yMax];
    if (!values.every(Number.isFinite) || values.some(value => Math.abs(value) > MAX_COORDINATE)) return false;
    return bounds.xMin < bounds.xMax && bounds.yMin < bounds.yMax &&
      bounds.xMax - bounds.xMin >= MIN_SPAN && bounds.yMax - bounds.yMin >= MIN_SPAN;
  }
  function copyBounds(bounds) {
    return bounds ? { xMin: bounds.xMin, xMax: bounds.xMax, yMin: bounds.yMin, yMax: bounds.yMax } : null;
  }
  function defaultBounds(width, height) {
    width = Math.max(1, width || 364);
    height = Math.max(1, height || 280);
    const unitsPerPixel = 1 / 40;
    return { xMin: -width * unitsPerPixel / 2, xMax: width * unitsPerPixel / 2,
      yMin: -height * unitsPerPixel / 2, yMax: height * unitsPerPixel / 2 };
  }
  function currentBounds() {
    if (isValidBounds(viewBounds)) return copyBounds(viewBounds);
    if (activeGraph && isValidBounds(activeGraph.bounds)) return copyBounds(activeGraph.bounds);
    return defaultBounds(canvas.clientWidth, canvas.clientHeight);
  }
  function nextId() {
    return `graph-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  }
  function normalizeGraph(raw) {
    if (!raw || typeof raw !== 'object' || typeof raw.expression !== 'string') return null;
    const expression = raw.expression.trim();
    if (!expression || expression.length > 300) return null;
    try { parse(expression); } catch (_) { return null; }
    return {
      id: typeof raw.id === 'string' && raw.id.length < 100 ? raw.id : nextId(),
      expression,
      label: typeof raw.label === 'string' ? raw.label.slice(0, 80) : '',
      color: COLOR_KEYS.includes(raw.color) ? raw.color : 'teal',
      gridlines: raw.gridlines !== false,
      tickLabels: raw.tickLabels !== false,
      manualRange: raw.manualRange === true,
      bounds: isValidBounds(raw.bounds) ? copyBounds(raw.bounds) : null
    };
  }
  function loadState() {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (!saved) return;
      const parsed = JSON.parse(saved);
      if (!parsed || parsed.version !== 1 || !Array.isArray(parsed.graphs)) return;
      store.graphs = parsed.graphs.map(normalizeGraph).filter(Boolean);
      store.activeId = typeof parsed.activeId === 'string' ? parsed.activeId : null;
      store.selectedIds = Array.isArray(parsed.selectedIds) ? parsed.selectedIds.filter(id => typeof id === 'string') : [];
      store.compareMode = parsed.compareMode === 'overlay' ? 'overlay' : 'separate';
      store.selectedIds = [...new Set(store.selectedIds)].filter(id => store.graphs.some(graph => graph.id === id)).slice(0, MAX_COMPARE);
      activeGraph = store.graphs.find(graph => graph.id === store.activeId) || store.graphs[0] || null;
      if (activeGraph) {
        store.activeId = activeGraph.id;
        input.value = activeGraph.expression;
        currentExpression = activeGraph.expression;
        curve = parse(currentExpression).tree;
        viewBounds = copyBounds(activeGraph.bounds);
        syncSettingsFromGraph(activeGraph);
      }
    } catch (_) {
      setGraphStatus('Saved graph history could not be read; new plots can still be saved.', true);
    }
  }
  function writeState() {
    if (activeGraph && isValidBounds(viewBounds)) activeGraph.bounds = copyBounds(viewBounds);
    store.activeId = activeGraph ? activeGraph.id : null;
    const data = {
      version: 1,
      graphs: store.graphs,
      activeId: store.activeId,
      selectedIds: store.selectedIds,
      compareMode: store.compareMode
    };
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
      return true;
    } catch (_) {
      setGraphStatus('This browser could not save graph history. The current plot remains open.', true);
      return false;
    }
  }
  function persistSoon() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(writeState, 140);
  }
  function persistNow() {
    clearTimeout(saveTimer);
    return writeState();
  }

  function niceStep(target) {
    if (!Number.isFinite(target) || target <= 0) return 1;
    const power = Math.pow(10, Math.floor(Math.log10(target)));
    const fraction = target / power;
    return (fraction <= 1 ? 1 : fraction <= 2 ? 2 : fraction <= 5 ? 5 : 10) * power;
  }
  function formatNumber(value) {
    if (Math.abs(value) < 1e-9) return '0';
    if (Math.abs(value) >= 10000 || Math.abs(value) < 0.001) return value.toExponential(1).replace('e+', 'e');
    return Number(value.toPrecision(4)).toString();
  }
  function formatInputNumber(value) {
    if (!Number.isFinite(value)) return '';
    return Number(value.toPrecision(8)).toString();
  }
  function graphLabelFor(graph) {
    if (graph && graph.label && graph.label.trim()) return graph.label.trim();
    const expression = graph ? graph.expression : currentExpression;
    try { return `y = ${parse(expression).expression}`; }
    catch (_) { return `y = ${expression || 'x^2'}`; }
  }
  function colorValue(color) {
    const token = COLOR_TOKENS[COLOR_KEYS.includes(color) ? color : 'teal'];
    return getComputedStyle(document.documentElement).getPropertyValue(token).trim() || '#087f68';
  }
  function setGraphStatus(message, isError = false) {
    if (!status) return;
    status.textContent = message;
    status.className = isError ? 'graph-status error' : 'graph-status';
  }
  function setRangeStatus() {
    if (!rangeStatus) return;
    if (activeGraph && activeGraph.manualRange) {
      rangeStatus.textContent = 'Manual axis bounds active for this graph.';
    } else {
      rangeStatus.textContent = 'Automatic tick spacing uses 1–2–5 steps; saved bounds track pan and zoom.';
    }
    rangeStatus.className = 'graph-range-status';
  }
  function syncRangeInputs(bounds = currentBounds()) {
    if (!isValidBounds(bounds)) return;
    controls.xMin.value = formatInputNumber(bounds.xMin);
    controls.xMax.value = formatInputNumber(bounds.xMax);
    controls.yMin.value = formatInputNumber(bounds.yMin);
    controls.yMax.value = formatInputNumber(bounds.yMax);
  }
  function syncSettingsFromGraph(graph) {
    controls.label.value = graph ? graph.label : '';
    controls.color.value = graph && COLOR_KEYS.includes(graph.color) ? graph.color : 'teal';
    controls.grid.checked = !graph || graph.gridlines !== false;
    controls.tickLabels.checked = !graph || graph.tickLabels !== false;
    compareModeSelect.value = store.compareMode;
    setRangeStatus();
  }
  function updateTitle() {
    title.textContent = graphLabelFor(activeGraph);
    canvas.setAttribute('aria-label', `Graph of ${graphLabelFor(activeGraph)}`);
  }
  function updateViewLabel(bounds = currentBounds()) {
    viewLabel.textContent = `x ${formatNumber(bounds.xMin)}…${formatNumber(bounds.xMax)} · y ${formatNumber(bounds.yMin)}…${formatNumber(bounds.yMax)}`;
  }

  function drawCanvas(targetCanvas, graphs, explicitBounds, options = {}) {
    const targetContext = targetCanvas.getContext('2d');
    if (!targetContext) return;
    const rect = targetCanvas.getBoundingClientRect();
    const width = rect.width;
    const height = rect.height;
    if (!width || !height) return;
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    const pixelWidth = Math.round(width * ratio);
    const pixelHeight = Math.round(height * ratio);
    if (targetCanvas.width !== pixelWidth || targetCanvas.height !== pixelHeight) {
      targetCanvas.width = pixelWidth;
      targetCanvas.height = pixelHeight;
    }
    targetContext.setTransform(ratio, 0, 0, ratio, 0, 0);
    targetContext.clearRect(0, 0, width, height);

    const bounds = isValidBounds(explicitBounds) ? explicitBounds :
      (graphs[0] && isValidBounds(graphs[0].bounds) ? graphs[0].bounds : defaultBounds(width, height));
    const xSpan = bounds.xMax - bounds.xMin;
    const ySpan = bounds.yMax - bounds.yMin;
    const xScale = width / xSpan;
    const yScale = height / ySpan;
    const styles = getComputedStyle(document.documentElement);
    const line = styles.getPropertyValue('--line').trim() || '#cdd6d0';
    const ink = styles.getPropertyValue('--ink').trim() || '#17231f';
    const mute = styles.getPropertyValue('--mute').trim() || '#5d6b65';
    const grid = options.grid !== undefined ? options.grid : (!graphs.length || graphs.some(graph => graph.gridlines));
    const tickLabels = options.tickLabels !== undefined ? options.tickLabels : (!graphs.length || graphs.some(graph => graph.tickLabels));

    if (grid) {
      const stepX = niceStep(xSpan * 76 / width);
      const stepY = niceStep(ySpan * 76 / height);
      targetContext.strokeStyle = line;
      targetContext.lineWidth = 1;
      targetContext.beginPath();
      let count = 0;
      for (let x = Math.ceil(bounds.xMin / stepX) * stepX; x <= bounds.xMax && count++ < 500; x += stepX) {
        const px = (x - bounds.xMin) * xScale;
        targetContext.moveTo(Math.round(px) + 0.5, 0);
        targetContext.lineTo(Math.round(px) + 0.5, height);
      }
      count = 0;
      for (let y = Math.ceil(bounds.yMin / stepY) * stepY; y <= bounds.yMax && count++ < 500; y += stepY) {
        const py = (bounds.yMax - y) * yScale;
        targetContext.moveTo(0, Math.round(py) + 0.5);
        targetContext.lineTo(width, Math.round(py) + 0.5);
      }
      targetContext.stroke();
    }

    const xZero = (0 - bounds.xMin) * xScale;
    const yZero = (bounds.yMax - 0) * yScale;
    const hasXAxis = bounds.yMin <= 0 && bounds.yMax >= 0;
    const hasYAxis = bounds.xMin <= 0 && bounds.xMax >= 0;
    targetContext.strokeStyle = mute;
    targetContext.lineWidth = 1.5;
    targetContext.beginPath();
    if (hasXAxis) { targetContext.moveTo(0, Math.round(yZero) + 0.5); targetContext.lineTo(width, Math.round(yZero) + 0.5); }
    if (hasYAxis) { targetContext.moveTo(Math.round(xZero) + 0.5, 0); targetContext.lineTo(Math.round(xZero) + 0.5, height); }
    targetContext.stroke();

    if (tickLabels) {
      const stepX = niceStep(xSpan * 76 / width);
      const stepY = niceStep(ySpan * 76 / height);
      targetContext.fillStyle = mute;
      targetContext.font = '11px system-ui, sans-serif';
      targetContext.textBaseline = 'top';
      let count = 0;
      for (let x = Math.ceil(bounds.xMin / stepX) * stepX; x <= bounds.xMax && count++ < 500; x += stepX) {
        const px = (x - bounds.xMin) * xScale;
        if (px < 23 || px > width - 23 || (hasYAxis && Math.abs(px - xZero) < 24)) continue;
        targetContext.textAlign = 'center';
        targetContext.fillText(formatNumber(x), px, hasXAxis ? Math.min(height - 15, yZero + 4) : height - 16);
      }
      count = 0;
      for (let y = Math.ceil(bounds.yMin / stepY) * stepY; y <= bounds.yMax && count++ < 500; y += stepY) {
        const py = (bounds.yMax - y) * yScale;
        if (py < 8 || py > height - 8 || (hasXAxis && Math.abs(py - yZero) < 15)) continue;
        targetContext.textAlign = 'left';
        targetContext.textBaseline = 'middle';
        targetContext.fillText(formatNumber(y), hasYAxis ? Math.min(width - 35, xZero + 5) : 5, py);
      }
    }

    const angleButton = $('angle');
    const degrees = !!angleButton && angleButton.textContent.trim() === 'Deg';
    const comparisonDashes = [[], [8, 4], [2, 3], [10, 3, 2, 3]];
    for (const [graphIndex, graph] of graphs.entries()) {
      let tree;
      try { tree = graph.expression === currentExpression && graph === activeGraph ? curve : parse(graph.expression).tree; }
      catch (_) { continue; }
      if (!tree) continue;
      targetContext.save();
      targetContext.beginPath();
      targetContext.rect(0, 0, width, height);
      targetContext.clip();
      targetContext.strokeStyle = colorValue(graph.color);
      targetContext.lineWidth = 2.5;
      targetContext.lineJoin = 'round';
      targetContext.setLineDash(graphs.length > 1 ? comparisonDashes[graphIndex % comparisonDashes.length] : []);
      targetContext.beginPath();
      let active = false;
      let previousY = 0;
      for (let px = 0; px <= width; px += 1) {
        const x = bounds.xMin + px / xScale;
        let y;
        try { y = evaluate(tree, x, degrees); } catch (_) { y = NaN; }
        const py = (bounds.yMax - y) * yScale;
        if (!Number.isFinite(py) || Math.abs(py) > height * 4 || (active && Math.abs(py - previousY) > height * 1.5)) {
          active = false;
          continue;
        }
        if (!active) targetContext.moveTo(px, py);
        else targetContext.lineTo(px, py);
        active = true;
        previousY = py;
      }
      targetContext.stroke();
      targetContext.restore();
    }
    if (options.titleText) {
      targetContext.fillStyle = ink;
      targetContext.font = '600 12px system-ui, sans-serif';
      targetContext.textAlign = 'left';
      targetContext.textBaseline = 'top';
      targetContext.fillText(options.titleText, 8, 7, Math.max(40, width - 16));
    }
  }

  function renderMain() {
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    if (!isValidBounds(viewBounds)) viewBounds = activeGraph && isValidBounds(activeGraph.bounds) ? copyBounds(activeGraph.bounds) : defaultBounds(rect.width, rect.height);
    const graphForDrawing = curve ? [{
      id: activeGraph ? activeGraph.id : 'preview',
      expression: currentExpression,
      label: graphLabelFor(activeGraph),
      color: activeGraph ? activeGraph.color : controls.color.value,
      gridlines: controls.grid.checked,
      tickLabels: controls.tickLabels.checked,
      bounds: viewBounds
    }] : [];
    drawCanvas(canvas, graphForDrawing, viewBounds, {
      grid: controls.grid.checked,
      tickLabels: controls.tickLabels.checked,
      titleText: graphForDrawing.length ? graphLabelFor(activeGraph) : ''
    });
    // R30: overlay markers only while they still match this plotted view.
    drawInterceptMarkers();
    updateTitle();
    updateViewLabel(viewBounds);
    setRangeStatus();
    if (activeGraph && isValidBounds(viewBounds)) activeGraph.bounds = copyBounds(viewBounds);
  }
  function selectedGraphs() {
    return store.selectedIds.map(id => store.graphs.find(graph => graph.id === id)).filter(Boolean);
  }
  function unionBounds(graphs) {
    const bounds = graphs.map(graph => isValidBounds(graph.bounds) ? graph.bounds : defaultBounds(canvas.clientWidth, canvas.clientHeight));
    return {
      xMin: Math.min(...bounds.map(item => item.xMin)),
      xMax: Math.max(...bounds.map(item => item.xMax)),
      yMin: Math.min(...bounds.map(item => item.yMin)),
      yMax: Math.max(...bounds.map(item => item.yMax))
    };
  }
  function drawComparisonCanvases() {
    const graphs = selectedGraphs();
    const overlay = $('graphOverlayCanvas');
    if (overlay && graphs.length >= 2) {
      const combined = unionBounds(graphs);
      drawCanvas(overlay, graphs, combined, {
        grid: graphs.some(graph => graph.gridlines),
        tickLabels: graphs.some(graph => graph.tickLabels)
      });
    }
    compareView.querySelectorAll('canvas[data-graph-id]').forEach(compareCanvas => {
      const graph = graphs.find(item => item.id === compareCanvas.dataset.graphId);
      if (graph) drawCanvas(compareCanvas, [graph], graph.bounds, {
        grid: graph.gridlines, tickLabels: graph.tickLabels, titleText: graphLabelFor(graph)
      });
    });
  }
  function addLegend(container, graphs) {
    const list = document.createElement('ul');
    list.className = 'graph-legend';
    const legendDashStyles = ['solid', 'dashed', 'dotted', 'dashed'];
    graphs.forEach((graph, index) => {
      const item = document.createElement('li');
      const swatch = document.createElement('span');
      swatch.className = 'graph-color-swatch';
      swatch.style.backgroundColor = 'transparent';
      swatch.style.border = '0';
      swatch.style.borderRadius = '0';
      swatch.style.width = '18px';
      swatch.style.flexBasis = '18px';
      swatch.style.borderBottom = `3px ${legendDashStyles[index % legendDashStyles.length]} ${colorValue(graph.color)}`;
      swatch.setAttribute('aria-hidden', 'true');
      const text = document.createElement('span');
      text.textContent = graphLabelFor(graph);
      item.append(swatch, text);
      list.append(item);
    });
    container.append(list);
  }
  function renderComparison() {
    compareModeSelect.value = store.compareMode;
    compareView.replaceChildren();
    const graphs = selectedGraphs();
    compareStatus.className = 'graph-help';
    if (graphs.length < 2) {
      compareStatus.textContent = `Choose at least two saved graphs using the Compare boxes above (${graphs.length}/${MAX_COMPARE} selected).`;
      return;
    }
    if (store.compareMode === 'separate') {
      compareStatus.textContent = `${graphs.length} equations shown in separate panes; each keeps its saved view.`;
      const grid = document.createElement('div');
      grid.className = 'graph-compare-grid';
      graphs.forEach(graph => {
        const card = document.createElement('article');
        card.className = 'graph-compare-card';
        const heading = document.createElement('h4');
        heading.textContent = graphLabelFor(graph);
        const wrap = document.createElement('div');
        wrap.className = 'graph-compare-canvas-wrap';
        const compareCanvas = document.createElement('canvas');
        compareCanvas.className = 'graph-compare-canvas';
        compareCanvas.dataset.graphId = graph.id;
        compareCanvas.setAttribute('role', 'img');
        compareCanvas.setAttribute('aria-label', `Separate plot of ${graphLabelFor(graph)}`);
        wrap.append(compareCanvas);
        card.append(heading, wrap);
        grid.append(card);
      });
      compareView.append(grid);
    } else {
      compareStatus.textContent = 'Overlay uses shared axes spanning the selected saved views; line colors and the legend identify each equation.';
      const card = document.createElement('article');
      card.className = 'graph-compare-card';
      const wrap = document.createElement('div');
      wrap.className = 'graph-compare-canvas-wrap';
      const compareCanvas = document.createElement('canvas');
      compareCanvas.id = 'graphOverlayCanvas';
      compareCanvas.className = 'graph-compare-canvas';
      compareCanvas.setAttribute('role', 'img');
      compareCanvas.setAttribute('aria-label', `Overlay comparison of ${graphs.map(graphLabelFor).join(' and ')}`);
      wrap.append(compareCanvas);
      card.append(wrap);
      addLegend(card, graphs);
      compareView.append(card);
    }
    requestAnimationFrame(drawComparisonCanvases);
  }

  function renderHistory() {
    historyList.replaceChildren();
    historyEmpty.hidden = store.graphs.length > 0;
    store.graphs.forEach(graph => {
      const item = document.createElement('li');
      item.className = 'graph-history-item';
      const pick = document.createElement('label');
      pick.className = 'graph-history-pick';
      const checkbox = document.createElement('input');
      checkbox.type = 'checkbox';
      checkbox.dataset.compareId = graph.id;
      checkbox.checked = store.selectedIds.includes(graph.id);
      checkbox.setAttribute('aria-label', `Compare ${graphLabelFor(graph)}`);
      pick.append(checkbox, document.createTextNode('Compare'));

      const info = document.createElement('div');
      info.className = 'graph-history-info';
      const swatch = document.createElement('span');
      swatch.className = 'graph-color-swatch';
      swatch.style.backgroundColor = colorValue(graph.color);
      swatch.setAttribute('aria-hidden', 'true');
      const copy = document.createElement('div');
      copy.className = 'graph-history-copy';
      const name = document.createElement('strong');
      name.textContent = graphLabelFor(graph);
      const equation = document.createElement('small');
      const bounds = isValidBounds(graph.bounds) ? graph.bounds : null;
      equation.textContent = bounds ? `${graph.expression} · saved x ${formatNumber(bounds.xMin)}…${formatNumber(bounds.xMax)}` : graph.expression;
      copy.append(name, equation);
      info.append(swatch, copy);

      const openButton = document.createElement('button');
      openButton.type = 'button';
      openButton.className = 'graph-history-open';
      openButton.dataset.openId = graph.id;
      openButton.textContent = 'Open';
      openButton.setAttribute('aria-label', `Open ${graphLabelFor(graph)}`);
      item.append(pick, info, openButton);
      historyList.append(item);
    });
  }

  function nextGraphColor(excludeId = null) {
    const usage = Object.fromEntries(COLOR_KEYS.map(color => [color, 0]));
    store.graphs.forEach(graph => {
      if (graph.id !== excludeId && COLOR_KEYS.includes(graph.color)) usage[graph.color] += 1;
    });
    return COLOR_KEYS.find(color => usage[color] === 0) ||
      COLOR_KEYS.reduce((leastUsed, color) => usage[color] < usage[leastUsed] ? color : leastUsed, COLOR_KEYS[0]);
  }
  function populateDefaults(graph = null) {
    controls.label.value = graph ? graph.label : '';
    controls.color.value = graph && COLOR_KEYS.includes(graph.color) ? graph.color : 'teal';
    controls.grid.checked = graph ? graph.gridlines !== false : true;
    controls.tickLabels.checked = graph ? graph.tickLabels !== false : true;
  }
  function createGraph(expression, bounds) {
    const graph = {
      id: nextId(), expression, label: '',
      color: nextGraphColor(),
      gridlines: true, tickLabels: true, manualRange: false,
      bounds: isValidBounds(bounds) ? copyBounds(bounds) : null
    };
    store.graphs.unshift(graph);
    activeGraph = graph;
    store.activeId = graph.id;
    viewBounds = copyBounds(graph.bounds);
    populateDefaults(graph);
    return graph;
  }
  function activateGraph(graph) {
    if (!graph) return;
    activeGraph = graph;
    store.activeId = graph.id;
    input.value = graph.expression;
    currentExpression = graph.expression;
    curve = parse(currentExpression).tree;
    viewBounds = isValidBounds(graph.bounds) ? copyBounds(graph.bounds) : null;
    syncSettingsFromGraph(graph);
    syncRangeInputs(viewBounds || defaultBounds(canvas.clientWidth, canvas.clientHeight));
    setGraphStatus(`Showing ${graphLabelFor(graph)}. Its saved view and settings are restored.`);
    renderMain();
    persistNow();
    renderHistory();
    renderComparison();
  }
  function prepareGraph(expression, parsed) {
    const previousBounds = currentBounds();
    if (activeGraph && activeGraph.expression === expression) {
      activeGraph.bounds = copyBounds(previousBounds);
      store.activeId = activeGraph.id;
      return activeGraph;
    }
    const graph = createGraph(expression, previousBounds);
    return graph;
  }

  function plot() {
    const expression = input.value.trim();
    let result;
    try { result = parse(expression); }
    catch (error) {
      curve = null;
      currentExpression = expression;
      setGraphStatus(error instanceof GraphSyntaxError ? error.message : 'This function could not be plotted.', true);
      canvas.setAttribute('aria-label', 'No valid function is currently plotted');
      renderMain();
      return false;
    }
    const graph = prepareGraph(expression, result);
    activeGraph = graph;
    curve = result.tree;
    currentExpression = expression;
    graph.expression = expression;
    graph.bounds = copyBounds(viewBounds || currentBounds());
    store.activeId = graph.id;
    syncSettingsFromGraph(graph);
    syncRangeInputs(graph.bounds);
    setGraphStatus(`Showing y = ${result.expression}. Trig angles follow the calculator’s Rad/Deg setting.`);
    persistNow();
    renderMain();
    renderHistory();
    renderComparison();
    return true;
  }
  function readAxisBounds() {
    const raw = [controls.xMin.value.trim(), controls.xMax.value.trim(), controls.yMin.value.trim(), controls.yMax.value.trim()];
    if (raw.some(value => value === '')) return { error: 'Enter all four numeric axis bounds.' };
    const [xMin, xMax, yMin, yMax] = raw.map(Number);
    const bounds = { xMin, xMax, yMin, yMax };
    if (![xMin, xMax, yMin, yMax].every(Number.isFinite) || [xMin, xMax, yMin, yMax].some(value => Math.abs(value) > MAX_COORDINATE)) {
      return { error: 'Bounds must be finite numbers between −1e12 and 1e12.' };
    }
    if (xMin >= xMax || yMin >= yMax) return { error: 'Each minimum must be less than its maximum.' };
    if (xMax - xMin < MIN_SPAN || yMax - yMin < MIN_SPAN) return { error: 'Each axis range must span at least 1e−9 units.' };
    return { bounds };
  }
  function applySettings() {
    const checked = readAxisBounds();
    if (checked.error) {
      rangeStatus.textContent = checked.error;
      rangeStatus.className = 'graph-range-status error';
      return;
    }
    let parsed;
    const expression = input.value.trim();
    try { parsed = parse(expression); }
    catch (error) {
      setGraphStatus(error instanceof GraphSyntaxError ? error.message : 'Plot a valid equation before applying settings.', true);
      return;
    }
    const graph = prepareGraph(expression, parsed);
    activeGraph = graph;
    currentExpression = expression;
    curve = parsed.tree;
    graph.expression = expression;
    graph.label = controls.label.value.trim().slice(0, 80);
    graph.color = COLOR_KEYS.includes(controls.color.value) ? controls.color.value : 'teal';
    graph.gridlines = controls.grid.checked;
    graph.tickLabels = controls.tickLabels.checked;
    graph.manualRange = true;
    graph.bounds = copyBounds(checked.bounds);
    viewBounds = copyBounds(checked.bounds);
    store.activeId = graph.id;
    setGraphStatus(`Settings applied to ${graphLabelFor(graph)}.`);
    setRangeStatus();
    syncRangeInputs(viewBounds);
    persistNow();
    renderMain();
    renderHistory();
    renderComparison();
  }
  function resetView() {
    viewBounds = defaultBounds(canvas.clientWidth, canvas.clientHeight);
    if (activeGraph) {
      activeGraph.bounds = copyBounds(viewBounds);
      activeGraph.manualRange = false;
      persistNow();
      renderHistory();
      renderComparison();
    }
    syncRangeInputs(viewBounds);
    renderMain();
    setGraphStatus('View reset to the automatic origin-centered range.');
  }
  function restoreDefaults() {
    const bounds = defaultBounds(canvas.clientWidth, canvas.clientHeight);
    controls.label.value = '';
    controls.color.value = nextGraphColor(activeGraph ? activeGraph.id : null);
    controls.grid.checked = true;
    controls.tickLabels.checked = true;
    viewBounds = bounds;
    if (activeGraph) {
      activeGraph.label = '';
      activeGraph.color = controls.color.value;
      activeGraph.gridlines = true;
      activeGraph.tickLabels = true;
      activeGraph.manualRange = false;
      activeGraph.bounds = copyBounds(bounds);
      persistNow();
      renderHistory();
      renderComparison();
    }
    syncRangeInputs(bounds);
    renderMain();
    setGraphStatus('Graph display settings restored to defaults.');
  }
  function zoom(factor, px = canvas.clientWidth / 2, py = canvas.clientHeight / 2) {
    const bounds = currentBounds();
    const width = Math.max(1, canvas.clientWidth);
    const height = Math.max(1, canvas.clientHeight);
    const xSpan = (bounds.xMax - bounds.xMin) / factor;
    const ySpan = (bounds.yMax - bounds.yMin) / factor;
    if (xSpan < MIN_SPAN || ySpan < MIN_SPAN || xSpan > MAX_COORDINATE * 2 || ySpan > MAX_COORDINATE * 2) return;
    const anchorX = bounds.xMin + (px / width) * (bounds.xMax - bounds.xMin);
    const anchorY = bounds.yMax - (py / height) * (bounds.yMax - bounds.yMin);
    const xMin = anchorX - (px / width) * xSpan;
    const yMax = anchorY + (py / height) * ySpan;
    const next = { xMin, xMax: xMin + xSpan, yMin: yMax - ySpan, yMax };
    if (!isValidBounds(next)) return;
    viewBounds = next;
    if (activeGraph) activeGraph.bounds = copyBounds(next);
    syncRangeInputs(next);
    renderMain();
    drawComparisonCanvases();
    updateViewLabel(next);
    persistNow();
    if (activeGraph) { renderHistory(); renderComparison(); }
  }
  function panByPixels(dx, dy) {
    const bounds = currentBounds();
    const width = Math.max(1, canvas.clientWidth);
    const height = Math.max(1, canvas.clientHeight);
    const xScale = width / (bounds.xMax - bounds.xMin);
    const yScale = height / (bounds.yMax - bounds.yMin);
    const next = {
      xMin: bounds.xMin - dx / xScale,
      xMax: bounds.xMax - dx / xScale,
      yMin: bounds.yMin + dy / yScale,
      yMax: bounds.yMax + dy / yScale
    };
    if (!isValidBounds(next)) return;
    viewBounds = next;
    if (activeGraph) activeGraph.bounds = copyBounds(next);
    renderMain();
    drawComparisonCanvases();
    updateViewLabel(next);
    persistSoon();
  }
  function stopDragging(event) {
    if (!dragging || dragging.id !== event.pointerId) return;
    dragging = null;
    syncRangeInputs(currentBounds());
    if (activeGraph) { persistNow(); renderHistory(); renderComparison(); }
  }
  function closeGraph() {
    panel.hidden = true;
    toggle.setAttribute('aria-expanded', 'false');
    document.body.classList.remove('graph-open');
  }
  function syncMode() {
    const available = modeSelect.value === 'scientific';
    toggle.hidden = !available;
    if (!available) closeGraph();
  }
  function openGraph() {
    if (modeSelect.value !== 'scientific') return;
    panel.hidden = false;
    document.body.classList.add('graph-open');
    toggle.setAttribute('aria-expanded', 'true');
    requestAnimationFrame(() => {
      if (!isValidBounds(viewBounds)) viewBounds = activeGraph && isValidBounds(activeGraph.bounds) ? copyBounds(activeGraph.bounds) : defaultBounds(canvas.clientWidth, canvas.clientHeight);
      syncRangeInputs(currentBounds());
      renderMain();
      drawComparisonCanvases();
      input.focus();
    });
  }

  /* R30: numerical intercepts of the currently plotted expression. */
  let interceptResult = null;
  const interceptOutput = $('graphIntercepts');
  const exportStatus = $('graphExportStatus');
  const interceptSamples = 4096;
  const interceptLimit = 100;
  const angleIsDegrees = () => !!$('angle') && $('angle').textContent.trim() === 'Deg';
  const interceptNumber = value => Object.is(value, -0) || value === 0 ? '0' : Number(value.toPrecision(8)).toString();
  function setInterceptText(lines) {
    interceptOutput.replaceChildren();
    lines.forEach(([text, note]) => {
      const paragraph = document.createElement('p');
      paragraph.textContent = text;
      if (note) paragraph.className = 'graph-intercept-note';
      interceptOutput.append(paragraph);
    });
  }
  function findIntercepts() {
    if (!curve) {
      interceptResult = null;
      setInterceptText([['Plot a supported function before finding intercepts.']]);
      renderMain();
      return;
    }
    const bounds = currentBounds();
    const degrees = angleIsDegrees();
    const f = x => {
      try { const value = evaluate(curve, x, degrees); return Number.isFinite(value) ? value : NaN; }
      catch (_) { return NaN; }
    };
    const span = bounds.xMax - bounds.xMin;
    const samples = [];
    for (let i = 0; i <= interceptSamples; i++) {
      const x = bounds.xMin + span * i / interceptSamples;
      samples.push({ x, y: f(x) });
    }
    const roots = [];
    let truncated = false;
    // A candidate must approach zero relative to its neighboring samples;
    // this rejects sign changes caused by poles rather than roots.
    function addRoot(x, y, leftY, rightY) {
      const tolerance = Math.max(1e-12, 1e-8 * Math.max(Math.abs(leftY) || 0, Math.abs(rightY) || 0));
      if (!Number.isFinite(x) || !Number.isFinite(y) || Math.abs(y) > tolerance) return;
      const separation = Math.max(span / interceptSamples * 1e-4, Math.abs(x) * Number.EPSILON * 16);
      if (roots.some(root => Math.abs(root - x) <= separation)) return;
      if (roots.length >= interceptLimit) { truncated = true; return; }
      roots.push(x);
    }
    const allZero = samples.every(point => point.y === 0);
    if (!allZero) {
      for (let i = 0; i < samples.length; i++) {
        const point = samples[i];
        if (point.y === 0) addRoot(point.x, point.y, samples[Math.max(0, i - 1)].y, samples[Math.min(interceptSamples, i + 1)].y);
        if (!i) continue;
        const before = samples[i - 1];
        // Refine transitions into or out of a function's real domain, such
        // as the zero at the edge of sqrt(x - a).
        if (Number.isFinite(before.y) !== Number.isFinite(point.y)) {
          let valid = Number.isFinite(before.y) ? before.x : point.x;
          let invalid = Number.isFinite(before.y) ? point.x : before.x;
          const neighborY = Number.isFinite(before.y) ? before.y : point.y;
          for (let j = 0; j < 64; j++) {
            const middle = valid + (invalid - valid) / 2;
            if (middle === valid || middle === invalid) break;
            if (Number.isFinite(f(middle))) valid = middle;
            else invalid = middle;
          }
          addRoot(valid, f(valid), neighborY, neighborY);
        }
        if (!Number.isFinite(before.y) || !Number.isFinite(point.y) || before.y === 0 || point.y === 0 || Math.sign(before.y) === Math.sign(point.y)) continue;
        let a = before.x, b = point.x, fa = before.y;
        let bestX = a, bestY = fa;
        if (Math.abs(point.y) < Math.abs(bestY)) { bestX = point.x; bestY = point.y; }
        for (let j = 0; j < 64; j++) {
          const middle = a + (b - a) / 2;
          if (middle === a || middle === b) break;
          const fm = f(middle);
          if (!Number.isFinite(fm)) break;
          if (Math.abs(fm) < Math.abs(bestY)) { bestX = middle; bestY = fm; }
          if (fm === 0) break;
          if (Math.sign(fa) !== Math.sign(fm)) b = middle;
          else { a = middle; fa = fm; }
        }
        addRoot(bestX, bestY, before.y, point.y);
      }
      // Minimize |f(x)| around sampled local minima to find tangencies,
      // including even-multiplicity roots that do not change sign.
      for (let i = 1; i < interceptSamples; i++) {
        const left = samples[i - 1], middle = samples[i], right = samples[i + 1];
        if (![left.y, middle.y, right.y].every(Number.isFinite) || middle.y === 0 ||
            Math.abs(middle.y) >= Math.abs(left.y) || Math.abs(middle.y) >= Math.abs(right.y)) continue;
        let a = left.x, b = right.x;
        const ratio = (Math.sqrt(5) - 1) / 2;
        let c = b - ratio * (b - a), d = a + ratio * (b - a);
        let fc = Math.abs(f(c)), fd = Math.abs(f(d));
        for (let j = 0; j < 80 && c !== d; j++) {
          if (!Number.isFinite(fc) || !Number.isFinite(fd)) break;
          if (fc < fd) { b = d; d = c; fd = fc; c = b - ratio * (b - a); fc = Math.abs(f(c)); }
          else { a = c; c = d; fc = fd; d = a + ratio * (b - a); fd = Math.abs(f(d)); }
        }
        const x = fc < fd ? c : d;
        addRoot(x, f(x), left.y, right.y);
      }
    }
    roots.sort((a, b) => a - b);
    const y = f(0);
    interceptResult = { expression: currentExpression, bounds: copyBounds(bounds), degrees, roots, y, allZero };
    const lines = [];
    if (allZero) lines.push(['X-intercepts: the function appears to be zero throughout the sampled range.']);
    else if (!roots.length) lines.push(['X-intercepts: none found in the current x range.']);
    else lines.push([`X-intercepts: ${roots.map((x, i) => `X${i + 1} (${interceptNumber(x)}, 0)`).join('; ')}${truncated ? '; additional roots omitted' : ''}.`]);
    lines.push([Number.isFinite(y) ? `Y-intercept: Y (0, ${interceptNumber(y)}).` : 'Y-intercept: undefined at x = 0.']);
    lines.push([`Approximate numerical search over x = ${interceptNumber(bounds.xMin)} to ${interceptNumber(bounds.xMax)} using ${interceptSamples} intervals. Roots may be missed; candidates require |y| ≤ max(1e-12, 1e-8 × neighboring |y|).`, true]);
    setInterceptText(lines);
    renderMain();
  }
  function drawInterceptMarkers() {
    if (!interceptResult) return;
    const bounds = currentBounds();
    if (!curve || interceptResult.expression !== currentExpression || interceptResult.degrees !== angleIsDegrees() ||
        Object.keys(bounds).some(key => bounds[key] !== interceptResult.bounds[key])) {
      interceptResult = null;
      setInterceptText([['Graph or view changed. Select Find intercepts again.']]);
      return;
    }
    const rect = canvas.getBoundingClientRect();
    const points = interceptResult.roots.map((x, i) => ({ x, y: 0, label: `X${i + 1}` }));
    if (Number.isFinite(interceptResult.y)) points.push({ x: 0, y: interceptResult.y, label: 'Y' });
    ctx.save();
    ctx.font = 'bold 11px system-ui, sans-serif';
    ctx.textBaseline = 'top';
    points.forEach(point => {
      if (point.x < bounds.xMin || point.x > bounds.xMax || point.y < bounds.yMin || point.y > bounds.yMax) return;
      const x = (point.x - bounds.xMin) / (bounds.xMax - bounds.xMin) * rect.width;
      const y = (bounds.yMax - point.y) / (bounds.yMax - bounds.yMin) * rect.height;
      ctx.beginPath();
      ctx.arc(x, y, 4, 0, Math.PI * 2);
      ctx.fillStyle = colorValue('rose');
      ctx.fill();
      ctx.strokeStyle = getComputedStyle(document.documentElement).getPropertyValue('--panel').trim() || '#fff';
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.fillStyle = colorValue('rose');
      const labelX = Math.max(2, Math.min(rect.width - 26, x + 6));
      const labelY = Math.max(2, Math.min(rect.height - 14, point.label === 'Y' ? y - 19 : y + 6));
      ctx.fillText(point.label, labelX, labelY);
    });
    ctx.restore();
  }

  /* R32: export exactly the current main canvas, with an opaque theme background. */
  async function saveGraphPng() {
    if (!curve) { exportStatus.textContent = 'Plot a supported function before saving.'; return; }
    exportStatus.textContent = '';
    let fileHandle = null;
    try {
      if (typeof window.showSaveFilePicker === 'function') {
        fileHandle = await window.showSaveFilePicker({
          suggestedName: 'calculator-graph.png',
          types: [{ description: 'PNG image', accept: { 'image/png': ['.png'] } }]
        });
      }
      renderMain();
      const image = document.createElement('canvas');
      image.width = canvas.width;
      image.height = canvas.height;
      const imageContext = image.getContext('2d');
      if (!imageContext || !image.width || !image.height) throw new Error('The graph canvas is not available.');
      imageContext.fillStyle = getComputedStyle(document.documentElement).getPropertyValue('--panel').trim() || '#fff';
      imageContext.fillRect(0, 0, image.width, image.height);
      imageContext.drawImage(canvas, 0, 0);
      const blob = await new Promise(resolve => image.toBlob(resolve, 'image/png'));
      if (!blob) throw new Error('The browser could not create a PNG image.');
      if (fileHandle) {
        const writable = await fileHandle.createWritable();
        await writable.write(blob);
        await writable.close();
        exportStatus.textContent = 'PNG saved.';
      } else {
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = 'calculator-graph.png';
        document.body.append(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 60000);
        exportStatus.textContent = 'PNG download requested; check your browser downloads.';
      }
    } catch (error) {
      exportStatus.textContent = error && error.name === 'AbortError' ? 'Save cancelled; no PNG saved.' : 'Could not save the PNG. Please try again.';
    }
  }
  /* R32: compose all comparison canvases into one image in the active layout. */
  const comparisonExportStatus = $('graphComparisonExportStatus');
  function comparisonCaption(graph) {
    const equation = `y = ${parse(graph.expression).expression}`;
    return graph.label && graph.label.trim() ? `${graph.label.trim()} (${equation})` : equation;
  }
  function wrapComparisonText(context, text, width) {
    const lines = [];
    let line = '';
    for (const character of text) {
      if (line && context.measureText(line + character).width > width) {
        lines.push(line);
        line = '';
      }
      line += character;
    }
    if (line) lines.push(line);
    return lines.length ? lines : [''];
  }
  function comparisonImage() {
    const graphs = selectedGraphs();
    if (graphs.length < 2) throw new Error('Select at least two graphs to compare.');
    drawComparisonCanvases();
    const rect = compareView.getBoundingClientRect();
    if (!rect.width) throw new Error('Open the comparison view before saving.');
    const scale = Math.min(window.devicePixelRatio || 1, 2);
    const image = document.createElement('canvas');
    const context = image.getContext('2d');
    if (!context) throw new Error('The image canvas is unavailable.');
    const styles = getComputedStyle(document.documentElement);
    const panelColor = styles.getPropertyValue('--panel').trim() || '#fff';
    const ink = styles.getPropertyValue('--ink').trim() || '#17231f';
    const border = styles.getPropertyValue('--line').trim() || '#cdd6d0';
    const lineHeight = 16, padding = 9, gap = 10;
    context.font = '600 12px system-ui, sans-serif';
    let height;
    let cards = [];
    let legend = [];
    let overlay;
    if (store.compareMode === 'separate') {
      const grid = compareView.querySelector('.graph-compare-grid');
      const elements = grid ? Array.from(grid.querySelectorAll('.graph-compare-card')) : [];
      if (elements.length !== graphs.length) throw new Error('Comparison panes are not available.');
      const columns = getComputedStyle(grid).gridTemplateColumns.trim().split(/\s+/).length;
      const rowHeights = [];
      cards = elements.map((element, index) => {
        const box = element.getBoundingClientRect();
        const plot = element.querySelector('canvas');
        const plotBox = plot && plot.getBoundingClientRect();
        if (!plot || !plotBox.width || !plotBox.height) throw new Error('A comparison pane is not available.');
        const lines = wrapComparisonText(context, comparisonCaption(graphs[index]), Math.max(1, box.width - 2 * padding));
        const cardHeight = padding * 2 + lines.length * lineHeight + 5 + plotBox.height;
        const row = Math.floor(index / columns);
        rowHeights[row] = Math.max(rowHeights[row] || 0, cardHeight);
        return { x: box.left - rect.left, width: box.width, plot, plotBox, lines, row };
      });
      const rowY = [];
      height = 0;
      rowHeights.forEach(rowHeight => { rowY.push(height); height += rowHeight + gap; });
      height -= gap;
      cards.forEach(card => { card.y = rowY[card.row]; card.height = rowHeights[card.row]; });
    } else {
      overlay = $('graphOverlayCanvas');
      const plotBox = overlay && overlay.getBoundingClientRect();
      if (!overlay || !plotBox.width || !plotBox.height) throw new Error('The overlay is not available.');
      legend = graphs.map((graph, index) => ({
        graph, index,
        lines: wrapComparisonText(context, comparisonCaption(graph), Math.max(1, rect.width - 2 * padding - 30))
      }));
      height = padding * 2 + plotBox.height + gap + legend.reduce((sum, entry) => sum + entry.lines.length * lineHeight + 4, 0);
    }
    image.width = Math.ceil(rect.width * scale);
    image.height = Math.ceil(height * scale);
    context.setTransform(scale, 0, 0, scale, 0, 0);
    context.fillStyle = panelColor;
    context.fillRect(0, 0, rect.width, height);
    context.strokeStyle = border;
    context.fillStyle = ink;
    context.font = '600 12px system-ui, sans-serif';
    context.textBaseline = 'top';
    if (store.compareMode === 'separate') {
      cards.forEach(card => {
        context.strokeStyle = border;
        context.strokeRect(card.x + 0.5, card.y + 0.5, card.width - 1, card.height - 1);
        context.fillStyle = ink;
        card.lines.forEach((line, i) => context.fillText(line, card.x + padding, card.y + padding + i * lineHeight));
        context.drawImage(card.plot, card.x + padding, card.y + padding + card.lines.length * lineHeight + 5, card.plotBox.width, card.plotBox.height);
      });
    } else {
      const plotBox = overlay.getBoundingClientRect();
      context.drawImage(overlay, padding, padding, plotBox.width, plotBox.height);
      let y = padding + plotBox.height + gap;
      const dashes = [[], [8, 4], [2, 3], [10, 3, 2, 3]];
      legend.forEach(entry => {
        context.strokeStyle = colorValue(entry.graph.color);
        context.lineWidth = 2.5;
        context.setLineDash(dashes[entry.index % dashes.length]);
        context.beginPath(); context.moveTo(padding, y + 7); context.lineTo(padding + 22, y + 7); context.stroke();
        context.setLineDash([]);
        context.fillStyle = ink;
        entry.lines.forEach((line, i) => context.fillText(line, padding + 30, y + i * lineHeight));
        y += entry.lines.length * lineHeight + 4;
      });
    }
    return image;
  }
  async function saveComparisonPng() {
    if (selectedGraphs().length < 2) {
      comparisonExportStatus.textContent = 'Select at least two graphs to compare before saving.';
      return;
    }
    comparisonExportStatus.textContent = '';
    try {
      let handle = null;
      if (typeof window.showSaveFilePicker === 'function') {
        handle = await window.showSaveFilePicker({
          suggestedName: 'calculator-comparison.png',
          types: [{ description: 'PNG image', accept: { 'image/png': ['.png'] } }]
        });
      }
      const image = comparisonImage();
      const blob = await new Promise(resolve => image.toBlob(resolve, 'image/png'));
      if (!blob) throw new Error('The browser could not create a PNG image.');
      if (handle) {
        const writable = await handle.createWritable();
        await writable.write(blob);
        await writable.close();
        comparisonExportStatus.textContent = 'Comparison PNG saved.';
      } else {
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = 'calculator-comparison.png';
        document.body.append(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 60000);
        comparisonExportStatus.textContent = 'Comparison PNG download requested; check your browser downloads.';
      }
    } catch (error) {
      comparisonExportStatus.textContent = error && error.name === 'AbortError'
        ? 'Save cancelled; no comparison PNG saved.'
        : 'Could not save the comparison PNG. Please try again.';
    }
  }
  $('graphSaveComparisonPng').addEventListener('click', saveComparisonPng);

  $('graphFindIntercepts').addEventListener('click', findIntercepts);
  $('graphSavePng').addEventListener('click', saveGraphPng);

  form.addEventListener('submit', event => { event.preventDefault(); plot(); });
  $('graphZoomIn').addEventListener('click', () => zoom(1.25));
  $('graphZoomOut').addEventListener('click', () => zoom(0.8));
  $('graphReset').addEventListener('click', resetView);
  $('graphApplySettings').addEventListener('click', applySettings);
  $('graphDefaults').addEventListener('click', restoreDefaults);
  toggle.addEventListener('click', () => panel.hidden ? openGraph() : closeGraph());
  modeSelect.addEventListener('change', syncMode);
  compareModeSelect.addEventListener('change', () => {
    store.compareMode = compareModeSelect.value === 'overlay' ? 'overlay' : 'separate';
    persistNow();
    renderComparison();
  });
  historyList.addEventListener('click', event => {
    const button = event.target.closest('button[data-open-id]');
    if (!button) return;
    activateGraph(store.graphs.find(graph => graph.id === button.dataset.openId));
  });
  historyList.addEventListener('change', event => {
    const checkbox = event.target.closest('input[data-compare-id]');
    if (!checkbox) return;
    const id = checkbox.dataset.compareId;
    if (checkbox.checked) {
      if (store.selectedIds.length >= MAX_COMPARE) {
        checkbox.checked = false;
        compareStatus.textContent = `Compare up to ${MAX_COMPARE} graphs at a time.`;
        compareStatus.className = 'graph-help graph-compare-status error';
        return;
      }
      if (!store.selectedIds.includes(id)) store.selectedIds.push(id);
    } else {
      store.selectedIds = store.selectedIds.filter(selectedId => selectedId !== id);
    }
    persistNow();
    renderComparison();
  });
  function saveDisplayChange() {
    if (!activeGraph) return;
    persistNow();
    renderMain();
    renderHistory();
    renderComparison();
  }
  $('graphColor').addEventListener('change', () => {
    if (!activeGraph) return;
    activeGraph.color = COLOR_KEYS.includes(controls.color.value) ? controls.color.value : 'teal';
    saveDisplayChange();
  });
  $('graphGrid').addEventListener('change', () => { if (activeGraph) { activeGraph.gridlines = controls.grid.checked; saveDisplayChange(); } });
  $('graphTickLabels').addEventListener('change', () => { if (activeGraph) { activeGraph.tickLabels = controls.tickLabels.checked; saveDisplayChange(); } });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !panel.hidden) { closeGraph(); toggle.focus(); }
  });

  canvas.addEventListener('pointerdown', event => {
    if (event.button !== undefined && event.button !== 0) return;
    dragging = { id: event.pointerId, x: event.clientX, y: event.clientY };
    canvas.setPointerCapture(event.pointerId);
  });
  canvas.addEventListener('pointermove', event => {
    if (!dragging || dragging.id !== event.pointerId) return;
    const dx = event.clientX - dragging.x;
    const dy = event.clientY - dragging.y;
    dragging.x = event.clientX;
    dragging.y = event.clientY;
    panByPixels(dx, dy);
  });
  canvas.addEventListener('pointerup', stopDragging);
  canvas.addEventListener('pointercancel', stopDragging);
  canvas.addEventListener('wheel', event => {
    event.preventDefault();
    const rect = canvas.getBoundingClientRect();
    zoom(event.deltaY < 0 ? 1.12 : 1 / 1.12, event.clientX - rect.left, event.clientY - rect.top);
  }, { passive: false });
  canvas.addEventListener('keydown', event => {
    if (event.key === 'Home') { event.preventDefault(); resetView(); }
    else if (event.key === '+' || event.key === '=') { event.preventDefault(); zoom(1.25); }
    else if (event.key === '-' || event.key === '−') { event.preventDefault(); zoom(0.8); }
    else if (event.key.startsWith('Arrow')) {
      event.preventDefault();
      if (event.key === 'ArrowLeft') panByPixels(40, 0);
      if (event.key === 'ArrowRight') panByPixels(-40, 0);
      if (event.key === 'ArrowUp') panByPixels(0, 40);
      if (event.key === 'ArrowDown') panByPixels(0, -40);
      if (activeGraph) { persistNow(); renderHistory(); renderComparison(); }
    }
  });
  if (typeof ResizeObserver === 'function') new ResizeObserver(() => { renderMain(); drawComparisonCanvases(); }).observe(canvas);
  else window.addEventListener('resize', () => { renderMain(); drawComparisonCanvases(); });
  const angleButton = $('angle');
  if (angleButton && typeof MutationObserver === 'function') {
    new MutationObserver(() => { renderMain(); drawComparisonCanvases(); }).observe(angleButton, { childList: true, characterData: true, subtree: true });
  }
  if (typeof matchMedia === 'function') {
    matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', () => { renderMain(); renderHistory(); renderComparison(); });
  }

  loadState();
  if (!activeGraph) {
    currentExpression = input.value.trim() || 'x^2';
    input.value = currentExpression;
    try { curve = parse(currentExpression).tree; }
    catch (_) { curve = null; }
    populateDefaults();
  }
  syncMode();
  renderHistory();
  renderComparison();
  updateTitle();
  setRangeStatus();
  renderMain();
})();
