'use strict';
// Pure fetch logic for the webOS JS service (SPEC 4.4, 6.2, 6.8). Plain CommonJS, Node https only, no dependencies,
// no modern syntax (old Node on TVs). Testable under Node 22 with injected https/lookup.
//
// Rules: https only (initially and on every redirect, <= 5), 2 MiB cap, 15 s total timeout, public targets only
// (loopback, private, link-local, CGNAT, multicast, reserved blocked for literal hosts AND for DNS results; the
// connection uses the validated address, so DNS rebinding cannot swap it), no cookies/auth, generic User-Agent,
// text bodies only. URLs are never logged.

var nodeHttps = require('https');
var nodeDns = require('dns');
var nodeCrypto = require('crypto');
var URLCtor = require('url').URL;

var MAX_BYTES = 2 * 1024 * 1024;
var TIMEOUT_MS = 15000;
var MAX_REDIRECTS = 5;
var MAX_CONCURRENT = 4;
var USER_AGENT = 'StremioEnhancedTV-ModFetcher';

// ---------------------------------------------------------------------------------------------------------------
// Address classification
// ---------------------------------------------------------------------------------------------------------------
function parseIPv4(s) {
  var m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(s);
  if (!m) return null;
  var out = [];
  for (var i = 1; i <= 4; i++) {
    var n = parseInt(m[i], 10);
    if (n > 255) return null;
    out.push(n);
  }
  return out;
}

function isBlockedIPv4(b) {
  var a = b[0], c = b[1];
  if (a === 0) return true;                       // 0.0.0.0/8
  if (a === 10) return true;                      // 10/8
  if (a === 100 && c >= 64 && c <= 127) return true; // 100.64/10 CGNAT
  if (a === 127) return true;                     // loopback
  if (a === 169 && c === 254) return true;        // link-local
  if (a === 172 && c >= 16 && c <= 31) return true;
  if (a === 192 && c === 0 && b[2] === 0) return true; // 192.0.0/24
  if (a === 192 && c === 0 && b[2] === 2) return true; // TEST-NET-1
  if (a === 192 && c === 168) return true;
  if (a === 198 && (c === 18 || c === 19)) return true; // benchmarking
  if (a === 198 && c === 51 && b[2] === 100) return true; // TEST-NET-2
  if (a === 203 && c === 0 && b[2] === 113) return true;  // TEST-NET-3
  if (a === 192 && c === 88 && b[2] === 99) return true;  // 192.88.99.0/24 (deprecated 6to4 relay anycast)
  if (a >= 224) return true;                      // multicast, reserved, broadcast
  return false;
}

// Expands an IPv6 literal to 8 16-bit groups, or null if invalid.
function parseIPv6(s) {
  var zone = s.indexOf('%');
  if (zone >= 0) s = s.slice(0, zone);
  var tailV4 = null;
  var lastColon = s.lastIndexOf(':');
  if (lastColon >= 0 && s.indexOf('.', lastColon) > 0) {
    var v4 = parseIPv4(s.slice(lastColon + 1));
    if (!v4) return null;
    tailV4 = v4;
    s = s.slice(0, lastColon + 1) + ((v4[0] << 8) | v4[1]).toString(16) + ':' + ((v4[2] << 8) | v4[3]).toString(16);
  }
  var halves = s.split('::');
  if (halves.length > 2) return null;
  var head = halves[0] ? halves[0].split(':') : [];
  var tail = halves.length === 2 && halves[1] ? halves[1].split(':') : [];
  var groups;
  if (halves.length === 2) {
    var fill = 8 - head.length - tail.length;
    if (fill < 1) return null;
    groups = head.concat(new Array(fill + 1).join('0,').split(',').slice(0, fill), tail);
  } else {
    groups = head;
  }
  if (groups.length !== 8) return null;
  var out = [];
  for (var i = 0; i < 8; i++) {
    if (!/^[0-9a-fA-F]{1,4}$/.test(groups[i])) return null;
    out.push(parseInt(groups[i], 16));
  }
  void tailV4;
  return out;
}

function isBlockedIPv6(g) {
  // Allow-list: only global unicast 2000::/3 may be contacted. Everything else (::, ::1, ::ffff:0:0/96 mapped, ::/96
  // compatible, 64:ff9b::/96 and 64:ff9b:1::/48 NAT64, 100::/64 discard, fc00::/7, fe80::/10, fec0::/10, ff00::/8, ...)
  // is refused outright, so no embedded-address trick can reach a private host.
  if ((g[0] & 0xe000) !== 0x2000) return true;
  if (g[0] === 0x2001 && g[1] < 0x0200) return true;                  // 2001::/23 IETF protocol assignments (Teredo 2001::/32, 2001:10::/28 ORCHID, 2001:db8::/32 ...)
  if (g[0] === 0x2001 && g[1] === 0x0db8) return true;                // documentation (redundant with the /23, kept explicit)
  if (g[0] === 0x3fff && g[1] < 0x1000) return true;                  // 3fff::/20 documentation (RFC 9637)
  if (g[0] === 0x2002) {                                              // 6to4: the embedded IPv4 must itself be public
    var embedded = [g[1] >> 8, g[1] & 255, g[2] >> 8, g[2] & 255];
    if (isBlockedIPv4(embedded)) return true;
  }
  return false;
}

/** true when the (literal) address must not be contacted. Unparseable input is blocked. */
function isBlockedAddress(addr) {
  if (typeof addr !== 'string' || !addr) return true;
  var a = addr;
  if (a.charAt(0) === '[' && a.charAt(a.length - 1) === ']') a = a.slice(1, -1);
  var v4 = parseIPv4(a);
  if (v4) return isBlockedIPv4(v4);
  if (a.indexOf(':') >= 0) {
    var v6 = parseIPv6(a);
    return v6 ? isBlockedIPv6(v6) : true;
  }
  return true;
}

function isIpLiteral(host) {
  var a = host;
  if (a.charAt(0) === '[') return true;
  return parseIPv4(a) !== null || a.indexOf(':') >= 0;
}

function isBlockedHostname(host) {
  var h = host.toLowerCase().replace(/\.$/, '');
  if (h === 'localhost' || /\.localhost$/.test(h)) return true;
  if (/\.(local|localdomain|internal|home\.arpa)$/.test(h)) return true;
  if (h.indexOf('.') < 0) return true; // single-label names resolve through LAN search domains
  return false;
}

// ---------------------------------------------------------------------------------------------------------------
// Fetch
// ---------------------------------------------------------------------------------------------------------------
function ServiceError(code, text, extra) {
  var e = new Error(text);
  e.errorCode = code;
  e.errorText = text;
  if (extra) { for (var k in extra) e[k] = extra[k]; }
  return e;
}

function parseHttpsUrl(raw) {
  var u;
  try { u = new URLCtor(raw); } catch (e) { throw ServiceError('NOT_HTTPS', 'Invalid URL'); }
  if (u.protocol !== 'https:') throw ServiceError('NOT_HTTPS', 'Only https: URLs are allowed');
  if (u.username || u.password) throw ServiceError('BAD_REQUEST', 'Credentials in URLs are not allowed');
  return u;
}

function makeSafeLookup(dnsLookup) {
  // https.request({ lookup }): resolve, validate EVERY address, then connect to a validated one.
  return function safeLookup(hostname, options, callback) {
    if (typeof options === 'function') { callback = options; options = {}; }
    dnsLookup(hostname, { all: true }, function (err, addresses) {
      if (err) { callback(err); return; }
      if (!addresses || !addresses.length) { callback(ServiceError('NETWORK', 'DNS returned no address')); return; }
      for (var i = 0; i < addresses.length; i++) {
        if (isBlockedAddress(addresses[i].address)) {
          callback(ServiceError('BLOCKED_ADDRESS', 'The target resolves to a non-public address'));
          return;
        }
      }
      if (options && options.all) callback(null, addresses);
      else callback(null, addresses[0].address, addresses[0].family);
    });
  };
}

function createFetcher(deps) {
  deps = deps || {};
  var https = deps.https || nodeHttps;
  var dnsLookup = deps.lookup || nodeDns.lookup;
  var maxBytes = deps.maxBytes || MAX_BYTES;
  var timeoutMs = deps.timeoutMs || TIMEOUT_MS;
  var inflight = 0;
  var lookup = makeSafeLookup(dnsLookup);

  function once(urlObj, remainingMs) {
    return new Promise(function (resolve, reject) {
      var host = urlObj.hostname;
      var bare = host.charAt(0) === '[' ? host.slice(1, -1) : host;
      if (isIpLiteral(host)) {
        if (isBlockedAddress(host)) { reject(ServiceError('BLOCKED_ADDRESS', 'The target is a non-public address')); return; }
      } else if (isBlockedHostname(host)) {
        reject(ServiceError('BLOCKED_ADDRESS', 'The target host is not public')); return;
      }
      var chunks = [];
      var total = 0;
      var finished = false;
      var req;
      var done = function (fn, arg) {
        if (finished) return;
        finished = true;
        clearTimeout(timer);
        fn(arg);
      };
      var timer = setTimeout(function () {
        if (req) req.destroy();
        done(reject, ServiceError('TIMEOUT', 'The request timed out'));
      }, remainingMs);
      try {
        req = https.request({
          protocol: 'https:',
          hostname: bare,
          port: urlObj.port || 443,
          path: urlObj.pathname + urlObj.search,
          method: 'GET',
          agent: false,
          lookup: lookup,
          servername: isIpLiteral(host) ? undefined : bare,
          headers: {
            'User-Agent': USER_AGENT,
            'Accept': 'text/plain, text/css, application/javascript, application/json;q=0.9, */*;q=0.1',
            'Accept-Encoding': 'identity',
            'Connection': 'close',
          },
        }, function (res) {
          var status = res.statusCode || 0;
          if (status >= 300 && status < 400 && res.headers.location) {
            res.resume();
            done(resolve, { redirect: String(res.headers.location) });
            return;
          }
          var declared = parseInt(res.headers['content-length'], 10);
          if (declared > maxBytes) {
            req.destroy();
            done(reject, ServiceError('TOO_LARGE', 'The response is larger than ' + maxBytes + ' bytes'));
            return;
          }
          res.on('data', function (d) {
            total += d.length;
            if (total > maxBytes) {
              req.destroy();
              done(reject, ServiceError('TOO_LARGE', 'The response is larger than ' + maxBytes + ' bytes'));
              return;
            }
            chunks.push(d);
          });
          res.on('end', function () {
            done(resolve, { status: status, headers: res.headers, body: Buffer.concat(chunks, total) });
          });
          res.on('error', function () { done(reject, ServiceError('NETWORK', 'The connection failed')); });
        });
      } catch (e) {
        done(reject, ServiceError('NETWORK', 'The request could not be started'));
        return;
      }
      req.on('error', function (e) {
        if (e && e.errorCode) { done(reject, e); return; }
        done(reject, ServiceError('NETWORK', 'The connection failed'));
      });
      req.end();
    });
  }

  function fetchText(rawUrl) {
    if (typeof rawUrl !== 'string' || !rawUrl || rawUrl.length > 2048) {
      return Promise.reject(ServiceError('BAD_REQUEST', 'A url string is required'));
    }
    var started = Date.now();
    var hops = 0;
    function step(urlStr) {
      var u = parseHttpsUrl(urlStr);
      var remaining = timeoutMs - (Date.now() - started);
      if (remaining <= 0) throw ServiceError('TIMEOUT', 'The request timed out');
      return once(u, remaining).then(function (r) {
        if (r.redirect !== undefined) {
          hops++;
          if (hops > MAX_REDIRECTS) throw ServiceError('TOO_MANY_REDIRECTS', 'Too many redirects');
          var next;
          try { next = new URLCtor(r.redirect, u).href; } catch (e) { throw ServiceError('NETWORK', 'Bad redirect'); }
          return step(next); // parseHttpsUrl rejects a non-https redirect
        }
        return { url: u, res: r };
      });
    }
    var first;
    try { first = step(rawUrl); } catch (e) { return Promise.reject(e); }
    return first.then(function (o) {
      var status = o.res.status;
      if (status < 200 || status >= 300) {
        throw ServiceError('HTTP', 'HTTP ' + status, { status: status });
      }
      var body = o.res.body;
      for (var i = 0; i < body.length; i++) {
        if (body[i] === 0) throw ServiceError('NOT_TEXT', 'The response is not text');
      }
      return {
        returnValue: true,
        status: status,
        finalUrl: o.url.href,
        contentType: String(o.res.headers['content-type'] || ''),
        bytes: body.length,
        sha256: nodeCrypto.createHash('sha256').update(body).digest('hex'),
        text: body.toString('utf8'),
      };
    });
  }

  return {
    fetchText: function (rawUrl) {
      if (inflight >= MAX_CONCURRENT) return Promise.reject(ServiceError('BUSY', 'Too many requests'));
      inflight++;
      var release = function () { inflight--; };
      return fetchText(rawUrl).then(function (r) { release(); return r; }, function (e) { release(); throw e; });
    },
  };
}

function errorResponse(e) {
  var code = e && e.errorCode ? e.errorCode : 'NETWORK';
  var out = { returnValue: false, errorCode: code, errorText: e && e.errorText ? e.errorText : 'Request failed' };
  if (e && typeof e.status === 'number') out.status = e.status;
  return out;
}

/** Handlers: (payload) -> Promise<response>. Never rejects. */
var APP_ID = 'io.github.jonathanmercutio2013.stremioenhancedtv';

/**
 * Caller check (SEC-7). The service methods are public (the web app reaches them over the public bus), so any app on the
 * TV could call fetchText. When webOS tells us which application sent the message (message.applicationID, set by the
 * LS2 hub from the caller's registered app id), only our own app id is accepted. A missing field is accepted (defensive:
 * some webOS versions do not fill it for web apps, and refusing would lock our own app out). Services/CLI tools identify
 * themselves with other fields (sender / senderServiceName) that we deliberately do not trust or block on, because for
 * web apps the sender can be the web app manager.
 */
function isCallerAllowed(message) {
  var id = message && message.applicationID;
  if (typeof id !== 'string' || !id) return true;
  return id === APP_ID || id.indexOf(APP_ID + ' ') === 0 || id.indexOf(APP_ID + '-') === 0;
}

function createHandlers(deps) {
  var fetcher = createFetcher(deps);
  return {
    ping: function () {
      return Promise.resolve({ returnValue: true, service: 'io.github.jonathanmercutio2013.stremioenhancedtv.service', version: '1.3.0' });
    },
    fetchText: function (payload) {
      var url = payload && payload.url;
      return fetcher.fetchText(url).then(function (r) { return r; }, errorResponse);
    },
  };
}

module.exports = {
  createHandlers: createHandlers,
  createFetcher: createFetcher,
  isCallerAllowed: isCallerAllowed,
  isBlockedAddress: isBlockedAddress,
  isBlockedHostname: isBlockedHostname,
  MAX_BYTES: MAX_BYTES,
  TIMEOUT_MS: TIMEOUT_MS,
  MAX_REDIRECTS: MAX_REDIRECTS,
  USER_AGENT: USER_AGENT,
};
