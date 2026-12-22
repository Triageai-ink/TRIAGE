(function () {
  "use strict";

  var SCREENS = ["intro", "welcome", "main"];
  var INTRO_MS = 3200;
  var introTimer = null;

  function show(name, push) {
    if (SCREENS.indexOf(name) === -1) name = "welcome";
    clearTimeout(introTimer);

    SCREENS.forEach(function (id) {
      var el = document.getElementById(id);
      var active = id === name;
      el.classList.toggle("is-active", active);
      el.setAttribute("aria-hidden", active ? "false" : "true");
      if ("inert" in el) el.inert = !active;
    });

    if (name === "intro") {
      introTimer = setTimeout(function () { show("welcome", true); }, INTRO_MS);
    }
    if (push && name !== "intro" && location.hash !== "#" + name) {
      history.pushState(null, "", "#" + name);
    }
  }

  document.addEventListener("click", function (e) {
    var trigger = e.target.closest("[data-go]");
    if (!trigger) return;
    e.preventDefault();
    show(trigger.getAttribute("data-go"), true);
  });

  // Let the intro be skipped with a key press
  document.addEventListener("keydown", function (e) {
    if (document.getElementById("intro").classList.contains("is-active") &&
        (e.key === "Enter" || e.key === " " || e.key === "Escape")) {
      e.preventDefault();
      show("welcome", true);
    }
  });

  window.addEventListener("popstate", function () {
    show(location.hash.slice(1) || "welcome", false);
  });

  // First load: deep links go straight to their screen, otherwise play the logo intro
  show(location.hash ? location.hash.slice(1) : "intro", false);
})();
