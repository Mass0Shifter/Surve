/* SealedPlan public site. Small on purpose: the pages work without it. */
(function () {
  var loc = window.location;
  var params = new URLSearchParams(loc.search);
  var hash = loc.hash || '';

  // 1. Links from older emails and payments point at "/". The workspace lives at /app/,
  //    so pass sign-in tokens (#access_token, ?code=), password resets and Paystack
  //    returns (?payment_ref=, ?reference=) straight through.
  var isAuthReturn = /(^|[#&])(access_token|error_description|type=recovery)/.test(hash) || params.has('code');
  var isPaymentReturn = params.has('payment_ref') || params.has('reference');
  if (loc.pathname === '/' && (isAuthReturn || isPaymentReturn)) {
    loc.replace('/app/' + loc.search + hash);
    return;
  }

  // 2. The installed app (PWA) used to start at "/". Send it to the workspace.
  var standalone = (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) || window.navigator.standalone === true;
  if (loc.pathname === '/' && standalone) {
    loc.replace('/app/');
    return;
  }

  // 3. Signed-in visitors see "Open workspace" instead of "Start free".
  try {
    var signedIn = Object.keys(window.localStorage).some(function (k) { return /^sb-.*-auth-token$/.test(k); });
    if (signedIn) {
      document.querySelectorAll('[data-cta="start"]').forEach(function (a) { a.textContent = 'Open your workspace'; });
    }
  } catch (e) { /* storage blocked: keep defaults */ }
})();
