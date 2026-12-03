const express = require('express');
const { request: httpsRequest } = require('https');
const { request: httpRequest } = require('http');
const { URL } = require('url');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.static(path.join(__dirname, 'public')));
app.use(express.json({ limit: '50mb' }));
app.use(express.text({ limit: '50mb' }));

const stored = { apiKey: null, baseUrl: null };
const apiHistory = [];

app.post('/configure', (req, res) => {
  const { apiKey, baseUrl } = req.body || {};
  if (!apiKey || !baseUrl) {
    return res.status(400).json({ error: 'Missing apiKey or baseUrl' });
  }
  stored.apiKey = apiKey;
  stored.baseUrl = baseUrl.replace(/\/+$/, '');
  res.json({ ok: true });
});

app.get('/configure/status', (_req, res) => {
  res.json({ configured: !!(stored.apiKey && stored.baseUrl) });
});

function proxyToElastic(req, res, apiKey, baseUrl, { track = false } = {}) {
  const pathSegments = Array.isArray(req.params.path) ? req.params.path.join('/') : req.params.path;
  const queryString = new URL(req.url, 'http://localhost').search || '';
  const elasticPath = '/' + pathSegments + queryString;
  const startTime = Date.now();
  let targetUrl;
  try {
    targetUrl = new URL(elasticPath, baseUrl);
  } catch {
    return res.status(400).json({ error: 'Invalid base URL' });
  }

  const isHttps = targetUrl.protocol === 'https:';
  const transport = isHttps ? httpsRequest : httpRequest;

  const options = {
    hostname: targetUrl.hostname,
    port: targetUrl.port || (isHttps ? 443 : 80),
    path: targetUrl.pathname + targetUrl.search,
    method: req.method,
    headers: {
      'Authorization': `ApiKey ${apiKey}`,
      'Content-Type': 'application/json',
    },
    rejectUnauthorized: false,
  };

  const proxyReq = transport(options, (proxyRes) => {
    res.status(proxyRes.statusCode);
    const chunks = [];
    proxyRes.on('data', (chunk) => chunks.push(chunk));
    proxyRes.on('end', () => {
      const body = Buffer.concat(chunks);
      res.set('Content-Type', proxyRes.headers['content-type'] || 'application/json');
      res.send(body);
      if (track) {
        const reqBody = (req.method !== 'GET' && req.method !== 'HEAD')
          ? (typeof req.body === 'string' ? req.body : JSON.stringify(req.body))
          : '';
        apiHistory.unshift({
          method: req.method,
          path: pathSegments + (queryString || ''),
          body: (reqBody && reqBody !== '{}' && reqBody !== 'undefined') ? reqBody : '',
          status: proxyRes.statusCode,
          elapsed: Date.now() - startTime,
          timestamp: startTime,
          source: 'api',
        });
        if (apiHistory.length > 500) apiHistory.length = 500;
      }
    });
  });

  proxyReq.on('error', (err) => {
    res.status(502).json({ error: `Proxy error: ${err.message}` });
    if (track) {
      const reqBody = (req.method !== 'GET' && req.method !== 'HEAD')
        ? (typeof req.body === 'string' ? req.body : JSON.stringify(req.body))
        : '';
      apiHistory.unshift({
        method: req.method,
        path: pathSegments + (queryString || ''),
        body: (reqBody && reqBody !== '{}' && reqBody !== 'undefined') ? reqBody : '',
        status: 502,
        elapsed: Date.now() - startTime,
        timestamp: startTime,
        source: 'api',
      });
      if (apiHistory.length > 500) apiHistory.length = 500;
    }
  });

  if (req.method !== 'GET' && req.method !== 'HEAD') {
    const bodyStr = typeof req.body === 'string' ? req.body : JSON.stringify(req.body);
    if (bodyStr && bodyStr !== '{}' && bodyStr !== 'undefined') {
      proxyReq.write(bodyStr);
    }
  }

  proxyReq.end();
}

app.all('/proxy/{*path}', (req, res) => {
  const apiKey = req.headers['x-elastic-api-key'];
  const baseUrl = req.headers['x-elastic-base-url'];

  if (!apiKey || !baseUrl) {
    return res.status(400).json({ error: 'Missing x-elastic-api-key or x-elastic-base-url header' });
  }

  proxyToElastic(req, res, apiKey, baseUrl);
});

app.all('/api/{*path}', (req, res) => {
  if (!stored.apiKey || !stored.baseUrl) {
    return res.status(503).json({
      error: 'No credentials configured. Connect via the ElasticBridge UI first, or POST to /configure.',
    });
  }

  proxyToElastic(req, res, stored.apiKey, stored.baseUrl, { track: true });
});

app.get('/api-history', (_req, res) => {
  const since = parseInt(new URL(_req.url, 'http://localhost').searchParams.get('since')) || 0;
  const entries = since ? apiHistory.filter(e => e.timestamp > since) : apiHistory;
  res.json(entries);
});

app.listen(PORT, () => {
  console.log(`ElasticBridge running at http://localhost:${PORT}`);
  console.log(`  UI:          http://localhost:${PORT}`);
  console.log(`  Passthrough: http://localhost:${PORT}/api/<path>`);
});
