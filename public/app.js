(() => {
  'use strict';

  // ---- State ----
  const state = {
    baseUrl: localStorage.getItem('elastic_baseUrl') || '',
    apiKey: localStorage.getItem('elastic_apiKey') || '',
    connected: false,
    indices: [],
    selectedIndex: null,
    selectedIndices: new Set(),
    multiSelectMode: false,
    indexTypeFilter: 'all',
    schema: null,
    builderClauses: [],
    history: JSON.parse(localStorage.getItem('elastic_history') || '[]'),
    lastResult: null,
    lastResultData: null,
    viewMode: 'json',
    tableSortCol: null,
    tableSortDir: 'asc',
    resultSearchTerm: '',
  };

  // ---- DOM refs ----
  const $ = (sel) => document.querySelector(sel);
  const $$ = (sel) => document.querySelectorAll(sel);

  const dom = {
    btnConnection: $('#btn-connection'),
    connectionPanel: $('#connection-panel'),
    btnCloseConnection: $('#btn-close-connection'),
    inputBaseUrl: $('#input-base-url'),
    inputApiKey: $('#input-api-key'),
    btnToggleKey: $('#btn-toggle-key'),
    btnConnect: $('#btn-connect'),
    btnDisconnect: $('#btn-disconnect'),
    connectionStatus: $('#connection-status'),
    statusDot: $('#status-dot'),
    indexFilter: $('#index-filter'),
    indexList: $('#index-list'),
    httpMethod: $('#http-method'),
    queryPath: $('#query-path'),
    pathPrefix: $('#path-prefix'),
    queryBody: $('#query-body'),
    btnExecute: $('#btn-execute'),
    btnHistory: $('#btn-history'),
    historyPanel: $('#history-panel'),
    btnCloseHistory: $('#btn-close-history'),
    btnClearHistory: $('#btn-clear-history'),
    historyList: $('#history-list'),
    resultStatus: $('#result-status'),
    resultTime: $('#result-time'),
    resultHits: $('#result-hits'),
    resultsContainer: $('#results-container'),
    btnCopyResult: $('#btn-copy-result'),
    btnDownloadResult: $('#btn-download-result'),
    toggleWrap: $('#toggle-wrap'),
    toggleCollapse: $('#toggle-collapse'),
    schemaPanel: $('#schema-panel'),
    schemaIndexName: $('#schema-index-name'),
    btnCloseSchema: $('#btn-close-schema'),
    schemaFilter: $('#schema-filter'),
    schemaTree: $('#schema-tree'),
    builderEmpty: $('#builder-empty'),
    builderContent: $('#builder-content'),
    builderField: $('#builder-field'),
    builderCondition: $('#builder-condition'),
    builderValue: $('#builder-value'),
    builderValue2: $('#builder-value2'),
    builderValueLabel: $('#builder-value-label'),
    builderValue2Label: $('#builder-value2-label'),
    btnAddClause: $('#btn-add-clause'),
    builderClauses: $('#builder-clauses'),
    builderBool: $('#builder-bool'),
    builderSize: $('#builder-size'),
    btnBuildQuery: $('#btn-build-query'),
    templatesGrid: $('#templates-grid'),
    sidebarResize: $('#sidebar-resize'),
    sidebar: $('#sidebar'),
    convertSource: $('#convert-source'),
    convertInput: $('#convert-input'),
    btnConvert: $('#btn-convert'),
    btnConvertCopy: $('#btn-convert-copy'),
    convertOutput: $('#convert-output'),
    indexSelectionBar: $('#index-selection-bar'),
    selectionCount: $('#selection-count'),
    btnMultiMode: $('#btn-multi-mode'),
    btnQuerySelected: $('#btn-query-selected'),
    btnSelectAllVisible: $('#btn-select-all-visible'),
    btnClearSelection: $('#btn-clear-selection'),
    passthroughStatus: $('#passthrough-status'),
    btnExportHistoryJson: $('#btn-export-history-json'),
    btnExportHistoryCsv: $('#btn-export-history-csv'),
    resultSearch: $('#result-search'),
    resultSearchCount: $('#result-search-count'),
    queryResize: $('#query-resize'),
  };

  // ---- Proxy fetch ----
  async function elasticFetch(path, { method = 'GET', body = null } = {}) {
    const opts = {
      method,
      headers: {
        'x-elastic-api-key': state.apiKey,
        'x-elastic-base-url': state.baseUrl,
        'Content-Type': 'application/json',
      },
    };
    if (body && method !== 'GET' && method !== 'HEAD') {
      opts.body = typeof body === 'string' ? body : JSON.stringify(body);
    }
    const cleanPath = path.startsWith('/') ? path.slice(1) : path;
    const res = await fetch(`/proxy/${cleanPath}`, opts);
    const text = await res.text();
    let json;
    try { json = JSON.parse(text); } catch { json = text; }
    return { status: res.status, ok: res.ok, data: json };
  }

  // ---- Connection ----
  function loadSavedConnection() {
    dom.inputBaseUrl.value = state.baseUrl;
    dom.inputApiKey.value = state.apiKey;
  }

  function saveConnection() {
    state.baseUrl = dom.inputBaseUrl.value.trim().replace(/\/+$/, '');
    state.apiKey = dom.inputApiKey.value.trim();
    localStorage.setItem('elastic_baseUrl', state.baseUrl);
    localStorage.setItem('elastic_apiKey', state.apiKey);
  }

  function setConnected(connected) {
    state.connected = connected;
    dom.statusDot.className = `status-dot ${connected ? 'connected' : 'disconnected'}`;
  }

  async function connect() {
    saveConnection();
    if (!state.baseUrl || !state.apiKey) {
      dom.connectionStatus.textContent = 'Please enter both fields';
      dom.connectionStatus.style.color = 'var(--red)';
      return;
    }
    dom.connectionStatus.textContent = 'Connecting...';
    dom.connectionStatus.style.color = 'var(--text-muted)';
    dom.btnConnect.classList.add('loading');
    dom.btnConnect.disabled = true;

    try {
      const res = await elasticFetch('_resolve/index/*?expand_wildcards=all');
      if (!res.ok) throw new Error(typeof res.data === 'object' ? JSON.stringify(res.data) : res.data);

      const data = res.data;
      const all = [];
      if (data.indices) data.indices.forEach(i => all.push({ name: i.name, type: 'index' }));
      if (data.aliases) data.aliases.forEach(a => all.push({ name: a.name, type: 'alias' }));
      if (data.data_streams) data.data_streams.forEach(d => all.push({ name: d.name, type: 'data-stream' }));
      all.sort((a, b) => a.name.localeCompare(b.name));

      state.indices = all;
      setConnected(true);
      renderIndices();
      dom.connectionStatus.textContent = `Connected - ${all.length} indices loaded`;
      dom.connectionStatus.style.color = 'var(--green)';

      fetch('/configure', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ apiKey: state.apiKey, baseUrl: state.baseUrl }),
      }).then(() => {
        dom.passthroughStatus.innerHTML =
          'Passthrough active at <code>/api/&lt;path&gt;</code>';
        startApiHistoryPolling();
      }).catch(() => {});
    } catch (err) {
      setConnected(false);
      dom.connectionStatus.textContent = `Error: ${err.message}`;
      dom.connectionStatus.style.color = 'var(--red)';
    } finally {
      dom.btnConnect.classList.remove('loading');
      dom.btnConnect.disabled = false;
    }
  }

  function disconnect() {
    setConnected(false);
    state.indices = [];
    state.selectedIndex = null;
    state.selectedIndices.clear();
    state.schema = null;
    dom.indexList.innerHTML = '<div class="empty-state">Connect to load indices</div>';
    dom.connectionStatus.textContent = 'Disconnected';
    dom.connectionStatus.style.color = 'var(--text-muted)';
    dom.passthroughStatus.innerHTML = '';
    stopApiHistoryPolling();
    updateSelectionBar();
    resetBuilder();
  }

  // ---- Indices ----
  function renderIndices() {
    const textFilter = (dom.indexFilter.value || '').toLowerCase();
    const typeFilter = state.indexTypeFilter;

    let filtered = state.indices;
    if (typeFilter !== 'all') {
      filtered = filtered.filter(i => i.type === typeFilter);
    }
    if (textFilter) {
      filtered = filtered.filter(i => i.name.toLowerCase().includes(textFilter));
    }

    if (filtered.length === 0) {
      dom.indexList.innerHTML = '<div class="empty-state">No matching indices</div>';
      return;
    }

    const fragment = document.createDocumentFragment();
    for (const idx of filtered) {
      const el = document.createElement('div');
      const isSelected = state.selectedIndex === idx.name;
      const isMulti = state.selectedIndices.has(idx.name);
      el.className = `index-item${isSelected ? ' selected' : ''}${isMulti ? ' multi-selected' : ''}`;
      el.dataset.name = idx.name;
      el.dataset.type = idx.type;

      if (state.multiSelectMode) {
        const cb = document.createElement('input');
        cb.type = 'checkbox';
        cb.className = 'multi-check';
        cb.checked = isMulti;
        cb.addEventListener('change', () => toggleMultiSelect(idx.name));
        el.appendChild(cb);
      }

      const badge = document.createElement('span');
      badge.className = `index-type ${idx.type}`;
      badge.textContent = idx.type === 'data-stream' ? 'DS' : idx.type.slice(0, 3).toUpperCase();

      const nameSpan = document.createElement('span');
      nameSpan.textContent = idx.name;
      nameSpan.style.overflow = 'hidden';
      nameSpan.style.textOverflow = 'ellipsis';

      el.appendChild(badge);
      el.appendChild(nameSpan);
      el.addEventListener('click', (e) => {
        if (e.target.classList.contains('multi-check')) return;
        if (state.multiSelectMode || e.ctrlKey || e.metaKey) {
          toggleMultiSelect(idx.name);
        } else {
          selectIndex(idx.name);
        }
      });
      el.addEventListener('dblclick', () => showSchema(idx.name));
      fragment.appendChild(el);
    }

    dom.indexList.innerHTML = '';
    dom.indexList.appendChild(fragment);
  }

  function selectIndex(name) {
    state.selectedIndex = name;
    state.selectedIndices.clear();
    dom.queryPath.value = `${name}/_search`;
    dom.pathPrefix.textContent = '/';
    updateSelectionBar();
    renderIndices();
    loadSchemaForBuilder(name);
  }

  function toggleMultiSelect(name) {
    if (state.selectedIndices.has(name)) {
      state.selectedIndices.delete(name);
    } else {
      state.selectedIndices.add(name);
    }
    if (state.selectedIndices.size > 0) {
      state.selectedIndex = null;
    }
    updateSelectionBar();
    renderIndices();
  }

  function updateSelectionBar() {
    const count = state.selectedIndices.size;
    if (count > 0 || state.multiSelectMode) {
      dom.indexSelectionBar.classList.remove('hidden');
      dom.selectionCount.textContent = `${count} selected`;
    } else {
      dom.indexSelectionBar.classList.add('hidden');
    }
  }

  function querySelectedIndices() {
    if (state.selectedIndices.size === 0) return;
    const joined = [...state.selectedIndices].join(',');
    dom.queryPath.value = `${joined}/_search`;
    dom.httpMethod.value = 'POST';
  }

  function selectAllVisible() {
    const textFilter = dom.indexFilter.value.trim().toLowerCase();
    let filtered = state.indices;
    if (state.indexTypeFilter !== 'all') {
      filtered = filtered.filter(i => i.type === state.indexTypeFilter);
    }
    if (textFilter) {
      filtered = filtered.filter(i => i.name.toLowerCase().includes(textFilter));
    }
    for (const idx of filtered) {
      state.selectedIndices.add(idx.name);
    }
    state.selectedIndex = null;
    updateSelectionBar();
    renderIndices();
  }

  // ---- Schema ----
  async function loadSchemaForBuilder(indexName) {
    try {
      const res = await elasticFetch(`${indexName}/_mapping`);
      if (!res.ok) return;

      const data = res.data;
      const firstKey = Object.keys(data)[0];
      if (!firstKey) return;

      const mappings = data[firstKey].mappings;
      const fields = flattenMappings(mappings.properties || {});
      state.schema = fields;

      dom.builderEmpty.classList.add('hidden');
      dom.builderContent.classList.remove('hidden');

      dom.builderField.innerHTML = '<option value="">Select field...</option>';
      for (const f of fields) {
        const opt = document.createElement('option');
        opt.value = f.path;
        opt.textContent = `${f.path} (${f.type})`;
        dom.builderField.appendChild(opt);
      }
    } catch {}
  }

  function flattenMappings(props, prefix = '') {
    const fields = [];
    for (const [key, val] of Object.entries(props)) {
      const path = prefix ? `${prefix}.${key}` : key;
      if (val.properties) {
        fields.push({ path, type: val.type || 'object' });
        fields.push(...flattenMappings(val.properties, path));
      } else {
        fields.push({ path, type: val.type || 'unknown' });
      }
    }
    return fields;
  }

  async function showSchema(indexName) {
    dom.schemaIndexName.textContent = indexName;
    dom.schemaPanel.classList.remove('hidden');

    const res = await elasticFetch(`${indexName}/_mapping`);
    if (!res.ok) {
      dom.schemaTree.innerHTML = '<div class="empty-state">Failed to load schema</div>';
      return;
    }

    const data = res.data;
    const firstKey = Object.keys(data)[0];
    if (!firstKey) return;

    const mappings = data[firstKey].mappings;
    renderSchemaTree(mappings.properties || {}, dom.schemaTree);
  }

  function renderSchemaTree(props, container, filter = '') {
    container.innerHTML = '';
    const f = filter.toLowerCase();
    for (const [key, val] of Object.entries(props).sort(([a], [b]) => a.localeCompare(b))) {
      if (f && !key.toLowerCase().includes(f) && !(val.properties && hasMatchingChild(val.properties, f))) continue;

      const row = document.createElement('div');
      row.className = 'schema-field';

      const nameSpan = document.createElement('span');
      nameSpan.className = 'schema-field-name';
      nameSpan.textContent = key;

      const typeSpan = document.createElement('span');
      typeSpan.className = `schema-field-type ${val.type || 'object'}`;
      typeSpan.textContent = val.type || 'object';

      row.appendChild(nameSpan);
      row.appendChild(typeSpan);

      row.addEventListener('click', (e) => {
        e.stopPropagation();
        const fullPath = getFullPath(row);
        dom.builderField.value = fullPath;
        dom.schemaPanel.classList.add('hidden');
      });

      container.appendChild(row);

      if (val.properties) {
        const children = document.createElement('div');
        children.className = 'schema-children';
        renderSchemaTree(val.properties, children, f);
        container.appendChild(children);
      }
    }
  }

  function hasMatchingChild(props, filter) {
    for (const [key, val] of Object.entries(props)) {
      if (key.toLowerCase().includes(filter)) return true;
      if (val.properties && hasMatchingChild(val.properties, filter)) return true;
    }
    return false;
  }

  function getFullPath(fieldEl) {
    const parts = [fieldEl.querySelector('.schema-field-name').textContent];
    let parent = fieldEl.parentElement;
    while (parent && parent.classList.contains('schema-children')) {
      const prevField = parent.previousElementSibling;
      if (prevField && prevField.classList.contains('schema-field')) {
        parts.unshift(prevField.querySelector('.schema-field-name').textContent);
      }
      parent = parent.parentElement;
    }
    return parts.join('.');
  }

  // ---- Builder ----
  function resetBuilder() {
    state.builderClauses = [];
    dom.builderClauses.innerHTML = '';
    dom.builderEmpty.classList.remove('hidden');
    dom.builderContent.classList.add('hidden');
  }

  function addClause() {
    const field = dom.builderField.value;
    const condition = dom.builderCondition.value;
    const value = dom.builderValue.value;
    const value2 = dom.builderValue2.value;

    if (!field) return;
    if (condition !== 'exists' && !value) return;

    const clause = { field, condition, value, value2 };
    state.builderClauses.push(clause);
    renderClauses();
    dom.builderValue.value = '';
    dom.builderValue2.value = '';
  }

  function renderClauses() {
    dom.builderClauses.innerHTML = '';
    state.builderClauses.forEach((c, i) => {
      const el = document.createElement('div');
      el.className = 'clause-item';

      let display = '';
      if (c.condition === 'exists') {
        display = `<span class="clause-field">${esc(c.field)}</span> <span class="clause-op">exists</span>`;
      } else if (c.condition === 'range_between') {
        display = `<span class="clause-field">${esc(c.field)}</span> <span class="clause-op">between</span> <span class="clause-val">${esc(c.value)}</span> <span class="clause-op">and</span> <span class="clause-val">${esc(c.value2)}</span>`;
      } else {
        display = `<span class="clause-field">${esc(c.field)}</span> <span class="clause-op">${esc(c.condition)}</span> <span class="clause-val">${esc(c.value)}</span>`;
      }

      el.innerHTML = display + `<button class="btn-remove" data-idx="${i}">&times;</button>`;
      dom.builderClauses.appendChild(el);
    });

    dom.builderClauses.querySelectorAll('.btn-remove').forEach(btn => {
      btn.addEventListener('click', () => {
        state.builderClauses.splice(parseInt(btn.dataset.idx), 1);
        renderClauses();
      });
    });
  }

  function buildQuery() {
    if (state.builderClauses.length === 0) return;

    const boolType = dom.builderBool.value;
    const size = parseInt(dom.builderSize.value) || 10;

    const clauses = state.builderClauses.map(c => {
      switch (c.condition) {
        case 'match': return { match: { [c.field]: c.value } };
        case 'term': return { term: { [c.field]: tryParseValue(c.value) } };
        case 'range_gte': return { range: { [c.field]: { gte: tryParseValue(c.value) } } };
        case 'range_lte': return { range: { [c.field]: { lte: tryParseValue(c.value) } } };
        case 'range_between': return { range: { [c.field]: { gte: tryParseValue(c.value), lte: tryParseValue(c.value2) } } };
        case 'exists': return { exists: { field: c.field } };
        case 'wildcard': return { wildcard: { [c.field]: { value: c.value } } };
        case 'prefix': return { prefix: { [c.field]: { value: c.value } } };
        default: return { match: { [c.field]: c.value } };
      }
    });

    const query = {
      size,
      query: { bool: { [boolType]: clauses } },
    };

    const formatted = JSON.stringify(query, null, 2);
    dom.queryBody.value = formatted;
    switchTab('body');
  }

  function tryParseValue(v) {
    if (v === 'true') return true;
    if (v === 'false') return false;
    if (v === 'null') return null;
    const n = Number(v);
    if (!isNaN(n) && v.trim() !== '') return n;
    return v;
  }

  // ---- KQL / Splunk Converter ----
  function convertQuery() {
    const source = dom.convertSource.value;
    const input = dom.convertInput.value.trim();

    if (!input) {
      dom.convertOutput.textContent = '';
      return;
    }

    try {
      let result;
      if (source === 'kql') {
        result = convertKQL(input);
      } else {
        result = convertSplunk(input);
      }
      dom.convertOutput.textContent = JSON.stringify(result, null, 2);
      dom.convertOutput.classList.remove('error');
    } catch (err) {
      dom.convertOutput.textContent = `Conversion error: ${err.message}`;
      dom.convertOutput.classList.add('error');
    }
  }

  function convertKQL(input) {
    const tokens = tokenizeKQL(input);
    const clause = parseKQLExpr(tokens, 0);
    return { query: clause.node };
  }

  function tokenizeKQL(input) {
    const tokens = [];
    let i = 0;
    while (i < input.length) {
      if (/\s/.test(input[i])) { i++; continue; }

      if (input[i] === '(' ) { tokens.push({ type: 'LPAREN' }); i++; continue; }
      if (input[i] === ')' ) { tokens.push({ type: 'RPAREN' }); i++; continue; }

      if (input[i] === '"') {
        let str = '';
        i++;
        while (i < input.length && input[i] !== '"') {
          if (input[i] === '\\' && i + 1 < input.length) { str += input[++i]; }
          else { str += input[i]; }
          i++;
        }
        i++;
        tokens.push({ type: 'STRING', value: str });
        continue;
      }

      if (input.slice(i, i + 3).toUpperCase() === 'AND' && /[\s(]/.test(input[i + 3] || ' ')) {
        tokens.push({ type: 'AND' }); i += 3; continue;
      }
      if (input.slice(i, i + 2).toUpperCase() === 'OR' && /[\s(]/.test(input[i + 2] || ' ')) {
        tokens.push({ type: 'OR' }); i += 2; continue;
      }
      if (input.slice(i, i + 3).toUpperCase() === 'NOT' && /[\s(]/.test(input[i + 3] || ' ')) {
        tokens.push({ type: 'NOT' }); i += 3; continue;
      }

      if (input[i] === ':') { tokens.push({ type: 'COLON' }); i++; continue; }
      if (input.slice(i, i + 2) === '>=') { tokens.push({ type: 'OP', value: '>=' }); i += 2; continue; }
      if (input.slice(i, i + 2) === '<=') { tokens.push({ type: 'OP', value: '<=' }); i += 2; continue; }
      if (input[i] === '>') { tokens.push({ type: 'OP', value: '>' }); i++; continue; }
      if (input[i] === '<') { tokens.push({ type: 'OP', value: '<' }); i++; continue; }

      let word = '';
      while (i < input.length && !/[\s():>"<=]/.test(input[i])) {
        word += input[i]; i++;
      }
      if (word) tokens.push({ type: 'WORD', value: word });
    }
    return tokens;
  }

  function parseKQLExpr(tokens, pos) {
    let left = parseKQLUnary(tokens, pos);
    pos = left.pos;

    while (pos < tokens.length) {
      const tok = tokens[pos];
      if (tok.type === 'AND') {
        pos++;
        const right = parseKQLUnary(tokens, pos);
        pos = right.pos;
        left = { node: { bool: { must: [left.node, right.node] } }, pos };
      } else if (tok.type === 'OR') {
        pos++;
        const right = parseKQLUnary(tokens, pos);
        pos = right.pos;
        left = { node: { bool: { should: [left.node, right.node], minimum_should_match: 1 } }, pos };
      } else {
        break;
      }
    }
    return left;
  }

  function parseKQLUnary(tokens, pos) {
    if (pos < tokens.length && tokens[pos].type === 'NOT') {
      pos++;
      const inner = parseKQLUnary(tokens, pos);
      return { node: { bool: { must_not: [inner.node] } }, pos: inner.pos };
    }
    if (pos < tokens.length && tokens[pos].type === 'LPAREN') {
      pos++;
      const inner = parseKQLExpr(tokens, pos);
      pos = inner.pos;
      if (pos < tokens.length && tokens[pos].type === 'RPAREN') pos++;
      return { node: inner.node, pos };
    }
    return parseKQLAtom(tokens, pos);
  }

  function parseKQLAtom(tokens, pos) {
    if (pos >= tokens.length) throw new Error('Unexpected end of KQL expression');
    const fieldTok = tokens[pos];
    if (fieldTok.type !== 'WORD' && fieldTok.type !== 'STRING') {
      throw new Error(`Expected field name, got ${fieldTok.type}`);
    }
    const field = fieldTok.value;
    pos++;

    if (pos >= tokens.length) {
      return { node: { match: { _all: field } }, pos };
    }

    const opTok = tokens[pos];
    if (opTok.type === 'COLON') {
      pos++;
      if (pos >= tokens.length) throw new Error('Expected value after ":"');
      const valTok = tokens[pos];
      pos++;
      const val = valTok.value;

      if (val === '*') return { node: { exists: { field } }, pos };
      if (val && val.includes('*')) return { node: { wildcard: { [field]: { value: val } } }, pos };
      if (valTok.type === 'STRING') return { node: { match_phrase: { [field]: val } }, pos };
      return { node: { match: { [field]: val } }, pos };
    }

    if (opTok.type === 'OP') {
      pos++;
      if (pos >= tokens.length) throw new Error('Expected value after operator');
      const valTok = tokens[pos];
      pos++;
      const val = tryParseValue(valTok.value);
      const rangeOp = { '>': 'gt', '>=': 'gte', '<': 'lt', '<=': 'lte' }[opTok.value];
      return { node: { range: { [field]: { [rangeOp]: val } } }, pos };
    }

    return { node: { match: { _all: field } }, pos };
  }

  function convertSplunk(input) {
    const lines = input.split('|').map(s => s.trim()).filter(Boolean);
    if (lines.length === 0) throw new Error('Empty query');

    let searchPart = lines[0];
    if (searchPart.toLowerCase().startsWith('search ')) {
      searchPart = searchPart.slice(7).trim();
    }

    const result = {};
    const musts = [];
    const mustNots = [];
    let indexName = null;

    const searchTokens = tokenizeSplunkSearch(searchPart);
    for (const tok of searchTokens) {
      if (tok.field === 'index') {
        indexName = tok.value;
        continue;
      }
      if (tok.field === 'sourcetype' || tok.field === 'source') {
        musts.push({ term: { [tok.field]: tok.value } });
        continue;
      }
      if (tok.negate) {
        mustNots.push(buildSplunkClause(tok));
      } else if (tok.type === 'or_group') {
        const should = tok.items.map(buildSplunkClause);
        musts.push({ bool: { should, minimum_should_match: 1 } });
      } else {
        musts.push(buildSplunkClause(tok));
      }
    }

    if (musts.length === 1 && mustNots.length === 0) {
      result.query = musts[0];
    } else if (musts.length > 0 || mustNots.length > 0) {
      result.query = { bool: {} };
      if (musts.length > 0) result.query.bool.must = musts;
      if (mustNots.length > 0) result.query.bool.must_not = mustNots;
    } else {
      result.query = { match_all: {} };
    }

    for (let p = 1; p < lines.length; p++) {
      const pipe = lines[p].trim();
      const cmd = pipe.split(/\s+/)[0].toLowerCase();
      const args = pipe.slice(cmd.length).trim();

      if (cmd === 'head') {
        result.size = parseInt(args) || 10;
      } else if (cmd === 'sort') {
        const sortFields = args.split(',').map(s => s.trim()).filter(Boolean);
        result.sort = sortFields.map(sf => {
          if (sf.startsWith('-')) return { [sf.slice(1)]: 'desc' };
          if (sf.startsWith('+')) return { [sf.slice(1)]: 'asc' };
          return { [sf]: 'asc' };
        });
      } else if (cmd === 'table' || cmd === 'fields') {
        const fieldList = args.split(',').map(s => s.trim()).filter(Boolean);
        if (fieldList.length > 0) result._source = fieldList;
      } else if (cmd === 'stats') {
        const statsMatch = args.match(/^(\w+)(?:\(([^)]*)\))?\s+by\s+(\S+)/i);
        if (statsMatch) {
          const func = statsMatch[1].toLowerCase();
          const aggField = statsMatch[2] || null;
          const byField = statsMatch[3];
          result.size = 0;
          result.aggs = {};
          if (func === 'count') {
            result.aggs[`by_${byField}`] = { terms: { field: byField, size: 20 } };
          } else if (['avg', 'sum', 'min', 'max'].includes(func) && aggField) {
            result.aggs[`by_${byField}`] = {
              terms: { field: byField, size: 20 },
              aggs: { [`${func}_${aggField}`]: { [func]: { field: aggField } } },
            };
          }
        }
      } else if (cmd === 'where') {
        const whereClause = parseSplunkWhere(args);
        if (whereClause) {
          if (!result.query.bool) result.query = { bool: { must: [result.query] } };
          if (!result.query.bool.must) result.query.bool.must = [];
          result.query.bool.must.push(whereClause);
        }
      }
    }

    if (indexName && state.selectedIndex !== indexName) {
      result._comment = `Target index: ${indexName}`;
    }

    return result;
  }

  function tokenizeSplunkSearch(search) {
    const tokens = [];
    const parts = splitRespectingQuotes(search);

    let i = 0;
    while (i < parts.length) {
      const part = parts[i];

      if (i + 1 < parts.length && parts[i + 1] === 'OR') {
        const group = [part];
        while (i + 1 < parts.length && parts[i + 1] === 'OR') {
          i += 2;
          if (i < parts.length) group.push(parts[i]);
        }
        tokens.push({ type: 'or_group', items: group.map(parseSplunkPair) });
        i++;
        continue;
      }

      tokens.push(parseSplunkPair(part));
      i++;
    }

    return tokens;
  }

  function splitRespectingQuotes(str) {
    const parts = [];
    let current = '';
    let inQuote = false;
    let quoteChar = '';
    for (let i = 0; i < str.length; i++) {
      const ch = str[i];
      if (inQuote) {
        current += ch;
        if (ch === quoteChar) inQuote = false;
      } else if (ch === '"' || ch === "'") {
        inQuote = true;
        quoteChar = ch;
        current += ch;
      } else if (/\s/.test(ch)) {
        if (current) { parts.push(current); current = ''; }
      } else {
        current += ch;
      }
    }
    if (current) parts.push(current);
    return parts;
  }

  function parseSplunkPair(part) {
    const negateMatch = part.match(/^(\w[\w.]*)!=(.+)$/);
    if (negateMatch) {
      return { field: negateMatch[1], value: stripQuotes(negateMatch[2]), negate: true };
    }

    const rangeMatch = part.match(/^(\w[\w.]*)(>=|<=|>|<)(.+)$/);
    if (rangeMatch) {
      return { field: rangeMatch[1], op: rangeMatch[2], value: stripQuotes(rangeMatch[3]) };
    }

    const eqMatch = part.match(/^(\w[\w.]*)=(.+)$/);
    if (eqMatch) {
      return { field: eqMatch[1], value: stripQuotes(eqMatch[2]) };
    }

    return { freetext: stripQuotes(part) };
  }

  function stripQuotes(s) {
    if ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))) {
      return s.slice(1, -1);
    }
    return s;
  }

  function buildSplunkClause(tok) {
    if (tok.freetext) {
      return { query_string: { query: tok.freetext } };
    }
    if (tok.op) {
      const rangeOp = { '>': 'gt', '>=': 'gte', '<': 'lt', '<=': 'lte' }[tok.op];
      return { range: { [tok.field]: { [rangeOp]: tryParseValue(tok.value) } } };
    }
    if (tok.value && tok.value.includes('*')) {
      return { wildcard: { [tok.field]: { value: tok.value } } };
    }
    return { term: { [tok.field]: tryParseValue(tok.value) } };
  }

  function parseSplunkWhere(expr) {
    const m = expr.match(/^(\w[\w.]*)\s*(!=|>=|<=|>|<|=)\s*(.+)$/);
    if (!m) return null;
    const [, field, op, rawVal] = m;
    const val = tryParseValue(stripQuotes(rawVal.trim()));
    if (op === '=') return { term: { [field]: val } };
    if (op === '!=') return { bool: { must_not: [{ term: { [field]: val } }] } };
    const rangeOp = { '>': 'gt', '>=': 'gte', '<': 'lt', '<=': 'lte' }[op];
    return { range: { [field]: { [rangeOp]: val } } };
  }

  // ---- Execute ----
  async function execute() {
    if (!state.connected) {
      dom.resultStatus.textContent = 'Not connected';
      dom.resultStatus.style.color = 'var(--red)';
      return;
    }

    const method = dom.httpMethod.value;
    const path = dom.queryPath.value.trim();
    const bodyText = dom.queryBody.value.trim();

    if (!path) return;

    dom.btnExecute.classList.add('loading');
    dom.btnExecute.disabled = true;
    dom.resultStatus.textContent = 'Loading...';
    dom.resultStatus.style.color = 'var(--text-muted)';
    dom.resultTime.textContent = '';
    dom.resultHits.textContent = '';

    const start = performance.now();

    try {
      let body = null;
      if (bodyText && method !== 'GET') {
        try { body = JSON.parse(bodyText); } catch { body = bodyText; }
      }

      const res = await elasticFetch(path, { method, body });
      const elapsed = Math.round(performance.now() - start);

      state.lastResult = typeof res.data === 'object' ? JSON.stringify(res.data, null, 2) : res.data;
      state.lastResultData = res.data;

      dom.resultStatus.textContent = `${res.status}`;
      dom.resultStatus.style.color = res.ok ? 'var(--green)' : 'var(--red)';
      dom.resultTime.textContent = `${elapsed}ms`;

      if (typeof res.data === 'object' && res.data.hits) {
        const total = res.data.hits.total;
        const count = typeof total === 'object' ? total.value : total;
        const relation = typeof total === 'object' ? total.relation : 'eq';
        const returned = Array.isArray(res.data.hits.hits) ? res.data.hits.hits.length : 0;
        const prefix = relation === 'gte' ? '>' : '';
        if (count != null) {
          if (returned < count) {
            dom.resultHits.textContent = `${returned} of ${prefix}${count.toLocaleString()} hits`;
          } else {
            dom.resultHits.textContent = `${prefix}${count.toLocaleString()} hits`;
          }
        }
      }

      renderCurrentView();
      addToHistory(method, path, bodyText, res.status, elapsed);
    } catch (err) {
      dom.resultStatus.textContent = 'Error';
      dom.resultStatus.style.color = 'var(--red)';
      dom.resultsContainer.innerHTML = `<div class="empty-state">${esc(err.message)}</div>`;
    } finally {
      dom.btnExecute.classList.remove('loading');
      dom.btnExecute.disabled = false;
    }
  }

  // ---- View mode dispatch ----
  function renderCurrentView() {
    if (!state.lastResultData) return;
    if (state.viewMode === 'table') {
      renderTableView(state.lastResultData, state.resultSearchTerm);
    } else {
      renderJsonView(state.lastResultData);
      if (state.resultSearchTerm) {
        highlightJsonMatches(state.resultSearchTerm);
      }
    }
  }

  // ---- JSON Rendering ----
  function renderJsonView(data) {
    if (typeof data === 'string') {
      dom.resultsContainer.textContent = data;
      return;
    }

    const collapseByDefault = dom.toggleCollapse.checked;
    dom.resultsContainer.innerHTML = '';
    const tree = buildJsonTree(data, '', 0, collapseByDefault);
    dom.resultsContainer.appendChild(tree);
  }

  function buildJsonTree(value, key, depth, collapseDefault) {
    const frag = document.createDocumentFragment();

    if (value === null) {
      frag.appendChild(makeSpan('null', 'json-null'));
      return frag;
    }

    if (Array.isArray(value)) {
      if (value.length === 0) {
        frag.appendChild(makeSpan('[]', 'json-bracket'));
        return frag;
      }

      const toggle = document.createElement('span');
      toggle.className = 'json-collapsible' + (collapseDefault && depth > 1 ? ' collapsed' : '');
      toggle.innerHTML = `<span class="json-bracket">[</span> <span class="json-collapsed-preview">${value.length} items...</span>`;
      toggle.addEventListener('click', (e) => { e.stopPropagation(); toggle.classList.toggle('collapsed'); });
      frag.appendChild(toggle);

      const children = document.createElement('div');
      children.className = 'json-children';
      for (let i = 0; i < value.length; i++) {
        const line = document.createElement('div');
        line.appendChild(buildJsonTree(value[i], String(i), depth + 1, collapseDefault));
        if (i < value.length - 1) line.appendChild(makeSpan(',', 'json-bracket'));
        children.appendChild(line);
      }
      frag.appendChild(children);
      frag.appendChild(makeSpan(']', 'json-bracket'));
      return frag;
    }

    if (typeof value === 'object') {
      const keys = Object.keys(value);
      if (keys.length === 0) {
        frag.appendChild(makeSpan('{}', 'json-bracket'));
        return frag;
      }

      const preview = keys.slice(0, 3).join(', ') + (keys.length > 3 ? `, ... (${keys.length})` : '');
      const toggle = document.createElement('span');
      toggle.className = 'json-collapsible' + (collapseDefault && depth > 1 ? ' collapsed' : '');
      toggle.innerHTML = `<span class="json-bracket">{</span> <span class="json-collapsed-preview">${esc(preview)}</span>`;
      toggle.addEventListener('click', (e) => { e.stopPropagation(); toggle.classList.toggle('collapsed'); });
      frag.appendChild(toggle);

      const children = document.createElement('div');
      children.className = 'json-children';
      keys.forEach((k, i) => {
        const line = document.createElement('div');
        line.appendChild(makeSpan(`"${k}"`, 'json-key'));
        line.appendChild(makeSpan(': ', ''));
        line.appendChild(buildJsonTree(value[k], k, depth + 1, collapseDefault));
        if (i < keys.length - 1) line.appendChild(makeSpan(',', 'json-bracket'));
        children.appendChild(line);
      });
      frag.appendChild(children);
      frag.appendChild(makeSpan('}', 'json-bracket'));
      return frag;
    }

    if (typeof value === 'string') {
      const display = value.length > 500 ? value.slice(0, 500) + '...' : value;
      frag.appendChild(makeSpan(`"${esc(display)}"`, 'json-string'));
    } else if (typeof value === 'number') {
      frag.appendChild(makeSpan(String(value), 'json-number'));
    } else if (typeof value === 'boolean') {
      frag.appendChild(makeSpan(String(value), 'json-bool'));
    }

    return frag;
  }

  function makeSpan(text, cls) {
    const s = document.createElement('span');
    if (cls) s.className = cls;
    s.innerHTML = text;
    return s;
  }

  // ---- Table data extraction ----
  function getTableData(data) {
    if (typeof data !== 'object' || data === null) return null;

    let rows;
    if (data.hits && Array.isArray(data.hits.hits)) {
      rows = data.hits.hits.map(hit => {
        const src = hit._source || {};
        const flat = flattenObject(src);
        flat._id = hit._id;
        flat._index = hit._index;
        flat._score = hit._score;
        return flat;
      });
    } else if (Array.isArray(data)) {
      rows = data.map(item => typeof item === 'object' && item !== null ? flattenObject(item) : { value: item });
    } else if (data.aggregations || data.aggs) {
      const aggs = data.aggregations || data.aggs;
      rows = extractAggRows(aggs);
    } else {
      rows = [flattenObject(data)];
    }

    if (rows.length === 0) return null;

    const colSet = new Set();
    rows.forEach(r => Object.keys(r).forEach(k => colSet.add(k)));

    const priorityCols = ['@timestamp', '_id', '_index', '_score'];
    const cols = [
      ...priorityCols.filter(c => colSet.has(c)),
      ...[...colSet].filter(c => !priorityCols.includes(c)).sort(),
    ];

    if (state.tableSortCol && colSet.has(state.tableSortCol)) {
      const sc = state.tableSortCol;
      const dir = state.tableSortDir;
      rows.sort((a, b) => {
        const av = a[sc] ?? '';
        const bv = b[sc] ?? '';
        if (typeof av === 'number' && typeof bv === 'number') return dir === 'asc' ? av - bv : bv - av;
        const cmp = String(av).localeCompare(String(bv));
        return dir === 'asc' ? cmp : -cmp;
      });
    }

    return { rows, cols };
  }

  function cellToString(val) {
    if (val === undefined || val === null) return '';
    if (typeof val === 'object') return JSON.stringify(val);
    return String(val);
  }

  function tableToDelimited(data, delimiter) {
    const td = getTableData(data);
    if (!td) return null;
    const escape = delimiter === '\t'
      ? (v) => v.replace(/[\t\n\r]/g, ' ')
      : (v) => {
          if (v.includes(delimiter) || v.includes('"') || v.includes('\n')) {
            return '"' + v.replace(/"/g, '""') + '"';
          }
          return v;
        };
    const lines = [td.cols.map(escape).join(delimiter)];
    for (const row of td.rows) {
      lines.push(td.cols.map(c => escape(cellToString(row[c]))).join(delimiter));
    }
    return lines.join('\n');
  }

  // ---- Table Rendering ----
  function renderTableView(data, filterTerm = '') {
    const td = getTableData(data);
    if (!td) {
      dom.resultsContainer.innerHTML = '<div class="empty-state">Table view requires results with rows</div>';
      return;
    }

    const { rows, cols } = td;
    const lowerFilter = filterTerm.toLowerCase();

    let displayRows = rows;
    if (lowerFilter) {
      displayRows = rows.filter(row =>
        cols.some(col => {
          const val = row[col];
          return val !== undefined && val !== null && String(val).toLowerCase().includes(lowerFilter);
        })
      );
    }

    if (lowerFilter) {
      dom.resultSearchCount.textContent = `${displayRows.length} of ${rows.length} rows`;
    } else if (!state.resultSearchTerm) {
      dom.resultSearchCount.textContent = '';
    }

    if (lowerFilter && displayRows.length === 0) {
      dom.resultsContainer.innerHTML = '<div class="table-filter-empty">No rows match your search</div>';
      return;
    }

    const wrap = document.createElement('div');
    wrap.className = 'results-table-wrap';

    const table = document.createElement('table');
    table.className = 'results-table';

    const thead = document.createElement('thead');
    const headerRow = document.createElement('tr');
    const numTh = document.createElement('th');
    numTh.className = 'row-num';
    numTh.textContent = '#';
    headerRow.appendChild(numTh);

    for (const col of cols) {
      const th = document.createElement('th');
      let arrow = '';
      if (state.tableSortCol === col) {
        arrow = `<span class="sort-arrow">${state.tableSortDir === 'asc' ? '▲' : '▼'}</span>`;
      }
      th.innerHTML = esc(col) + arrow;
      th.addEventListener('click', () => {
        if (state.tableSortCol === col) {
          state.tableSortDir = state.tableSortDir === 'asc' ? 'desc' : 'asc';
        } else {
          state.tableSortCol = col;
          state.tableSortDir = 'asc';
        }
        renderTableView(data, filterTerm);
      });
      headerRow.appendChild(th);
    }
    thead.appendChild(headerRow);
    table.appendChild(thead);

    const tbody = document.createElement('tbody');
    displayRows.forEach((row, idx) => {
      const tr = document.createElement('tr');
      const numTd = document.createElement('td');
      numTd.className = 'row-num';
      numTd.textContent = idx + 1;
      tr.appendChild(numTd);

      for (const col of cols) {
        const cell = document.createElement('td');
        const val = row[col];
        const strVal = cellToString(val);
        if (val === undefined || val === null) {
          cell.textContent = '-';
          cell.style.color = 'var(--text-dim)';
        } else if (lowerFilter && strVal.toLowerCase().includes(lowerFilter)) {
          cell.innerHTML = highlightText(strVal, filterTerm);
          cell.title = strVal;
        } else if (typeof val === 'object') {
          cell.textContent = JSON.stringify(val);
          cell.title = JSON.stringify(val, null, 2);
        } else {
          cell.textContent = strVal;
          cell.title = strVal;
        }
        cell.addEventListener('click', () => cell.classList.toggle('cell-expanded'));
        tr.appendChild(cell);
      }
      tbody.appendChild(tr);
    });
    table.appendChild(tbody);
    wrap.appendChild(table);

    dom.resultsContainer.innerHTML = '';
    dom.resultsContainer.appendChild(wrap);
  }

  function flattenObject(obj, prefix = '') {
    const result = {};
    for (const [key, val] of Object.entries(obj)) {
      const path = prefix ? `${prefix}.${key}` : key;
      if (val && typeof val === 'object' && !Array.isArray(val)) {
        Object.assign(result, flattenObject(val, path));
      } else {
        result[path] = val;
      }
    }
    return result;
  }

  function extractAggRows(aggs) {
    for (const [, agg] of Object.entries(aggs)) {
      if (agg.buckets && Array.isArray(agg.buckets)) {
        return agg.buckets.map(b => {
          const row = { key: b.key, doc_count: b.doc_count };
          for (const [subKey, subVal] of Object.entries(b)) {
            if (subKey !== 'key' && subKey !== 'doc_count' && typeof subVal === 'object' && subVal !== null) {
              if (subVal.value !== undefined) row[subKey] = subVal.value;
            }
          }
          return row;
        });
      }
    }
    return [flattenObject(aggs)];
  }

  // ---- Results search ----
  function debounce(fn, ms) {
    let timer;
    return (...args) => {
      clearTimeout(timer);
      timer = setTimeout(() => fn(...args), ms);
    };
  }

  function highlightText(text, term) {
    if (!term) return esc(text);
    const lowerText = text.toLowerCase();
    const lowerTerm = term.toLowerCase();
    let result = '';
    let lastIdx = 0;
    let idx = lowerText.indexOf(lowerTerm, lastIdx);
    while (idx !== -1) {
      result += esc(text.slice(lastIdx, idx));
      result += `<mark class="search-highlight">${esc(text.slice(idx, idx + term.length))}</mark>`;
      lastIdx = idx + term.length;
      idx = lowerText.indexOf(lowerTerm, lastIdx);
    }
    result += esc(text.slice(lastIdx));
    return result;
  }

  function highlightJsonMatches(term) {
    dom.resultsContainer.querySelectorAll('mark.search-highlight').forEach(m => {
      const parent = m.parentNode;
      parent.replaceChild(document.createTextNode(m.textContent), m);
      parent.normalize();
    });

    if (!term) {
      dom.resultSearchCount.textContent = '';
      return;
    }

    dom.resultsContainer.querySelectorAll('.json-collapsible.collapsed').forEach(el => {
      el.classList.remove('collapsed');
    });

    const lowerTerm = term.toLowerCase();
    let count = 0;

    const walker = document.createTreeWalker(
      dom.resultsContainer,
      NodeFilter.SHOW_TEXT,
      null
    );

    const textNodes = [];
    while (walker.nextNode()) {
      textNodes.push(walker.currentNode);
    }

    for (const node of textNodes) {
      const text = node.textContent;
      const lowerText = text.toLowerCase();
      if (!lowerText.includes(lowerTerm)) continue;

      const frag = document.createDocumentFragment();
      let lastIdx = 0;
      let searchIdx = lowerText.indexOf(lowerTerm, lastIdx);
      while (searchIdx !== -1) {
        if (searchIdx > lastIdx) {
          frag.appendChild(document.createTextNode(text.slice(lastIdx, searchIdx)));
        }
        const mark = document.createElement('mark');
        mark.className = 'search-highlight';
        mark.textContent = text.slice(searchIdx, searchIdx + term.length);
        frag.appendChild(mark);
        count++;
        lastIdx = searchIdx + term.length;
        searchIdx = lowerText.indexOf(lowerTerm, lastIdx);
      }
      if (lastIdx < text.length) {
        frag.appendChild(document.createTextNode(text.slice(lastIdx)));
      }
      node.parentNode.replaceChild(frag, node);
    }

    dom.resultSearchCount.textContent = count > 0 ? `${count} found` : 'No matches';

    const firstMatch = dom.resultsContainer.querySelector('mark.search-highlight');
    if (firstMatch) {
      firstMatch.scrollIntoView({ block: 'center', behavior: 'smooth' });
    }
  }

  function applyResultSearch() {
    if (!state.lastResultData) return;
    if (state.viewMode === 'json') {
      highlightJsonMatches(state.resultSearchTerm);
    } else {
      renderTableView(state.lastResultData, state.resultSearchTerm);
    }
  }

  // ---- Query area resize ----
  function initQueryResize() {
    const queryArea = document.querySelector('.query-area');
    let startY, startHeight;

    dom.queryResize.addEventListener('mousedown', (e) => {
      startY = e.clientY;
      startHeight = queryArea.offsetHeight;
      dom.queryResize.classList.add('dragging');
      document.body.style.cursor = 'row-resize';
      document.body.style.userSelect = 'none';
      document.addEventListener('mousemove', onMove);
      document.addEventListener('mouseup', onUp);
      e.preventDefault();
    });

    function onMove(e) {
      const delta = e.clientY - startY;
      const newHeight = Math.max(80, Math.min(window.innerHeight * 0.85, startHeight + delta));
      queryArea.style.height = newHeight + 'px';
      queryArea.style.minHeight = 'auto';
      queryArea.style.maxHeight = 'none';
      queryArea.style.flex = 'none';
    }

    function onUp() {
      dom.queryResize.classList.remove('dragging');
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
      document.removeEventListener('mousemove', onMove);
      document.removeEventListener('mouseup', onUp);
    }
  }

  // ---- History ----
  function addToHistory(method, path, body, status, elapsed) {
    const entry = {
      method,
      path,
      body: body || '',
      status,
      elapsed,
      timestamp: Date.now(),
      source: 'ui',
    };
    state.history.unshift(entry);
    if (state.history.length > 500) state.history = state.history.slice(0, 500);
    localStorage.setItem('elastic_history', JSON.stringify(state.history));
  }

  let apiHistoryTimer = null;
  let lastApiHistoryTs = 0;

  function startApiHistoryPolling() {
    if (apiHistoryTimer) return;
    apiHistoryTimer = setInterval(pollApiHistory, 3000);
  }

  function stopApiHistoryPolling() {
    if (apiHistoryTimer) { clearInterval(apiHistoryTimer); apiHistoryTimer = null; }
  }

  async function pollApiHistory() {
    try {
      const res = await fetch(`/api-history?since=${lastApiHistoryTs}`);
      if (!res.ok) return;
      const entries = await res.json();
      if (entries.length === 0) return;

      for (const entry of entries) {
        const isDupe = state.history.some(h =>
          h.timestamp === entry.timestamp && h.path === entry.path && h.source === 'api'
        );
        if (!isDupe) {
          state.history.push(entry);
        }
      }

      state.history.sort((a, b) => b.timestamp - a.timestamp);
      if (state.history.length > 500) state.history = state.history.slice(0, 500);
      localStorage.setItem('elastic_history', JSON.stringify(state.history));

      lastApiHistoryTs = Math.max(lastApiHistoryTs, ...entries.map(e => e.timestamp));

      if (!dom.historyPanel.classList.contains('hidden')) {
        renderHistory();
      }
    } catch {}
  }

  function renderHistory() {
    dom.historyList.innerHTML = '';
    if (state.history.length === 0) {
      dom.historyList.innerHTML = '<div class="empty-state">No history yet</div>';
      return;
    }

    for (const entry of state.history) {
      const el = document.createElement('div');
      el.className = 'history-item';

      const statusClass = entry.status < 400 ? 'ok' : 'err';
      const time = new Date(entry.timestamp).toLocaleString();
      const sourceBadge = entry.source === 'api'
        ? '<span class="history-source api">API</span>'
        : '<span class="history-source ui">UI</span>';

      el.innerHTML = `
        <div class="history-meta">
          <span>
            ${sourceBadge}
            <span class="history-method">${esc(entry.method)}</span>
            <span class="history-status ${statusClass}">${entry.status}</span>
          </span>
          <span class="history-time">${esc(time)} - ${entry.elapsed}ms</span>
        </div>
        <div class="history-path">/${esc(entry.path)}</div>
      `;

      el.addEventListener('click', () => {
        dom.httpMethod.value = entry.method;
        dom.queryPath.value = entry.path;
        dom.queryBody.value = entry.body;
        dom.historyPanel.classList.add('hidden');
      });

      dom.historyList.appendChild(el);
    }
  }

  // ---- Templates ----
  const TEMPLATES = [
    {
      name: 'Match All',
      desc: 'Return all documents (paginated)',
      method: 'POST',
      path: '_search',
      body: { size: 10, query: { match_all: {} } },
    },
    {
      name: 'Recent Events',
      desc: 'Last 100 events sorted by timestamp',
      method: 'POST',
      path: '_search',
      body: { size: 100, sort: [{ '@timestamp': 'desc' }], query: { match_all: {} } },
    },
    {
      name: 'Count Documents',
      desc: 'Get document count for the index',
      method: 'GET',
      path: '_count',
      body: null,
    },
    {
      name: 'Field Stats',
      desc: 'Aggregate stats on a numeric field',
      method: 'POST',
      path: '_search',
      body: { size: 0, aggs: { field_stats: { stats: { field: 'FIELD_NAME' } } } },
    },
    {
      name: 'Top Values',
      desc: 'Top 20 values for a keyword field',
      method: 'POST',
      path: '_search',
      body: { size: 0, aggs: { top_values: { terms: { field: 'FIELD_NAME.keyword', size: 20 } } } },
    },
    {
      name: 'Date Histogram',
      desc: 'Events per hour over the last 24h',
      method: 'POST',
      path: '_search',
      body: {
        size: 0,
        query: { range: { '@timestamp': { gte: 'now-24h' } } },
        aggs: { over_time: { date_histogram: { field: '@timestamp', fixed_interval: '1h' } } },
      },
    },
    {
      name: 'Search by IP',
      desc: 'Find events from a specific source IP',
      method: 'POST',
      path: '_search',
      body: { size: 50, query: { term: { 'source.ip': '10.0.0.1' } } },
    },
    {
      name: 'SIEM Alerts',
      desc: 'Recent SIEM alerts sorted by risk score',
      method: 'POST',
      path: '_search',
      body: {
        size: 50,
        sort: [{ 'kibana.alert.risk_score': 'desc' }],
        query: { bool: { filter: [{ term: { 'kibana.alert.workflow_status': 'open' } }] } },
      },
    },
    {
      name: 'Cluster Health',
      desc: 'Check cluster health status',
      method: 'GET',
      path: '_cluster/health',
      body: null,
    },
    {
      name: 'Index Settings',
      desc: 'View index settings and config',
      method: 'GET',
      path: '_settings',
      body: null,
    },
    {
      name: 'Resolve All Indices',
      desc: 'List all indices, aliases, data streams',
      method: 'GET',
      path: '_resolve/index/*?expand_wildcards=all',
      body: null,
    },
    {
      name: 'Multi-field Search',
      desc: 'Search across multiple fields',
      method: 'POST',
      path: '_search',
      body: {
        size: 20,
        query: { multi_match: { query: 'SEARCH_TERM', fields: ['message', 'event.action', 'host.name'] } },
      },
    },
  ];

  function renderTemplates() {
    dom.templatesGrid.innerHTML = '';
    for (const t of TEMPLATES) {
      const card = document.createElement('div');
      card.className = 'template-card';
      card.innerHTML = `<h4>${esc(t.name)}</h4><p>${esc(t.desc)}</p>`;
      card.addEventListener('click', () => {
        const indexPrefix = state.selectedIndex ? `${state.selectedIndex}/` : '';
        dom.httpMethod.value = t.method;
        dom.queryPath.value = indexPrefix + t.path;
        dom.queryBody.value = t.body ? JSON.stringify(t.body, null, 2) : '';
        switchTab('body');
      });
      dom.templatesGrid.appendChild(card);
    }
  }

  // ---- Tabs ----
  function switchTab(tabName) {
    $$('.tab').forEach(t => t.classList.toggle('active', t.dataset.tab === tabName));
    $$('.tab-content').forEach(c => c.classList.toggle('active', c.id === `tab-${tabName}`));
  }

  // ---- Utilities ----
  function esc(str) {
    const d = document.createElement('div');
    d.textContent = str;
    return d.innerHTML;
  }

  function copyToClipboard(text) {
    navigator.clipboard.writeText(text).catch(() => {
      const ta = document.createElement('textarea');
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
    });
  }

  function downloadFile(content, filename, mimeType = 'application/json') {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  }

  // ---- Sidebar resize ----
  function initResize() {
    let startX, startWidth;
    dom.sidebarResize.addEventListener('mousedown', (e) => {
      startX = e.clientX;
      startWidth = dom.sidebar.offsetWidth;
      document.addEventListener('mousemove', onMouseMove);
      document.addEventListener('mouseup', onMouseUp);
      e.preventDefault();
    });

    function onMouseMove(e) {
      const newWidth = startWidth + (e.clientX - startX);
      dom.sidebar.style.width = `${Math.max(160, Math.min(500, newWidth))}px`;
    }

    function onMouseUp() {
      document.removeEventListener('mousemove', onMouseMove);
      document.removeEventListener('mouseup', onMouseUp);
    }
  }

  // ---- Event binding ----
  function init() {
    loadSavedConnection();
    renderTemplates();
    initResize();
    initQueryResize();

    // Connection panel
    dom.btnConnection.addEventListener('click', () => dom.connectionPanel.classList.toggle('hidden'));
    dom.btnCloseConnection.addEventListener('click', () => dom.connectionPanel.classList.add('hidden'));
    dom.btnConnect.addEventListener('click', connect);
    dom.btnDisconnect.addEventListener('click', disconnect);
    dom.btnToggleKey.addEventListener('click', () => {
      const isPassword = dom.inputApiKey.type === 'password';
      dom.inputApiKey.type = isPassword ? 'text' : 'password';
      dom.btnToggleKey.textContent = isPassword ? 'hide' : 'eye';
    });

    // Index type filter buttons
    $$('.type-filter').forEach(btn => {
      btn.addEventListener('click', () => {
        $$('.type-filter').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        state.indexTypeFilter = btn.dataset.type;
        renderIndices();
      });
    });

    // Index text filter
    dom.indexFilter.addEventListener('input', () => renderIndices());

    // Execute
    dom.btnExecute.addEventListener('click', execute);
    document.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
        e.preventDefault();
        execute();
      }
    });

    // Tabs
    $$('.tab').forEach(tab => {
      tab.addEventListener('click', () => switchTab(tab.dataset.tab));
    });

    // Builder
    dom.builderCondition.addEventListener('change', () => {
      const isBetween = dom.builderCondition.value === 'range_between';
      const isExists = dom.builderCondition.value === 'exists';
      dom.builderValue2Label.classList.toggle('hidden', !isBetween);
      dom.builderValueLabel.classList.toggle('hidden', isExists);
    });
    dom.btnAddClause.addEventListener('click', addClause);
    dom.btnBuildQuery.addEventListener('click', buildQuery);

    // Convert
    dom.btnConvert.addEventListener('click', convertQuery);
    dom.btnConvertCopy.addEventListener('click', () => {
      const output = dom.convertOutput.textContent;
      if (output && !dom.convertOutput.classList.contains('error')) {
        dom.queryBody.value = output;
        dom.httpMethod.value = 'POST';
        const indexPrefix = state.selectedIndex ? `${state.selectedIndex}/` : '';
        dom.queryPath.value = indexPrefix + '_search';
        switchTab('body');
      }
    });
    dom.convertInput.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
        e.preventDefault();
        convertQuery();
      }
    });

    // View toggle (JSON / Table)
    $$('.view-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        $$('.view-btn').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        state.viewMode = btn.dataset.view;
        renderCurrentView();
      });
    });

    // History
    dom.btnHistory.addEventListener('click', () => {
      renderHistory();
      dom.historyPanel.classList.toggle('hidden');
    });
    dom.btnCloseHistory.addEventListener('click', () => dom.historyPanel.classList.add('hidden'));
    dom.btnClearHistory.addEventListener('click', () => {
      state.history = [];
      localStorage.setItem('elastic_history', '[]');
      renderHistory();
    });
    dom.btnExportHistoryJson.addEventListener('click', () => {
      if (state.history.length === 0) return;
      const ts = new Date().toISOString().replace(/[:.]/g, '-');
      downloadFile(JSON.stringify(state.history, null, 2), `elasticbridge-history-${ts}.json`, 'application/json');
    });
    dom.btnExportHistoryCsv.addEventListener('click', () => {
      if (state.history.length === 0) return;
      const ts = new Date().toISOString().replace(/[:.]/g, '-');
      const csvEsc = (v) => {
        const s = String(v);
        return (s.includes(',') || s.includes('"') || s.includes('\n'))
          ? '"' + s.replace(/"/g, '""') + '"'
          : s;
      };
      const header = 'timestamp,method,path,status,elapsed_ms,body';
      const rows = state.history.map(e =>
        [new Date(e.timestamp).toISOString(), e.method, e.path, e.status, e.elapsed, e.body]
          .map(csvEsc).join(',')
      );
      downloadFile(header + '\n' + rows.join('\n'), `elasticbridge-history-${ts}.csv`, 'text/csv');
    });

    // Multi-select index actions
    dom.btnMultiMode.addEventListener('click', () => {
      state.multiSelectMode = !state.multiSelectMode;
      dom.btnMultiMode.classList.toggle('active', state.multiSelectMode);
      if (!state.multiSelectMode) {
        state.selectedIndices.clear();
      }
      updateSelectionBar();
      renderIndices();
    });
    dom.btnQuerySelected.addEventListener('click', querySelectedIndices);
    dom.btnSelectAllVisible.addEventListener('click', selectAllVisible);
    dom.btnClearSelection.addEventListener('click', () => {
      state.selectedIndices.clear();
      updateSelectionBar();
      renderIndices();
    });

    // Schema
    dom.btnCloseSchema.addEventListener('click', () => dom.schemaPanel.classList.add('hidden'));
    dom.schemaFilter.addEventListener('input', () => {
      if (state.schema) {
        const indexName = dom.schemaIndexName.textContent;
        elasticFetch(`${indexName}/_mapping`).then(res => {
          if (!res.ok) return;
          const data = res.data;
          const firstKey = Object.keys(data)[0];
          if (!firstKey) return;
          renderSchemaTree(data[firstKey].mappings.properties || {}, dom.schemaTree, dom.schemaFilter.value);
        });
      }
    });

    // Results actions
    dom.btnCopyResult.addEventListener('click', () => {
      if (!state.lastResultData) return;
      if (state.viewMode === 'table') {
        const tsv = tableToDelimited(state.lastResultData, '\t');
        if (tsv) copyToClipboard(tsv);
      } else {
        if (state.lastResult) copyToClipboard(state.lastResult);
      }
    });
    dom.btnDownloadResult.addEventListener('click', () => {
      if (!state.lastResultData) return;
      const ts = new Date().toISOString().replace(/[:.]/g, '-');
      if (state.viewMode === 'table') {
        const csv = tableToDelimited(state.lastResultData, ',');
        if (csv) downloadFile(csv, `elasticbridge-${ts}.csv`, 'text/csv');
      } else {
        if (state.lastResult) downloadFile(state.lastResult, `elasticbridge-${ts}.json`, 'application/json');
      }
    });
    dom.toggleWrap.addEventListener('change', () => {
      dom.resultsContainer.classList.toggle('wrap-lines', dom.toggleWrap.checked);
    });
    dom.toggleCollapse.addEventListener('change', () => {
      renderCurrentView();
    });

    // Results search
    const debouncedSearch = debounce(() => {
      state.resultSearchTerm = dom.resultSearch.value.trim();
      applyResultSearch();
    }, 150);
    dom.resultSearch.addEventListener('input', debouncedSearch);
    dom.resultSearch.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        dom.resultSearch.value = '';
        state.resultSearchTerm = '';
        applyResultSearch();
        dom.resultSearch.blur();
      }
    });

    // Close panels on outside click
    document.addEventListener('click', (e) => {
      if (!dom.connectionPanel.classList.contains('hidden') &&
          !dom.connectionPanel.contains(e.target) &&
          !dom.btnConnection.contains(e.target)) {
        dom.connectionPanel.classList.add('hidden');
      }
      if (!dom.historyPanel.classList.contains('hidden') &&
          !dom.historyPanel.contains(e.target) &&
          !dom.btnHistory.contains(e.target)) {
        dom.historyPanel.classList.add('hidden');
      }
    });

    // Auto-connect if credentials saved
    if (state.baseUrl && state.apiKey) {
      connect();
    }
  }

  init();
})();
