/* Live SSE client for Cygnus Colab sweeps (ntfy.sh Server-Sent Events). */
(function () {
  "use strict";

  var DEFAULT_TOPIC = "cygnus-astraea-live-v7-m98";
  var params = new URLSearchParams(window.location.search);
  var topic = (params.get("topic") || DEFAULT_TOPIC).replace(/[^a-zA-Z0-9_-]/g, "");
  var sseUrl = "https://ntfy.sh/" + topic + "/sse?since=all";

  var els = {
    pill: document.getElementById("conn-pill"),
    connText: document.getElementById("conn-text"),
    session: document.getElementById("session-label"),
    heartbeat: document.getElementById("heartbeat-age"),
    topic: document.getElementById("topic-label"),
    toggle: document.getElementById("toggle-stream"),
    progPct: document.getElementById("prog-pct"),
    progBar: document.getElementById("prog-bar"),
    progFill: document.getElementById("prog-fill"),
    done: document.getElementById("kpi-done"),
    batches: document.getElementById("kpi-batches"),
    rate: document.getElementById("kpi-rate"),
    eta: document.getElementById("kpi-eta"),
    tiers: document.getElementById("kpi-tiers"),
    spoc: document.getElementById("kpi-spoc"),
    workers: document.getElementById("kpi-workers"),
    host: document.getElementById("kpi-host"),
    cycle: document.getElementById("current-cycle"),
    workerList: document.getElementById("worker-list"),
    batchesBody: document.getElementById("batches-body"),
    logConsole: document.getElementById("log-console"),
  };

  if (els.topic) els.topic.textContent = "topic: " + topic;

  var es = null;
  var paused = false;
  var lastPayload = null;
  var lastEventMs = 0;

  function setConn(state, label) {
    if (!els.pill || !els.connText) return;
    els.pill.setAttribute("data-state", state);
    els.connText.textContent = label;
  }

  function esc(str) {
    return String(str == null ? "" : str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");
  }

  function fmtNum(n) {
    return typeof n === "number" && isFinite(n) ? n.toLocaleString("en-US") : "—";
  }

  function render(d) {
    if (!d || typeof d !== "object") return;
    lastPayload = d;
    lastEventMs = d.updated_utc ? Date.parse(d.updated_utc) : Date.now();

    var done = Number(d.processed_targets || 0);
    var goal = Math.max(1, Number(d.target_goal || 1000));
    var pct = Math.min(100, (done / goal) * 100);

    if (els.session) els.session.textContent = "session: " + (d.session || "cygnus-v7");
    if (els.progPct) els.progPct.textContent = fmtNum(done) + " / " + fmtNum(goal) + " (" + pct.toFixed(1) + "%)";
    if (els.progBar) {
      els.progBar.setAttribute("aria-valuemax", String(goal));
      els.progBar.setAttribute("aria-valuenow", String(done));
    }
    if (els.progFill) els.progFill.style.width = pct.toFixed(2) + "%";

    if (els.done) els.done.textContent = fmtNum(done);
    if (els.batches) els.batches.textContent = fmtNum(d.n_batches || 0) + " batches finished";

    if (els.rate) {
      els.rate.textContent = d.rate_per_hr ? d.rate_per_hr.toFixed(1) + "/hr" : "measuring";
    }
    if (els.eta) {
      if (done >= goal) {
        els.eta.textContent = "goal reached";
      } else if (d.eta_hours != null) {
        els.eta.textContent = "ETA ~" + d.eta_hours.toFixed(1) + " hr (" + (d.sec_per_target || 0).toFixed(1) + " s/target)";
      } else {
        els.eta.textContent = "ETA: awaiting first batch";
      }
    }

    if (els.tiers) {
      var tt = d.tier_totals || {};
      var keys = ["T0", "T1", "T2", "closed", "incomplete"];
      var chips = [];
      for (var i = 0; i < keys.length; i++) {
        var k = keys[i];
        if (tt[k] != null) {
          var cls = k === "T2" ? "chip chip--t2" : k === "T1" ? "chip chip--t1" : k === "incomplete" ? "chip chip--inc" : "chip";
          chips.push('<span class="' + cls + '">' + esc(k) + ": " + fmtNum(tt[k]) + "</span>");
        }
      }
      els.tiers.innerHTML = chips.length ? chips.join("") : '<span class="chip">0 completed yet</span>';
    }

    if (els.spoc) {
      els.spoc.textContent = d.spoc_sectors != null
        ? "SPOC SQLite: " + d.spoc_sectors + "/105 sectors"
        : "SPOC SQLite: indexing";
    }

    var workers = Array.isArray(d.active_workers) ? d.active_workers : [];
    if (els.workers) els.workers.textContent = String(workers.length);
    if (els.host) els.host.textContent = (d.host || "Colab CPU") + " · " + (d.disk_free_gb != null ? d.disk_free_gb + " GB free" : "online");
    if (els.cycle) els.cycle.textContent = "cycle: " + (d.current_cycle || "idle");

    if (els.workerList) {
      if (!workers.length) {
        els.workerList.innerHTML = '<div class="worker-pill">No active target workers right now (between batches or idle).</div>';
      } else {
        els.workerList.innerHTML = workers.map(function (w) {
          return '<div class="worker-pill">' + esc(w.target) + " <span>[" + esc(w.stage) + "]</span></div>";
        }).join("");
      }
    }

    if (els.batchesBody) {
      var rows = Array.isArray(d.recent_batches) ? d.recent_batches : [];
      if (!rows.length) {
        els.batchesBody.innerHTML = '<tr><td colspan="9" style="color:var(--muted)">First batch still in progress…</td></tr>';
      } else {
        els.batchesBody.innerHTML = rows.slice().reverse().map(function (b) {
          var c = b.counts || {};
          var bdone = 0;
          for (var k in c) {
            if (Object.prototype.hasOwnProperty.call(c, k) && k !== "incomplete") bdone += Number(c[k] || 0);
          }
          var inc = Array.isArray(b.incomplete) ? b.incomplete.length : Number(c.incomplete || 0);
          return "<tr>"
            + "<td>" + esc(b.cycle) + "</td>"
            + "<td>" + esc((b.finished_utc || "").replace("T", " ").replace("Z", "")) + "</td>"
            + '<td class="num">' + esc(b.elapsed_s != null ? b.elapsed_s.toFixed(0) + "s" : "—") + "</td>"
            + '<td class="num">' + bdone + "</td>"
            + '<td class="num">' + Number(c.T0 || 0) + "</td>"
            + '<td class="num">' + Number(c.T1 || 0) + "</td>"
            + '<td class="num" style="color:var(--c15)">' + Number(c.T2 || 0) + "</td>"
            + '<td class="num" style="color:' + (inc ? "var(--c11)" : "var(--muted)") + '">' + inc + "</td>"
            + "<td>" + esc(b.location || "—") + "</td>"
            + "</tr>";
        }).join("");
      }
    }

    if (els.logConsole && d.log_tail) {
      els.logConsole.textContent = d.log_tail;
      els.logConsole.scrollTop = els.logConsole.scrollHeight;
    }
  }

  function tickAge() {
    if (!els.heartbeat || !lastEventMs) return;
    var sec = Math.max(0, Math.floor((Date.now() - lastEventMs) / 1000));
    var txt = sec < 60 ? sec + "s ago" : Math.floor(sec / 60) + "m " + (sec % 60) + "s ago";
    els.heartbeat.textContent = "last update: " + txt;
  }

  function connect() {
    if (es) es.close();
    setConn("connecting", "CONNECTING");
    es = new EventSource(sseUrl);
    es.onopen = function () {
      setConn("live", "LIVE SSE");
    };
    es.onmessage = function (ev) {
      if (paused) return;
      try {
        var wrapper = JSON.parse(ev.data);
        if (wrapper && wrapper.event === "message" && wrapper.message) {
          var payload = JSON.parse(wrapper.message);
          render(payload);
        }
      } catch (_err) {
        // ignore keepalive / non-JSON messages
      }
    };
    es.onerror = function () {
      setConn("error", "RECONNECTING");
    };
  }

  if (els.toggle) {
    els.toggle.addEventListener("click", function () {
      paused = !paused;
      els.toggle.textContent = paused ? "Resume" : "Pause";
      setConn(paused ? "connecting" : "live", paused ? "PAUSED" : "LIVE SSE");
    });
  }

  setInterval(tickAge, 1000);
  connect();
})();
