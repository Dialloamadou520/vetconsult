'use strict';

/**
 * Parseur multipart/form-data léger en pur Node.js (supporte fichiers photos & vidéos).
 */
function parseMultipartBuffer(buffer, boundaryBuf) {
  const fields = {};
  const files = [];

  let pos = buffer.indexOf(boundaryBuf);
  while (pos !== -1) {
    pos += boundaryBuf.length;
    // Fin du multipart "--"
    if (buffer[pos] === 0x2d && buffer[pos + 1] === 0x2d) break;
    // Sauter CRLF
    if (buffer[pos] === 0x0d && buffer[pos + 1] === 0x0a) pos += 2;

    const nextBoundary = buffer.indexOf(boundaryBuf, pos);
    if (nextBoundary === -1) break;

    let partEnd = nextBoundary;
    if (buffer[partEnd - 2] === 0x0d && buffer[partEnd - 1] === 0x0a) partEnd -= 2;

    const headerEnd = buffer.indexOf(Buffer.from('\r\n\r\n', 'latin1'), pos);
    if (headerEnd === -1 || headerEnd >= partEnd) {
      pos = nextBoundary;
      continue;
    }

    const headerStr = buffer.slice(pos, headerEnd).toString('utf8');
    const bodyBuf = buffer.slice(headerEnd + 4, partEnd);

    const nameMatch = headerStr.match(/name="([^"]+)"/i);
    const fileMatch = headerStr.match(/filename="([^"]*)"/i);
    const typeMatch = headerStr.match(/Content-Type:\s*([^\r\n]+)/i);

    if (nameMatch) {
      const fieldName = nameMatch[1];
      if (fileMatch && fileMatch[1]) {
        files.push({
          fieldName,
          filename: fileMatch[1].replace(/[\\/]/g, '_'),
          mimeType: typeMatch ? typeMatch[1].trim() : 'application/octet-stream',
          buffer: bodyBuf
        });
      } else {
        const val = bodyBuf.toString('utf8');
        if (fields[fieldName] === undefined) {
          fields[fieldName] = val;
        } else if (Array.isArray(fields[fieldName])) {
          fields[fieldName].push(val);
        } else {
          fields[fieldName] = [fields[fieldName], val];
        }
      }
    }

    pos = nextBoundary;
  }

  return { fields, files };
}

function parseMultipart(req, maxTotalBytes = 60 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const contentType = req.headers['content-type'] || '';
    const match = contentType.match(/boundary=(?:"([^"]+)"|([^;\s]+))/i);
    if (!match) {
      return reject(new Error('En-tête multipart boundary manquant.'));
    }
    const boundary = `--${match[1] || match[2]}`;
    const boundaryBuf = Buffer.from(boundary, 'latin1');

    // Sur Vercel / runtimes serverless, req.body peut déjà être pré-lu
    if (req.body !== undefined && req.body !== null) {
      try {
        const buffer = Buffer.isBuffer(req.body)
          ? req.body
          : Buffer.from(typeof req.body === 'string' ? req.body : String(req.body), 'latin1');
        if (buffer.length > maxTotalBytes) {
          return reject(new Error('Taille totale des fichiers dépassée (max 60 Mo).'));
        }
        return resolve(parseMultipartBuffer(buffer, boundaryBuf));
      } catch (err) {
        return reject(err);
      }
    }

    const chunks = [];
    let totalBytes = 0;

    req.on('data', (chunk) => {
      totalBytes += chunk.length;
      if (totalBytes > maxTotalBytes) {
        req.destroy();
        reject(new Error('Taille totale des fichiers dépassée (max 60 Mo).'));
        return;
      }
      chunks.push(chunk);
    });

    req.on('error', reject);

    req.on('end', () => {
      try {
        const buffer = Buffer.concat(chunks);
        resolve(parseMultipartBuffer(buffer, boundaryBuf));
      } catch (err) {
        reject(err);
      }
    });
  });
}

module.exports = { parseMultipart };
