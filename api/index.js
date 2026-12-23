'use strict';

const handleRequest = require('../server');

module.exports = (req, res) => {
  req.__origUrl = req.url;
  try {
    const parsed = new URL(req.url || '/', 'http://localhost');
    const allApiPaths = parsed.searchParams.getAll('__apiPath').filter(Boolean);
    let apiPath = allApiPaths.length ? allApiPaths.join('/') : null;
    if (apiPath === null && req.query && req.query.__apiPath !== undefined) {
      apiPath = Array.isArray(req.query.__apiPath)
        ? req.query.__apiPath.join('/')
        : String(req.query.__apiPath);
    }
    if (apiPath !== null && apiPath !== undefined && apiPath !== '' && apiPath !== ':path*') {
      parsed.searchParams.delete('__apiPath');
      const qs = parsed.searchParams.toString();
      if (parsed.pathname === '/api' || parsed.pathname === '/api/' || parsed.pathname === '/api/index' || parsed.pathname === '/api/index.js') {
        req.url = `/api/${String(apiPath).replace(/^\/+/, '')}${qs ? `?${qs}` : ''}`;
      } else {
        req.url = `${parsed.pathname}${qs ? `?${qs}` : ''}`;
      }
    } else if (parsed.pathname === '/api/index' || parsed.pathname === '/api/index.js') {
      const routeMatches = req.headers['x-now-route-matches'] || '';
      const m = String(routeMatches).match(/(?:^|&)1=([^&]+)/);
      if (m && m[1]) {
        parsed.searchParams.delete('__apiPath');
        const qs = parsed.searchParams.toString();
        req.url = `/api/${decodeURIComponent(m[1]).replace(/^\/+/, '')}${qs ? `?${qs}` : ''}`;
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
