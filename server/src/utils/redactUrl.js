/** Hides one-time sign-in values (?code=…&state=…) in text that goes to the log. */
function redactUrl(text) {
  return String(text).replace(/([?&](?:code|state|token|access_token)=)[^&\s"]+/gi, '$1[redacted]');
}

module.exports = { redactUrl };
