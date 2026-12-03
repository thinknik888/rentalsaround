/* RentalsAround — booking + enquiry.
   Talks to one table only: rent_bookings. Insert-only by database policy,
   so this key can never read anybody's details back out. */
(function () {
  "use strict";

  var SB_URL = "https://nxuuxmvlttncgqypalnr.supabase.co";
  var SB_KEY = "sb_publishable_QxS2Lvq10fpmTrjY6ANfXw_m_9TWCtn";
  var TABLE  = "rent_bookings";

  // ---------- helpers ----------
  function $(sel, root) { return (root || document).querySelector(sel); }
  function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }

  function todayISO(offsetDays) {
    var d = new Date();
    d.setDate(d.getDate() + (offsetDays || 0));
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  }

  // Keep only digits, then require a plausible North American number.
  function cleanPhone(v) {
    var d = String(v || "").replace(/[^\d]/g, "");
    if (d.length === 11 && d[0] === "1") d = d.slice(1);
    return d.length === 10 ? d : "";
  }

  // ---------- modal ----------
  var modal, form, msgBox, lastFocus;

  function openModal(opts) {
    opts = opts || {};
    lastFocus = document.activeElement;
    $("#bkTitle").textContent   = opts.title || "Book a Showing";
    $("#bkSub").textContent     = opts.sub   || (window.RA_COMMUNITY ? window.RA_COMMUNITY.name : "RentalsAround");
    form.community_id.value     = opts.community_id   || (window.RA_COMMUNITY ? window.RA_COMMUNITY.id : "");
    form.community_name.value   = opts.community_name || (window.RA_COMMUNITY ? window.RA_COMMUNITY.name : "");
    form.floorplan_name.value   = opts.floorplan_name || "";
    form.floorplan_type.value   = opts.floorplan_type || "";
    form.floorplan_sqft.value   = opts.floorplan_sqft || "";
    form.kind.value             = opts.floorplan_name ? "showing" : (opts.kind || "showing");

    var line = $("#bkPlanLine");
    if (opts.floorplan_name) {
      line.textContent = opts.floorplan_type + " · " + opts.floorplan_name +
        (opts.floorplan_sqft ? " · " + opts.floorplan_sqft + " sq ft" : "") +
        (opts.floorplan_from ? " · from $" + Number(opts.floorplan_from).toLocaleString() + "*/mo" : "");
      line.hidden = false;
    } else {
      line.hidden = true;
    }

    hideMsg();
    modal.classList.add("open");
    document.body.style.overflow = "hidden";
    setTimeout(function () { form.name.focus(); }, 40);
  }

  function closeModal() {
    modal.classList.remove("open");
    document.body.style.overflow = "";
    if (lastFocus && lastFocus.focus) lastFocus.focus();
  }

  function showMsg(kind, text) {
    msgBox.className = "msg show " + kind;
    msgBox.textContent = text;
  }
  function hideMsg() { msgBox.className = "msg"; msgBox.textContent = ""; }

  // ---------- submit ----------
  async function submit(e) {
    e.preventDefault();
    var btn = $("#bkSubmit");

    var name  = form.name.value.trim();
    var email = form.email.value.trim();
    var phone = cleanPhone(form.phone.value);

    if (!name)  { showMsg("err", "Please enter your name."); form.name.focus(); return; }
    if (!phone && !email) { showMsg("err", "Please leave a phone number or an email so we can reach you."); return; }
    if (form.phone.value.trim() && !phone) { showMsg("err", "That phone number doesn't look right — 10 digits please."); form.phone.focus(); return; }

    var payload = {
      community_id:   form.community_id.value,
      community_name: form.community_name.value,
      floorplan_name: form.floorplan_name.value || null,
      floorplan_type: form.floorplan_type.value || null,
      floorplan_sqft: form.floorplan_sqft.value ? Number(form.floorplan_sqft.value) : null,
      request_date:   form.request_date.value || null,
      request_time:   form.request_time.value || null,
      name:           name.slice(0, 80),
      email:          email || null,
      phone:          phone ? "+1" + phone : null,
      move_in:        form.move_in.value || null,
      note:           form.note.value.trim().slice(0, 1000),
      kind:           form.kind.value,
      source:         "rentalsaround.ca",
      source_path:    location.pathname + location.search,
      user_agent:     navigator.userAgent.slice(0, 300)
    };

    btn.disabled = true;
    btn.textContent = "Sending…";
    hideMsg();

    try {
      var r = await fetch(SB_URL + "/rest/v1/" + TABLE, {
        method: "POST",
        headers: {
          apikey: SB_KEY,
          Authorization: "Bearer " + SB_KEY,
          "Content-Type": "application/json",
          Prefer: "return=minimal"
        },
        body: JSON.stringify(payload)
      });

      if (!r.ok) throw new Error("http_" + r.status);

      form.reset();
      showMsg("ok", "Got it — thanks " + name.split(" ")[0] + ". We'll be in touch shortly to confirm your showing.");
      btn.textContent = "Sent";
      setTimeout(closeModal, 2600);
    } catch (err) {
      showMsg("err", "That didn't send. Please call or text 437-869-3363 and we'll sort it out.");
      btn.disabled = false;
      btn.textContent = "Request My Showing";
    }
  }

  // ---------- floor plan filtering ----------
  // Works for both the homepage search (area + size + budget) and a
  // community page (size + budget). Any filter row that isn't on the page
  // simply never narrows anything.
  function initFilters() {
    var rows = [
      { el: $("#fArea"),      key: "area",  read: function (c) { return c.dataset.area; } },
      { el: $("#fType") || $("#fpFilters"), key: "type", read: function (c) { return c.dataset.type; } },
      { el: $("#fPrice") || $("#fpPrice"),  key: "price",
        read: function (c) { return [Number(c.dataset.min), Number(c.dataset.max)]; } }
    ].filter(function (r) { return r.el; });
    if (!rows.length) return;

    var plans = $$(".fp");
    var count = $("#fCount") || $("#fpCount");
    var state = { area: "all", type: "all", price: [0, 99999] };

    function apply() {
      var shown = 0;
      plans.forEach(function (p) {
        var price = Number(p.dataset.from) || 0;
        var ok =
          (state.area === "all" || p.dataset.area === state.area) &&
          (state.type === "all" || (p.dataset.type || "").indexOf(state.type) === 0) &&
          price >= state.price[0] && price <= state.price[1];
        p.hidden = !ok;
        if (ok) shown++;
      });
      if (count) {
        count.textContent = shown === 0
          ? "Nothing matches — widen the budget or try another area"
          : shown + (shown === 1 ? " suite" : " suites") + " match";
      }
    }

    rows.forEach(function (row) {
      var chips = $$(".chip", row.el);

      // On phones the chips are hidden and this dropdown is shown instead.
      // Picking an option just clicks the matching chip, so both stay in step.
      var sel = document.createElement("select");
      sel.className = "fsel";
      var label = row.el.parentNode.querySelector(".filterlabel");
      sel.setAttribute("aria-label", label ? label.textContent : row.key);
      chips.forEach(function (c, i) {
        var o = document.createElement("option");
        o.value = i;
        o.textContent = c.textContent;
        if (c.getAttribute("aria-pressed") === "true") o.selected = true;
        sel.appendChild(o);
      });
      sel.addEventListener("change", function () { chips[sel.selectedIndex].click(); });
      row.el.parentNode.insertBefore(sel, row.el.nextSibling);

      chips.forEach(function (chip, i) {
        chip.addEventListener("click", function () {
          chips.forEach(function (c) { c.setAttribute("aria-pressed", "false"); });
          chip.setAttribute("aria-pressed", "true");
          sel.selectedIndex = i;
          state[row.key] = row.read(chip);
          apply();
        });
      });
    });
    apply();
  }

  // ---------- reveal on scroll ----------
  function initReveal() {
    var els = $$(".reveal");
    if (!els.length || !("IntersectionObserver" in window)) {
      els.forEach(function (el) { el.classList.add("in"); });
      return;
    }
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        if (en.isIntersecting) { en.target.classList.add("in"); io.unobserve(en.target); }
      });
    }, { threshold: 0.06, rootMargin: "0px 0px -40px 0px" });
    els.forEach(function (el) { io.observe(el); });
  }

  // ---------- wire up ----------
  document.addEventListener("DOMContentLoaded", function () {
    modal  = $("#bkModal");
    if (modal) {
      form   = $("#bkForm");
      msgBox = $("#bkMsg");

      form.request_date.min = todayISO(0);
      form.request_date.max = todayISO(60);
      form.move_in.min      = todayISO(0);

      form.addEventListener("submit", submit);
      $("#bkClose").addEventListener("click", closeModal);
      modal.addEventListener("click", function (e) { if (e.target === modal) closeModal(); });
      document.addEventListener("keydown", function (e) {
        if (e.key === "Escape" && modal.classList.contains("open")) closeModal();
      });

      // any element with data-book opens the form
      document.addEventListener("click", function (e) {
        var t = e.target.closest("[data-book]");
        if (!t) return;
        e.preventDefault();
        openModal({
          title:          t.dataset.title || "Book a Showing",
          floorplan_name: t.dataset.name || "",
          floorplan_type: t.dataset.plantype || "",
          floorplan_sqft: t.dataset.sqft || "",
          floorplan_from: t.dataset.from || "",
          community_id:   t.dataset.community || "",
          community_name: t.dataset.communityName || "",
          kind:           t.dataset.kind || "showing"
        });
      });
    }

    // ---------- floor plan lightbox ----------
    var pm = $("#planModal");
    if (pm) {
      var current = null;
      function openPlan(d) {
        current = d;
        var img = $("#planImg");
        if (d.img) { img.src = d.img; img.alt = d.name + " floor plan"; img.parentElement.hidden = false; }
        else { img.removeAttribute("src"); img.parentElement.hidden = true; }
        $("#planName").textContent = d.name;
        $("#planSpec").textContent = d.plantype + " · " + Number(d.sqft).toLocaleString() + " sq ft";
        $("#planPrice").innerHTML = "$" + Number(d.from).toLocaleString() +
          '<sup class="ast" aria-hidden="true">*</sup><small>/mo starting</small>';

        // link through to the building's own page (new tab), unless we are already on it
        var cl = $("#planCommunity");
        if (cl) {
          var here   = (location.pathname.split("/").pop() || "index.html");
          var target = (d.community || "") + ".html";
          if (!d.community || target === here) {
            cl.hidden = true;
          } else {
            cl.href = target;
            cl.textContent = "See " + (d.communityName || "this building") +
              " \u2014 photos & all plans";
            cl.hidden = false;
          }
        }
        pm.classList.add("open");
        document.body.style.overflow = "hidden";
      }
      function closePlan() { pm.classList.remove("open"); document.body.style.overflow = ""; }

      document.addEventListener("click", function (e) {
        var t = e.target.closest("[data-plan]");
        if (!t) return;
        e.preventDefault();
        openPlan(t.dataset);
        // "Book a viewing" on a card goes straight to the booking form
        if (e.target.closest(".fp-cta")) $("#planBook").click();
      });
      // ---- full-screen zoom viewer for the drawing ----
      var planWrap = $("#planImg").parentElement;
      var hint = document.createElement("span");
      hint.className = "plan-zoomhint";
      hint.textContent = "Tap to enlarge";
      planWrap.appendChild(hint);

      var zv = document.createElement("div");
      zv.className = "zv";
      zv.innerHTML = '<button class="zv-close" aria-label="Close">&times;</button>' +
                     '<img alt=""><span class="zv-hint">Tap to zoom in</span>';
      document.body.appendChild(zv);
      var zImg = zv.querySelector("img"), zHint = zv.querySelector(".zv-hint");

      function closeZoom() { zv.classList.remove("open", "zoomed"); }
      planWrap.addEventListener("click", function () {
        var src = $("#planImg").getAttribute("src");
        if (!src) return;
        zImg.src = src;
        zImg.alt = $("#planImg").alt;
        zHint.textContent = "Tap to zoom in";
        zv.classList.remove("zoomed");
        zv.classList.add("open");
        zv.scrollTop = zv.scrollLeft = 0;
      });
      zImg.addEventListener("click", function (e) {
        var r = zImg.getBoundingClientRect();
        var fx = (e.clientX - r.left) / r.width, fy = (e.clientY - r.top) / r.height;
        var zoom = !zv.classList.contains("zoomed");
        zv.classList.toggle("zoomed", zoom);
        zHint.textContent = zoom ? "Drag to move · tap to zoom out" : "Tap to zoom in";
        if (zoom) {   // keep the spot that was tapped under the finger
          zv.scrollLeft = fx * zImg.offsetWidth - e.clientX;
          zv.scrollTop  = fy * zImg.offsetHeight - e.clientY;
        } else {
          zv.scrollTop = zv.scrollLeft = 0;
        }
      });
      zv.querySelector(".zv-close").addEventListener("click", closeZoom);
      window.addEventListener("keydown", function (e) {
        if (e.key === "Escape" && zv.classList.contains("open")) { closeZoom(); e.stopPropagation(); }
      }, true);

      $("#planClose").addEventListener("click", closePlan);
      pm.addEventListener("click", function (e) { if (e.target === pm) closePlan(); });
      document.addEventListener("keydown", function (e) {
        if (e.key === "Escape" && pm.classList.contains("open")) closePlan();
      });
      $("#planBook").addEventListener("click", function () {
        var d = current || {};
        closePlan();
        openModal({
          title: "Book a Showing — " + (d.name || ""),
          floorplan_name: d.name || "",
          floorplan_type: d.plantype || "",
          floorplan_sqft: d.sqft || "",
          floorplan_from: d.from || "",
          community_id: d.community || "",
          community_name: d.communityName || ""
        });
      });
    }

    // ---------- photo viewer ----------
    var vw = $("#viewer");
    if (vw && window.RA_SHOTS && RA_SHOTS.length) {
      var vi = 0;
      function show(i) {
        vi = (i + RA_SHOTS.length) % RA_SHOTS.length;
        $("#viewerImg").src = RA_SHOTS[vi];
        $("#viewerN").textContent = (vi + 1) + " / " + RA_SHOTS.length;
      }
      function openV(i) { show(i); vw.classList.add("open"); document.body.style.overflow = "hidden"; }
      function closeV() { vw.classList.remove("open"); document.body.style.overflow = ""; }
      document.addEventListener("click", function (e) {
        var t = e.target.closest("[data-shot]");
        if (t) { e.preventDefault(); openV(Number(t.dataset.i)); }
      });
      $("#viewerX").addEventListener("click", closeV);
      $("#viewerPrev").addEventListener("click", function (e) { e.stopPropagation(); show(vi - 1); });
      $("#viewerNext").addEventListener("click", function (e) { e.stopPropagation(); show(vi + 1); });
      vw.addEventListener("click", function (e) { if (e.target === vw) closeV(); });
      document.addEventListener("keydown", function (e) {
        if (!vw.classList.contains("open")) return;
        if (e.key === "Escape") closeV();
        if (e.key === "ArrowLeft") show(vi - 1);
        if (e.key === "ArrowRight") show(vi + 1);
      });
    }

    initFilters();
    initReveal();
  });
})();
