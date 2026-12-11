/* Aislar cargadores AMD / RequireJS / CommonJS de la página anfitriona antes de inyectar jQuery, jQuery UI y Ace en world MAIN */
(function () {
  "use strict";
  var g = typeof globalThis !== "undefined" ? globalThis : window;
  var loaderGlobals = ["define", "require", "requirejs", "module", "exports"];
  for (var i = 0; i < loaderGlobals.length; i++) {
    var key = loaderGlobals[i];
    try {
      if (key === "define" && g.define && typeof g.define === "function" && g.define.amd) {
        try {
          g.define.amd = undefined;
        } catch (_amdErr) {}
      }
      try {
        delete g[key];
      } catch (_delErr) {}
      if (typeof g[key] !== "undefined") {
        try {
          g[key] = undefined;
        } catch (_assignErr) {}
      }
    } catch (_err) {}
  }

  var jqGlobals = ["$", "jQuery"];
  for (var j = 0; j < jqGlobals.length; j++) {
    var jqKey = jqGlobals[j];
    try {
      var desc = Object.getOwnPropertyDescriptor(g, jqKey);
      if (desc && !desc.writable && desc.configurable) {
        delete g[jqKey];
      }
    } catch (_jqErr) {}
  }
})();

