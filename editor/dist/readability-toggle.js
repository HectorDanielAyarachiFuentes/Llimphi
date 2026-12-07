(()=>{var i=`
/* Llimphi \u2014 Modo Lectura */
html {
  background: #f8fafc !important;
  color: #1e293b !important;
}
body {
  max-width: 72ch !important;
  margin: 0 auto !important;
  padding: 2.5rem 1.5rem 4rem !important;
  background: #ffffff !important;
  color: #1e293b !important;
  font-family: Georgia, "Charter", "Times New Roman", serif !important;
  font-size: 19px !important;
  line-height: 1.75 !important;
  box-shadow: 0 12px 40px rgba(15, 23, 42, 0.06) !important;
}
body :is(h1, h2, h3, h4) {
  font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif !important;
  color: #0f172a !important;
  line-height: 1.28 !important;
  margin-top: 1.8em !important;
}
body p, body li, body blockquote {
  color: #334155 !important;
}
body a {
  color: #2563eb !important;
  text-decoration: underline !important;
}
body img, body video, body figure {
  max-width: 100% !important;
  height: auto !important;
  border-radius: 8px !important;
}
body pre, body code {
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace !important;
  background: #f1f5f9 !important;
  color: #0f172a !important;
  border-radius: 6px !important;
}
body :is(aside, nav, footer, [role="banner"], [role="navigation"], [aria-label*="ad" i], [id*="cookie" i], [class*="sidebar" i], [class*="newsletter" i]):not(llimphi-studio-host):not([data-llimphi-ui]) {
  display: none !important;
}
`;var e="llimphi-readability-style";(function(){let o=document.getElementById(e);if(o){o.remove();return}let t=document.createElement("style");t.id=e,t.setAttribute("data-llimphi-ui","true"),t.textContent=i,(document.head||document.documentElement).appendChild(t)})();})();
