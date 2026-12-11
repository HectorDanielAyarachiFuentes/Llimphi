"use strict";

(function () {
  var params = new URLSearchParams(window.location.search);
  var originPattern = params.get("origin") || "";
  var hostname = params.get("host") || "este sitio";

  var hostEl = document.getElementById("perm-host");
  var statusEl = document.getElementById("perm-status");
  var cancelBtn = document.getElementById("perm-cancel");
  var grantBtn = document.getElementById("perm-grant");

  hostEl.textContent = hostname;

  function setStatus(msg, isError) {
    statusEl.textContent = msg || "";
    statusEl.style.color = isError ? "#fda4af" : "#34d399";
  }

  if (!originPattern || !/^https?:\/\//i.test(originPattern)) {
    setStatus("Este dominio no admite auto-aplicación automática.", true);
    grantBtn.disabled = true;
  }

  cancelBtn.addEventListener("click", function () {
    window.close();
  });

  grantBtn.addEventListener("click", async function () {
    grantBtn.disabled = true;
    try {
      var granted = await chrome.permissions.request({
        origins: [originPattern],
      });

      if (!granted) {
        setStatus("Permiso no concedido. Puedes intentarlo nuevamente.", true);
        grantBtn.disabled = false;
        return;
      }

      var stored = await chrome.storage.local.get("llimphi_sites");
      var sites = (stored && stored.llimphi_sites) || {};
      var current = sites[hostname] || {
        autoApply: true,
        activeProfileId: "default",
        profiles: {
          default: {
            id: "default",
            name: "Predeterminado",
            css: "",
            annotated: "",
            comments: {},
            updatedAt: Date.now(),
          },
        },
      };
      current.autoApply = true;
      sites[hostname] = current;

      await chrome.storage.local.set({ llimphi_sites: sites });
      await chrome.runtime
        .sendMessage({ type: "LLIMPHI_SYNC_AUTO_APPLY" })
        .catch(function () {});

      setStatus("Auto-aplicación activada en " + hostname);
      setTimeout(function () {
        window.close();
      }, 450);
    } catch (err) {
      setStatus((err && err.message) || "No se pudo solicitar el permiso.", true);
      grantBtn.disabled = false;
    }
  });
})();
