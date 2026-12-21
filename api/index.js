'use strict';

const handleRequest = require('../server');

module.exports = (req, res) => {
  try {
    const parsed = new URL(req.url || '/', 'http://localhost');
    const apiPath = parsed.searchParams.get('__apiPath');
    if (apiPath !== null && (parsed.pathname === '/api/index.js' || parsed.pathname === '/api/index' || parsed.pathname === '/api')) {
      parsed.searchParams.delete('__apiPath');
      const qs = parsed.searchParams.toString();
      req.url = `/api/${apiPath.replace(/^\/+/, '')}${qs ? `?${qs}` : ''}`;
    }
  } catch {}
  return handleRequest(req, res);
};
