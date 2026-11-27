/* Externalized motion init for cygnus-live.html so CSP forbids inline scripts. */
(function () {
  "use strict";
  var d = document.documentElement;
  var q = new URLSearchParams(window.location.search);
  var h = new URLSearchParams(window.location.hash.slice(1));
  var m = q.get("motion") || h.get("motion");
  function on() {
    return d.getAttribute("data-motion") === "on";
  }
  d.classList.remove("no-js");
  d.setAttribute("data-motion", m === "off" ? "off" : "on");
  window.AO = { on: on };
})();
