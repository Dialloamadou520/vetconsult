'use strict';

const handleRequest = require('../server');

module.exports = (req, res) => {
  try {
    const parsed = new URL(req.url || '/', 'http://localhost');
    const apiPath = parsed.searchParams.get('__apiPath') ?? (req.query && req.query.__apiPath);
    if (apiPath !== null && apiPath !== undefined) {
      parsed.searchParams.delete('__apiPath');
      const qs = parsed.searchParams.toString();
      if (parsed.pathname === '/api' || parsed.pathname === '/api/' || parsed.pathname === '/api/index' || parsed.pathname === '/api/index.js') {
        req.url = `/api/${String(apiPath).replace(/^\/+/, '')}${qs ? `?${qs}` : ''}`;
      } else {
        req.url = `${parsed.pathname}${qs ? `?${qs}` : ''}`;
      }
    }
  } catch {}
  return handleRequest(req, res);
};

module.exports.config = {
  api: {
    bodyParser: false
  }
};
