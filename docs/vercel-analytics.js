(function initPromptLabVercelAnalytics() {
  'use strict';

  // Vercel Web Analytics (restored Dec 14 2026 at Dave's request). Cookieless,
  // aggregate page views. Only production hosts load it, so Vercel previews,
  // localhost and QA runs stay out of the production numbers (same rule as GA4).
  var productionHosts = ['promptlab.tools', 'www.promptlab.tools'];
  var scriptId = 'promptlab-vercel-analytics';
  var src = '/_vercel/insights/script.js';

  if (productionHosts.indexOf(String(window.location.hostname || '').toLowerCase()) === -1) return;
  if (document.getElementById(scriptId) || document.querySelector('script[src="' + src + '"]')) return;

  var script = document.createElement('script');
  script.id = scriptId;
  script.defer = true;
  script.src = src;
  (document.head || document.documentElement).appendChild(script);
}());
