'use strict';
// Preload in the isolated Next process only. Real sockets/DNS remain loopback-only.
require('../scam-db-mass/loopback-guard.cjs');
const originalFetch = global.fetch;
global.fetch = function localBoundary(input, options) {
  const url = typeof input === 'string' ? input : input?.url || String(input);
  if (url === 'https://challenges.cloudflare.com/turnstile/v0/siteverify') {
    return Promise.resolve(Response.json({success:true,hostname:'example.invalid',action:'payment_report'}));
  }
  return originalFetch(input, options);
};
