/* jshint esversion: 6 */

// Dashboard module - encapsulates all dashboard functionality
const Dashboard = (function() {
  "use strict";

  // Constants
  const MAX_LOG_ENTRIES = 30;
  const KEEPALIVE_TIMEOUT = 5000;
  const DRAWER_REOPEN_TIMEOUT = 1000;
  const STATUS_FILTER_STORAGE_KEY = "alive.statusFilters";
  const statusFilters = { green: true, grey: true, amber: true, red: true };
  const SEARCH_STORAGE_KEY = "alive.search";
  // Read before the first paint by the inline script in the page head.
  const BOX_STYLE_STORAGE_KEY = "alive.boxStyle";
  const THEME_STORAGE_KEY = "alive.theme";
  const SIGNS_STORAGE_KEY = "alive.statusSigns";
  const THEMES = ["auto", "light", "dark"];
  const STATUS_MENUS = ["display", "filter"];
  const SEARCH_DEBOUNCE = 120;
  // Search fields that are not info labels; any other "key:" is an info label.
  const SEARCH_FIELDS = ["name", "id", "message"];

  // Cached DOM references
  const elements = {
    get tooltip() { return document.getElementById("tooltip"); },
    get bigBox() { return document.getElementById("big-box"); },
    get statusBar() { return document.getElementById("status-bar"); },
    get boxesGrid() { return document.getElementById("boxes-grid"); },
    get drawerContent() { return document.getElementById("drawer-content"); },
    get drawerPanel() { return document.getElementById("side-drawer-panel"); },
    get drawerBackdrop() { return document.getElementById("drawer-backdrop"); }
  };

  // Module state
  let activeBoxId = null;
  let resizingDrawer = false;
  let resizeStartX = 0;
  let resizeStartWidth = 0;
  let dashboardStale = false;
  let backgroundAccent = 0;
  let pendingDrawerReopenId = null;
  // The drawer is fetched from the server when a box is clicked. While it loads
  // drawerLoadingId is that box, and drawerMissedEvents records whether an
  // update for it arrived meanwhile (the fetched copy may then be out of date).
  let drawerRequest = 0;
  let drawerLoadingId = null;
  let drawerMissedEvents = false;
  let lastKa;
  let ka;
  let searchQuery = "";
  let searchTerms = [];
  let searchTimer = null;
  // Parsed data-info of each tile, so a search does not re-parse it every keystroke.
  const infoCache = new WeakMap();

  // Reload if re-visiting using back/forward buttons
  if (
    String(window.performance.getEntriesByType("navigation")[0].type) ===
    "back_forward"
  ) {
    location.reload();
  }

  // Register with box event source
  const source = new EventSource("/events/");

  source.onmessage = function (rawEvent) {
    const event = JSON.parse(rawEvent.data);
    switch (event.type) {
      case "keepalive":
        keepalive();
        break;

      case "updateBox":
        if (
          window.location.pathname === "/" ||
          window.location.pathname === `/box/${event.id}`
        ) {
          updateBox(event);
        }
        break;

      case "deleteBox":
        if (
          window.location.pathname === "/" ||
          window.location.pathname === `/box/${event.id}`
        ) {
          deleteBox(event.id);
        }
        break;

      case "createBox":
        if (window.location.pathname === "/") {
          createBox(event.after, event.box);
        }
        break;

      case "reloadPage":
        location.reload();
        break;
    }
  };

  source.onerror = function(error) {
    console.error("EventSource connection error:", error);
    if (elements.statusBar) {
      elements.statusBar.classList.remove("amber", "green", "grey", "noUpdate", "red");
      elements.statusBar.classList.add("noUpdate", "stale");
      const messageEl = elements.statusBar.getElementsByClassName("message")[0];
      if (messageEl) {
        messageEl.innerHTML = "Connection Lost";
      }
    }
  };

  // Box tooltip
  function boxHover(tip) {
    if (elements.tooltip) {
      elements.tooltip.textContent = tip;
      elements.tooltip.style.display = "block";
    }
  }

  function boxOut() {
    if (elements.tooltip) {
      elements.tooltip.textContent = "";
      elements.tooltip.style.display = "none";
    }
  }

  // Switch drawer tabs
  function switchDrawerTab(event, tabName) {
    const tabs = document.querySelectorAll(".drawer-tab");
    const tabContents = document.querySelectorAll(".drawer-tab-content");

    tabs.forEach(tab => tab.classList.remove("active"));
    tabContents.forEach(content => content.classList.remove("active"));

    event.currentTarget.classList.add("active");
    const targetTab = document.getElementById(`drawer-tab-${tabName}`);
    if (targetTab) {
      targetTab.classList.add("active");
    }
  }

  // Throttle helper for performance
  function throttle(func, wait) {
    let timeout;
    return function(...args) {
      if (!timeout) {
        timeout = setTimeout(() => {
          timeout = null;
          func.apply(this, args);
        }, wait);
      }
    };
  }

  function isFiltering() {
    return !Object.values(statusFilters).every(Boolean);
  }

  function showAllStatuses() {
    Object.keys(statusFilters).forEach(status => { statusFilters[status] = true; });
  }

  // Click shows only that status (clicking the only one shown again shows
  // everything). Combine adds or removes it from the statuses being shown.
  function selectStatusFilter(status, combine) {
    const onlyThis = isFiltering() && Object.keys(statusFilters).every(s => statusFilters[s] === (s === status));
    if (combine && isFiltering()) {
      statusFilters[status] = !statusFilters[status];
      if (!Object.values(statusFilters).some(Boolean)) showAllStatuses();
    } else if (onlyThis) {
      showAllStatuses();
    } else {
      Object.keys(statusFilters).forEach(s => { statusFilters[s] = s === status; });
    }
  }

  function applyStatusFilters() {
    const filtering = isFiltering();
    Object.keys(statusFilters).forEach(status => {
      elements.boxesGrid.classList.toggle(`hide-${status}`, !statusFilters[status]);
      const chip = document.querySelector(`.filter-chip[data-status="${status}"]`);
      if (chip) chip.setAttribute("aria-pressed", String(filtering && statusFilters[status]));
    });
    const allChip = document.querySelector('.filter-chip[data-status="all"]');
    if (allChip) allChip.setAttribute("aria-pressed", String(!filtering));

    updateFilterIndicator();
    closeFilteredDrawer();
    try {
      sessionStorage.setItem(STATUS_FILTER_STORAGE_KEY, JSON.stringify(statusFilters));
    } catch (error) {
      // Filtering still works when browser storage is unavailable.
    }
  }

  // The dot on the filter button and its label say what is being hidden.
  function updateFilterIndicator() {
    const toggle = document.getElementById("filter-toggle");
    if (!toggle) return;
    const parts = [];
    if (isFiltering()) {
      parts.push(`showing ${Object.keys(statusFilters).filter(s => statusFilters[s]).join(", ")}`);
    }
    if (searchTerms.length > 0) parts.push(`matching "${searchQuery.trim()}"`);
    toggle.classList.toggle("filtering", parts.length > 0);
    const label = parts.length > 0 ? `Filter boxes (${parts.join("; ")})` : "Filter boxes";
    toggle.title = `${label} (/)`;
    toggle.setAttribute("aria-label", label);
  }

  // Split a search into terms. A term is a word or "quoted words", optionally
  // prefixed with a field: name:, id:, message: or an info label such as team:.
  function parseSearch(query) {
    const terms = [];
    const pattern = /([^\s:"]+):(?:"([^"]*)"?|(\S*))|"([^"]*)"?|(\S+)/g;
    let match;
    while ((match = pattern.exec(query)) !== null) {
      if (match[1] !== undefined) {
        const key = match[1].toLowerCase();
        const value = (match[2] !== undefined ? match[2] : match[3]).toLowerCase();
        terms.push({ field: SEARCH_FIELDS.includes(key) ? key : "info", key, value });
      } else {
        const value = (match[4] !== undefined ? match[4] : match[5]).toLowerCase();
        if (value !== "") terms.push({ field: "name", value });
      }
    }
    return terms;
  }

  function boxInfo(box) {
    const raw = box.dataset.info || "";
    const cached = infoCache.get(box);
    if (cached && cached.raw === raw) return cached.labels;
    let labels = [];
    try {
      const info = raw ? JSON.parse(raw) : {};
      labels = Object.keys(info).map(key => [key.toLowerCase(), String(info[key]).toLowerCase()]);
    } catch (error) {
      // A tile with unreadable info has no labels to match.
    }
    infoCache.set(box, { raw, labels });
    return labels;
  }

  // Every term must match: words match the name or display name, an info
  // label term needs that label (any value if none is given).
  function boxMatchesSearch(box) {
    return searchTerms.every(term => {
      switch (term.field) {
        case "name":
          return (box.dataset.sortName || "").toLowerCase().includes(term.value) ||
            (box.dataset.displayName || "").toLowerCase().includes(term.value);
        case "id":
          return box.id.toLowerCase().includes(term.value);
        case "message":
          return (box.dataset.message || "").toLowerCase().includes(term.value);
        default:
          return boxInfo(box).some(([key, value]) => key === term.key && value.includes(term.value));
      }
    });
  }

  function applySearchToBox(box) {
    box.classList.toggle("search-miss", searchTerms.length > 0 && !boxMatchesSearch(box));
  }

  function setSearch(query) {
    window.clearTimeout(searchTimer);
    searchQuery = query;
    searchTerms = parseSearch(query);
    const grid = elements.boxesGrid;
    if (grid) {
      for (const box of grid.children) {
        if (box.classList.contains("box")) applySearchToBox(box);
      }
    }
    updateFilterIndicator();
    closeFilteredDrawer();

    // Keep the search in the address so a filtered screen can be bookmarked.
    const url = new URL(window.location.href);
    if (searchTerms.length > 0) {
      url.searchParams.set("q", query.trim());
    } else {
      url.searchParams.delete("q");
    }
    if (url.href !== window.location.href) history.replaceState(history.state, "", url);
    try {
      sessionStorage.setItem(SEARCH_STORAGE_KEY, query);
    } catch (error) {
      // Searching still works when browser storage is unavailable.
    }
  }

  function shortcutsHelp() {
    return document.getElementById("shortcuts-help");
  }

  function shortcutsHelpOpen() {
    const help = shortcutsHelp();
    return help !== null && help.open;
  }

  function openShortcutsHelp() {
    const help = shortcutsHelp();
    if (!help || help.open) return;
    closeMenus();
    help.showModal();
  }

  function focusSearch() {
    const input = document.getElementById("filter-search");
    if (!input) return;
    setFilterMenuOpen(true);
    input.focus();
    input.select();
  }

  // Number of boxes of each status, shown on the filter chips.
  function updateFilterCounts() {
    const grid = elements.boxesGrid;
    if (!grid) return;
    const counts = {
      green: grid.querySelectorAll(":scope > .box.green:not(.search-miss)").length,
      grey: grid.querySelectorAll(":scope > .box.grey:not(.search-miss)").length,
      amber: grid.querySelectorAll(":scope > .box.amber:not(.search-miss)").length,
      red: grid.querySelectorAll(":scope > .box.red:not(.search-miss), :scope > .box.noUpdate:not(.search-miss)").length
    };
    Object.keys(counts).forEach(status => {
      const count = document.querySelector(`.filter-chip[data-status="${status}"] .filter-count`);
      if (count) count.textContent = counts[status];
    });
  }

  // The status bar menus (display and filter); opening one closes the other.
  function setMenuOpen(name, open) {
    const toggle = document.getElementById(`${name}-toggle`);
    const popover = document.getElementById(`${name}-popover`);
    if (!toggle || !popover) return;
    if (open) STATUS_MENUS.filter(other => other !== name).forEach(other => setMenuOpen(other, false));
    popover.hidden = !open;
    toggle.setAttribute("aria-expanded", String(open));
  }

  function menuOpen(name) {
    const popover = document.getElementById(`${name}-popover`);
    return popover !== null && !popover.hidden;
  }

  function setFilterMenuOpen(open) {
    setMenuOpen("filter", open);
  }

  // Close any open menu; true if one was open.
  function closeMenus() {
    const open = STATUS_MENUS.filter(menuOpen);
    open.forEach(name => setMenuOpen(name, false));
    return open.length > 0;
  }

  function currentTheme() {
    const theme = document.documentElement.getAttribute("data-theme");
    return THEMES.includes(theme) ? theme : "auto";
  }

  // Theme: auto follows the browser (light when it has no preference); light
  // or dark override it. Saved in this browser; ?theme= overrides that.
  function setTheme(theme) {
    if (!THEMES.includes(theme)) theme = "auto";
    if (theme === "auto") {
      document.documentElement.removeAttribute("data-theme");
    } else {
      document.documentElement.setAttribute("data-theme", theme);
    }
    document.querySelectorAll(".theme-choice").forEach(button => {
      button.setAttribute("aria-pressed", String(button.dataset.themeChoice === theme));
    });
    try {
      localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch (error) {
      // The theme still applies until the page is reloaded.
    }
    const url = new URL(window.location.href);
    if (url.searchParams.has("theme")) {
      url.searchParams.set("theme", theme);
      history.replaceState(history.state, "", url);
    }
  }

  // Status signs (on by default): a shape and symbol on amber, red and grey
  // boxes. Saved in this browser; ?signs=on or ?signs=off overrides that.
  function setStatusSigns(on) {
    const value = on ? "on" : "off";
    document.documentElement.classList.toggle("status-signs", on);
    try {
      localStorage.setItem(SIGNS_STORAGE_KEY, value);
    } catch (error) {
      // The choice still applies until the page is reloaded.
    }
    const url = new URL(window.location.href);
    if (url.searchParams.has("signs")) {
      url.searchParams.set("signs", value);
      history.replaceState(history.state, "", url);
    }
  }

  // s opens the display menu with the switch focused (so Space also flips it).
  function toggleDisplayMenu() {
    const open = !menuOpen("display");
    setMenuOpen("display", open);
    // Focus the panel, not a control, so no focus ring shows until Tab is
    // pressed; the letter keys work from here.
    const popover = document.getElementById("display-popover");
    if (open && popover) popover.focus();
  }

  // Coloured boxes: fill each tile with its status colour. Saved in this
  // browser; a ?boxes=filled or ?boxes=plain address overrides it.
  function setFilledBoxes(filled) {
    const style = filled ? "filled" : "plain";
    document.documentElement.classList.toggle("filled-boxes", filled);
    try {
      localStorage.setItem(BOX_STYLE_STORAGE_KEY, style);
    } catch (error) {
      // The choice still applies until the page is reloaded.
    }
    const url = new URL(window.location.href);
    if (url.searchParams.has("boxes")) {
      url.searchParams.set("boxes", style);
      history.replaceState(history.state, "", url);
    }
  }

  function closeFilteredDrawer() {
    const box = activeBoxId !== null && document.getElementById(activeBoxId);
    if (box && window.getComputedStyle(box).display === "none") {
      closeDrawer();
    }
  }

  // Initialize the dashboard filters and drawer
  function initDashboard() {
    const liveStatus = elements.statusBar && elements.statusBar.querySelector(".message");
    if (liveStatus) {
      const rainbow = [0, 30, 55, 120, 180, 215, 275];
      const changeBackground = () => {
        const hue = rainbow[backgroundAccent];
        backgroundAccent = (backgroundAccent + 1) % rainbow.length;
        document.documentElement.style.setProperty("--page-accent-hue", String(hue));
        document.documentElement.classList.add("page-accent");
      };
      liveStatus.addEventListener("click", changeBackground);
    }
    try {
      const saved = JSON.parse(sessionStorage.getItem(STATUS_FILTER_STORAGE_KEY));
      Object.keys(statusFilters).forEach(status => {
        if (saved && typeof saved[status] === "boolean") {
          statusFilters[status] = saved[status];
        }
      });
    } catch (error) {
      // Invalid or unavailable storage leaves every status visible.
    }
    applyStatusFilters();

    const searchInput = document.getElementById("filter-search");
    if (searchInput) {
      let initialSearch = new URLSearchParams(window.location.search).get("q");
      if (initialSearch === null) {
        try {
          initialSearch = sessionStorage.getItem(SEARCH_STORAGE_KEY) || "";
        } catch (error) {
          initialSearch = "";
        }
      }
      searchInput.value = initialSearch;
      setSearch(initialSearch);

      searchInput.addEventListener("input", () => {
        window.clearTimeout(searchTimer);
        searchTimer = window.setTimeout(() => setSearch(searchInput.value), SEARCH_DEBOUNCE);
      });
      searchInput.addEventListener("keydown", event => {
        if (event.key === "Escape" && searchInput.value !== "") {
          // First Escape clears the search, the next closes the menu.
          event.stopPropagation();
          event.preventDefault();
          searchInput.value = "";
          setSearch("");
        } else if (event.key === "Enter") {
          event.preventDefault();
          setSearch(searchInput.value);
          setFilterMenuOpen(false);
          const toggle = document.getElementById("filter-toggle");
          if (toggle) toggle.focus();
        }
      });
    }

    // Status chips only: the theme buttons share the chip look.
    document.querySelectorAll(".filter-chip[data-status]").forEach(button => {
      button.addEventListener("click", event => {
        const status = button.dataset.status;
        if (status === "all") {
          showAllStatuses();
        } else {
          selectStatusFilter(status, event.ctrlKey || event.metaKey || event.shiftKey);
        }
        applyStatusFilters();
      });
    });

    STATUS_MENUS.forEach(name => {
      const toggle = document.getElementById(`${name}-toggle`);
      if (toggle) toggle.addEventListener("click", () => setMenuOpen(name, !menuOpen(name)));
    });
    document.addEventListener("click", event => {
      STATUS_MENUS.forEach(name => {
        if (menuOpen(name) && !event.target.closest(`#${name}-menu`)) setMenuOpen(name, false);
      });
    });

    document.querySelectorAll(".theme-choice").forEach(button => {
      button.setAttribute("aria-pressed", String(button.dataset.themeChoice === currentTheme()));
      button.addEventListener("click", () => setTheme(button.dataset.themeChoice));
    });

    const statusSigns = document.getElementById("status-signs");
    if (statusSigns) {
      statusSigns.checked = document.documentElement.classList.contains("status-signs");
      statusSigns.addEventListener("change", () => setStatusSigns(statusSigns.checked));
    }

    const filledBoxes = document.getElementById("filled-boxes");
    if (filledBoxes) {
      filledBoxes.checked = document.documentElement.classList.contains("filled-boxes");
      filledBoxes.addEventListener("change", () => setFilledBoxes(filledBoxes.checked));
    }

    updateFilterCounts();
    if (elements.boxesGrid) {
      let countsPending = false;
      new MutationObserver(() => {
        if (countsPending) return;
        countsPending = true;
        requestAnimationFrame(() => {
          countsPending = false;
          updateFilterCounts();
        });
      }).observe(elements.boxesGrid, { childList: true, subtree: true, attributeFilter: ["class"] });
    }

    const help = shortcutsHelp();
    if (help) {
      const opener = document.getElementById("shortcuts-open");
      if (opener) opener.addEventListener("click", openShortcutsHelp);
      help.querySelector(".shortcuts-close").addEventListener("click", () => help.close());
      // A click on the backdrop lands on the dialog itself, outside its panel.
      help.addEventListener("click", event => {
        if (event.target === help) help.close();
      });
    }

    document.addEventListener("keydown", event => {
      // While the help is open only ? (and the dialog's own Escape) do anything.
      if (shortcutsHelpOpen()) {
        if (event.key === "?") {
          event.preventDefault();
          shortcutsHelp().close();
        }
        return;
      }
      if (event.key === "Escape") {
        if (closeMenus()) return;
        closeDrawer();
        return;
      }
      if (event.ctrlKey || event.altKey || event.metaKey || event.isComposing || event.repeat ||
          event.target.matches("input:not([type=checkbox]):not([type=radio]), textarea, select") ||
          event.target.isContentEditable) return;

      if (event.key === "?") {
        event.preventDefault();
        openShortcutsHelp();
        return;
      }
      if (event.key === "/") {
        event.preventDefault();
        focusSearch();
        return;
      }

      const key = event.key.toLowerCase();
      const status = { g: "green", e: "grey", a: "amber", r: "red" }[key];
      if (status) {
        selectStatusFilter(status, event.shiftKey);
      } else if (key === "s") {
        event.preventDefault();
        toggleDisplayMenu();
        return;
      } else if (key === "t" && menuOpen("display")) {
        event.preventDefault();
        setTheme(THEMES[(THEMES.indexOf(currentTheme()) + 1) % THEMES.length]);
        return;
      } else if (key === "i" && menuOpen("display")) {
        event.preventDefault();
        const statusSigns = document.getElementById("status-signs");
        if (statusSigns) statusSigns.click();
        return;
      } else if (key === "c" && menuOpen("display")) {
        // In the display menu c switches coloured boxes; elsewhere it clears filters.
        event.preventDefault();
        const filledBoxes = document.getElementById("filled-boxes");
        if (filledBoxes) filledBoxes.click();
        return;
      } else if (key === "l") {
        showAllStatuses();
      } else if (key === "c") {
        showAllStatuses();
        const input = document.getElementById("filter-search");
        if (input) input.value = "";
        setSearch("");
      } else {
        return;
      }
      event.preventDefault();
      applyStatusFilters();
    });

    const resizeHandle = document.getElementById("drawer-resize-handle");
    if (!resizeHandle) return;

    const throttledResize = throttle(resizeDrawerToViewport, 100);
    window.addEventListener("resize", throttledResize);

    resizeHandle.addEventListener("pointerdown", event => {
      const panel = elements.drawerPanel;
      if (!panel) return;

      resizingDrawer = true;
      resizeStartX = event.clientX;
      resizeStartWidth = panel.getBoundingClientRect().width;
      resizeHandle.setPointerCapture(event.pointerId);
      document.body.classList.add("drawer-resizing");
      event.preventDefault();
    });

    resizeHandle.addEventListener("pointermove", event => {
      if (!resizingDrawer) return;

      const bounds = drawerWidthBounds();
      const width = Math.max(bounds.min, Math.min(bounds.max, resizeStartWidth + resizeStartX - event.clientX));
      if (elements.drawerPanel) {
        elements.drawerPanel.style.width = `${width}px`;
      }
      rightSizeBigBox("dashboard");
    });

    resizeHandle.addEventListener("pointerup", event => {
      resizingDrawer = false;
      resizeHandle.releasePointerCapture(event.pointerId);
      document.body.classList.remove("drawer-resizing");
    });

    sortAllBoxes();
  }

  function sortAllBoxes() {
    const grid = elements.boxesGrid;
    if (!grid) return;

    const sizeOrder = ["xlarge", "dlarge", "large", "dmedium", "medium", "dsmall", "small", "dmicro", "micro", "dot"];
    const boxElements = [];

    for (const boxElement of grid.children) {
      if (boxElement.classList.contains("box")) {
        boxElements.push({
          box: boxElement,
          rank: boxSizeRank(boxElement, sizeOrder),
          name: boxElement.dataset.sortName || ""
        });
      }
    }

    // Sort by rank (size) first, then by name
    boxElements.sort((a, b) => {
      if (a.rank !== b.rank) {
        return a.rank - b.rank;
      }
      return a.name.localeCompare(b.name);
    });

    // Re-append in sorted order
    boxElements.forEach(item => {
      grid.appendChild(item.box);
    });
  }

function drawerWidthBounds() {
  return {
    min: window.innerWidth * 0.3,
    max: window.innerWidth * 0.4,
  };
}

function resizeDrawerToViewport() {
  let panel = document.getElementById("side-drawer-panel");
  if (panel === null || !panel.classList.contains("is-open")) {
    return;
  }
  let bounds = drawerWidthBounds();
  let width = panel.getBoundingClientRect().width;
  width = Math.max(bounds.min, Math.min(bounds.max, width));
  panel.style.width = width + "px";
  rightSizeBigBox("dashboard");
}

// Box click
function boxClick(id) {
  const box = document.getElementById(id);
  if (box === null || window.getComputedStyle(box).display === "none") {
    if (activeBoxId === id) closeDrawer();
    return;
  }

  if (activeBoxId !== null) {
    let previous = document.getElementById(activeBoxId);
    if (previous !== null) {
      previous.classList.remove("selected");
    }
  }

  activeBoxId = id;
  document.getElementById(id).classList.add("selected");
  loadDrawer(id);
  document.getElementById("side-drawer-panel").classList.add("is-open");
  document.getElementById("side-drawer-panel").setAttribute("aria-hidden", "false");
  document.getElementById("drawer-backdrop").classList.add("is-visible");
  document.body.classList.add("drawer-open");
  rightSizeBigBox("dashboard");
  sortAllBoxes();
}

// Fetch the drawer for a box. The HTML is rendered and escaped by the server's
// drawerInfo template. If an update for the box arrives while it loads, the
// copy may be missing it, so fetch again (up to three times in all).
async function loadDrawer(id) {
  const request = ++drawerRequest;
  const content = document.getElementById("drawer-content");
  drawerLoadingId = id;
  if (content.dataset.boxId !== id) {
    content.dataset.boxId = id;
    content.innerHTML = '<p class="drawer-loading">Loading…</p>';
  }

  for (let attempt = 0; attempt < 3; attempt++) {
    drawerMissedEvents = false;
    let html;
    try {
      const response = await fetch(`/box/${encodeURIComponent(id)}/drawer`, { cache: "no-store" });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      html = await response.text();
    } catch (error) {
      if (request === drawerRequest) {
        drawerLoadingId = null;
        content.innerHTML = '<p class="drawer-loading">Could not load details.</p>';
      }
      return;
    }
    if (request !== drawerRequest || activeBoxId !== id) return;
    if (drawerMissedEvents && attempt < 2) continue;

    const activeTab = content.querySelector(".drawer-tab.active");
    const tabName = activeTab && activeTab.textContent.trim() === "Events" ? "events" : null;
    content.innerHTML = html;
    drawerLoadingId = null;
    if (tabName) {
      const eventsTab = Array.from(content.querySelectorAll(".drawer-tab")).find(tab => tab.textContent.trim() === "Events");
      if (eventsTab) eventsTab.click();
    }
    return;
  }
}

function closeDrawer() {
  drawerRequest++;
  drawerLoadingId = null;
  if (activeBoxId !== null) {
    let target = document.getElementById(activeBoxId);
    if (target !== null) {
      target.classList.remove("selected");
    }
  }
  activeBoxId = null;
  document.getElementById("drawer-content").innerHTML = "";
  delete document.getElementById("drawer-content").dataset.boxId;
  document.getElementById("side-drawer-panel").classList.remove("is-open");
  document.getElementById("side-drawer-panel").setAttribute("aria-hidden", "true");
  document.getElementById("drawer-backdrop").classList.remove("is-visible");
  document.body.classList.remove("drawer-open");
  rightSizeBigBox("dashboard");
  sortAllBoxes();
}

function clearDashboardBoxes() {
  let grid = document.getElementById("boxes-grid");
  if (grid === null) {
    return;
  }
  grid.classList.add("stale");
  activeBoxId = null;
  let drawerContent = document.getElementById("drawer-content");
  let drawerPanel = document.getElementById("side-drawer-panel");
  let drawerBackdrop = document.getElementById("drawer-backdrop");
  drawerRequest++;
  drawerLoadingId = null;
  if (drawerContent !== null) {
    drawerContent.innerHTML = "";
    delete drawerContent.dataset.boxId;
  }
  if (drawerPanel !== null) drawerPanel.classList.remove("is-open");
  if (drawerBackdrop !== null) drawerBackdrop.classList.remove("is-visible");
  document.body.classList.remove("drawer-open");
  dashboardStale = true;
}

  // Create box
  function createBox(after, box) {
    const title = box.displayName || box.name;

    const divContent = `
      <div onclick='boxClick(this.id)' onmouseover='boxHover(this.dataset.sortName)' onmouseout='boxOut()' id='${escapeHtml(box.id)}' data-sort-name='${escapeHtml(box.name)}' class='${escapeHtml(box.status)} ${escapeHtml(box.size)} box'>
        <p class='title'>${escapeHtml(title)}</p>
        <div class='stat'><span class='stat-value'></span></div>
        <p class='maxTBU'>${escapeHtml(box.maxTBU || '')}</p>
        <p class='expireAfter'>${escapeHtml(box.expireAfter || '')}</p>
      </div>
    `;

    const grid = elements.boxesGrid;
    if (!grid) return;

    const precedingBox = document.getElementById(after);
    if (precedingBox) {
      precedingBox.insertAdjacentHTML("afterEnd", divContent);
    } else {
      grid.insertAdjacentHTML("beforeend", divContent);
    }

    const newBox = document.getElementById(box.id);
    if (!newBox) return;

    setBoxStat(newBox, box.stat);
    // Set as properties so API supplied text is never parsed as HTML.
    if (box.displayName) newBox.dataset.displayName = box.displayName;
    newBox.dataset.message = box.lastMessage || "";
    if (box.info && Object.keys(box.info).length > 0) newBox.dataset.info = JSON.stringify(box.info);
    applySearchToBox(newBox);

    placeBoxInSizeOrder(newBox);
    if (pendingDrawerReopenId === box.id) {
      pendingDrawerReopenId = null;
      boxClick(box.id);
    }
  }

function placeBoxInSizeOrder(boxElement) {
  let grid = document.getElementById("boxes-grid");
  let sizeOrder = ["xlarge", "dlarge", "large", "dmedium", "medium", "dsmall", "small", "dmicro", "micro", "dot"];
  let boxRank = boxSizeRank(boxElement, sizeOrder);
  if (boxRank === -1) {
    return;
  }

  boxElement.remove();

  let low = 0;
  let high = grid.children.length;
  while (low < high) {
    let middle = Math.floor((low + high) / 2);
    let candidate = grid.children[middle];
    let candidateRank = boxSizeRank(candidate, sizeOrder);
    if (candidateRank < boxRank ||
      (candidateRank === boxRank && candidate.dataset.sortName.localeCompare(boxElement.dataset.sortName) < 0)) {
      low = middle + 1;
    } else {
      high = middle;
    }
  }

  let candidate = grid.children[low];
  if (candidate !== undefined) {
    grid.insertBefore(boxElement, candidate);
  } else {
    grid.append(boxElement);
  }
}

function boxSizeRank(boxElement, sizeOrder) {
  return sizeOrder.findIndex(size => boxElement.classList.contains(size));
}

// Remove box
function deleteBox(id) {
  let target = document.getElementById(id);
  if (target !== null) {
    target.parentNode.removeChild(target);
  }
  if (activeBoxId === id) {
    pendingDrawerReopenId = id;
    window.setTimeout(() => {
      if (pendingDrawerReopenId === id) {
        pendingDrawerReopenId = null;
        closeDrawer();
      }
    }, DRAWER_REOPEN_TIMEOUT);
  }
}

  // Update box
  function updateBox(event) {
    const targetBox = document.getElementById(event.id);

    if (targetBox) {
      changeAlertLevel(targetBox, event.status, event.lastMessage);
      targetBox.dataset.message = event.lastMessage || "";
      applySearchToBox(targetBox);
      closeFilteredDrawer();
    }

    if (activeBoxId === event.id && elements.drawerContent) {
      if (drawerLoadingId === event.id) {
        drawerMissedEvents = true;
      } else {
        updateDetailContent(elements.drawerContent, event);
      }
    }

    if (!targetBox) return;

  if (event.stat !== undefined && event.stat !== null) {
    setBoxStat(targetBox, event.stat);
  }

  if (hasMetadataValue(event.maxTBU)) {
    const t = targetBox.getElementsByClassName("maxTBU")[0];
    if (t) {
      if (t.tagName === "TR") {
        t.getElementsByTagName("TD")[0].innerHTML = event.maxTBU;
        t.style.display = "table-row";
      } else {
        t.innerHTML = event.maxTBU;
      }
    }
  }

  if (hasMetadataValue(event.expireAfter)) {
    const t = targetBox.getElementsByClassName("expireAfter")[0];
    if (t) {
      if (t.tagName === "TR") {
        t.getElementsByTagName("TD")[0].innerHTML = event.expireAfter;
        t.style.display = "table-row";
      } else {
        t.innerHTML = event.expireAfter;
      }
    }
  }
}

  function updateDetailContent(content, event) {
    const statusValue = event.status === "noUpdate" ? "red" : event.status || "grey";

    // Update drawer header wrapper with new status color
    const headerWrapper = content.querySelector(".drawer-header-wrapper");
    if (headerWrapper) {
      headerWrapper.classList.remove("amber", "green", "grey", "noUpdate", "red");
      headerWrapper.classList.add(statusValue);
    }

    // Update latest update section with event card style
    const latestUpdateSection = content.querySelector(".drawer-latest-update");
    if (latestUpdateSection) {
      const latestCard = latestUpdateSection.querySelector(".event-log-card");
      if (latestCard) {
        latestCard.classList.remove("amber", "green", "grey", "noUpdate", "red");
        latestCard.classList.add(statusValue);

        const statusLabel = latestCard.querySelector(".event-status");
        if (statusLabel) statusLabel.textContent = statusValue;

        const messageEl = latestCard.querySelector(".event-message");
        if (messageEl) messageEl.textContent = event.lastMessage;

        const timeEl = latestCard.querySelector("small");
        if (timeEl) timeEl.textContent = myTime();

      // Update indicators
      const eventLeading = latestCard.querySelector(".event-leading");
      if (eventLeading !== null) {
        eventLeading.innerHTML = '';
        if (hasMetadataValue(event.maxTBU)) {
          const maxTBUIndicator = document.createElement("span");
          maxTBUIndicator.className = "event-indicator";
          maxTBUIndicator.setAttribute("aria-label", `Max TBU: ${event.maxTBU}`);
          maxTBUIndicator.title = `Max TBU: ${event.maxTBU}`;
          maxTBUIndicator.innerHTML = `<svg class="event-icon" viewBox="0 0 24 24" aria-hidden="true"><polyline points="22 12 18 12 15 21 9 3 6 12 2 12"></polyline></svg><span>${event.maxTBU}</span>`;
          eventLeading.appendChild(maxTBUIndicator);
        }
        if (hasMetadataValue(event.expireAfter)) {
          const expireAfterIndicator = document.createElement("span");
          expireAfterIndicator.className = "event-indicator";
          expireAfterIndicator.setAttribute("aria-label", `Expires after: ${event.expireAfter}`);
          expireAfterIndicator.title = `Expires after: ${event.expireAfter}`;
          expireAfterIndicator.innerHTML = `<svg class="event-icon" viewBox="0 0 24 24" aria-hidden="true"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path><line x1="10" y1="11" x2="10" y2="17"></line><line x1="14" y1="11" x2="14" y2="17"></line></svg><span>${event.expireAfter}</span>`;
          eventLeading.appendChild(expireAfterIndicator);
        }
      }
    }
  }

    // Legacy support for old structure
    const dot = content.querySelector(".drawer-status-dot");
    const strip = content.querySelector(".drawer-status-strip");
    const message = content.querySelector(".drawer-message");
    const updated = content.querySelector(".drawer-last-updated");

    if (dot) {
      dot.classList.remove("amber", "green", "grey", "noUpdate", "red");
      dot.classList.add(statusValue);
    }
    if (strip) {
      strip.classList.remove("amber", "green", "grey", "noUpdate", "red");
      strip.classList.add(statusValue);
    }
    if (message) message.textContent = event.lastMessage;
    if (updated) updated.textContent = myTime();

    // An omitted stat leaves the current one unchanged, "" clears it.
    if (event.stat != null) {
      setDrawerStat(content, event.stat);
    }

    // Omitted timing fields leave the box's current settings unchanged.
    if (event.maxTBU != null) {
      updateOptionalMetadata(content, "maxTBU", "Max TBU", "drawer-max-tbu-label", "drawer-max-tbu", event.maxTBU);
    }
    if (event.expireAfter != null) {
      updateOptionalMetadata(content, "expireAfter", "Expires after", "drawer-expire-after-label", "drawer-expire-after", event.expireAfter);
    }

    const card = createEventCard(statusValue, event.lastMessage, null);
    addEventIndicator(card, "activity", "Max TBU", event.maxTBU);
    addEventIndicator(card, "trash-2", "Expires after", event.expireAfter);

    const log = content.querySelector(".event-log");
    if (log) {
      log.prepend(card);
      while (log.children.length > MAX_LOG_ENTRIES) {
        log.lastElementChild.remove();
      }
    }
  }

  function createEventCard(status, message, timestamp) {
    const statusValue = status === "noUpdate" ? "red" : status || "grey";
    const card = document.createElement("div");
    card.className = `event-log-card ${statusValue}`;
    card.innerHTML = '<div class="event-body"><div class="event-top"><strong class="event-status"></strong><div class="event-leading"></div></div><div class="event-message"></div><small></small></div>';
    card.getElementsByClassName("event-status")[0].textContent = statusValue;
    card.getElementsByClassName("event-message")[0].textContent = message;
    card.getElementsByTagName("small")[0].textContent = myTime(timestamp);
    return card;
  }

  function addEventIndicator(card, icon, label, value) {
    if (!hasMetadataValue(value)) return;

    const indicator = document.createElement("span");
    indicator.className = "event-indicator";
    indicator.setAttribute("aria-label", `${label}: ${value}`);
    indicator.title = `${label}: ${value}`;
    indicator.innerHTML = icon === "activity"
      ? `<svg class="event-icon" viewBox="0 0 24 24" aria-hidden="true"><polyline points="22 12 18 12 15 21 9 3 6 12 2 12"></polyline></svg><span>${value}</span>`
      : `<svg class="event-icon" viewBox="0 0 24 24" aria-hidden="true"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path><line x1="10" y1="11" x2="10" y2="17"></line><line x1="14" y1="11" x2="14" y2="17"></line></svg><span>${value}</span>`;

    const eventLeading = card.getElementsByClassName("event-leading")[0];
    if (eventLeading) {
      eventLeading.append(indicator);
    }
  }

  function metadataIcon(icon, label) {
    if (icon === "activity") {
      return `<svg class="metadata-icon" viewBox="0 0 24 24" aria-label="${label}"><polyline points="22 12 18 12 15 21 9 3 6 12 2 12"></polyline></svg>`;
    }
    return `<svg class="metadata-icon" viewBox="0 0 24 24" aria-label="${label}"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path><line x1="10" y1="11" x2="10" y2="17"></line><line x1="14" y1="11" x2="14" y2="17"></line></svg>`;
  }

  function hasMetadataValue(value) {
    // Allow any truthy value including "0s" and other duration strings
    return value !== null && value !== undefined && value !== "";
  }

  function updateOptionalMetadata(content, field, label, labelClass, valueClass, value) {
    let valueElement = content.querySelector(`.${valueClass}`);
    let labelElement = content.querySelector(`.${labelClass}`);

    if (!hasMetadataValue(value) || value === "0s") {
      if (valueElement) valueElement.remove();
      if (labelElement) labelElement.remove();
      return;
    }

    if (!valueElement || !labelElement) {
      const metadata = content.querySelector(".drawer-meta");
      if (!metadata) return;

      labelElement = document.createElement("dt");
      labelElement.className = labelClass;
      labelElement.textContent = label;

      const valueContainer = document.createElement("dd");
      valueContainer.className = valueClass;
      valueContainer.insertAdjacentHTML("beforeend", metadataIcon(field === "maxTBU" ? "activity" : "trash-2", label));

      valueElement = document.createElement("span");
      valueElement.className = "drawer-metadata-value";
      valueContainer.append(valueElement);
      metadata.append(labelElement, valueContainer);
    }

    const valueText = valueElement.querySelector(".drawer-metadata-value");
    if (valueText) {
      valueText.textContent = value;
    } else {
      valueElement.textContent = value;
    }
  }

  // Keepalive
  function keepalive() {
    if (dashboardStale) {
      location.reload();
      return;
    }

    const ct = Date.now();
    if (lastKa && lastKa + 60000 < ct) {
      location.reload();
    }
    lastKa = ct;

    const target = elements.statusBar;
    if (!target) return;

    target.classList.remove("amber", "green", "grey", "noUpdate", "red", "stale");
    target.classList.add("green");

    const messageEl = target.getElementsByClassName("message")[0];
    const lastUpdatedEl = target.getElementsByClassName("lastUpdated")[0];

    if (messageEl) messageEl.innerHTML = "Live";
    if (lastUpdatedEl) lastUpdatedEl.textContent = `Last update ${myTimeNoMillis()}`;

    if (ka) {
      clearTimeout(ka);
    }

    ka = setTimeout(() => {
      target.classList.remove("amber", "green", "grey", "noUpdate", "red");
      target.classList.add("noUpdate", "stale");
      if (messageEl) messageEl.innerHTML = "Disconnected";
      clearDashboardBoxes();
    }, KEEPALIVE_TIMEOUT);
  }

// Print time in my preferred format
function myTime(t) {
  let r;
  if (t != null) {
    r = new Date(t);
  } else {
    r = new Date();
  }
  return r.toISOString();
}

// Print time without milliseconds (up to seconds only)
function myTimeNoMillis(t) {
  let r;
  if (t != null) {
    r = new Date(t);
  } else {
    r = new Date();
  }
  return r.toISOString().split('.')[0].replace('T', ' ');
}

// Pad a string
function pad(n, width, z) {
  z = z || "0";
  n = n + "";
  return n.length >= width ? n : new Array(width - n.length + 1).join(z) + n;
}

// Escape text for use inside HTML markup or a quoted attribute.
function escapeHtml(value) {
  return String(value === null || value === undefined ? "" : value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

// Set the stat shown in a dashboard tile or on the full box page
// (textContent, so it is not parsed as HTML)
function setBoxStat(boxElement, stat) {
  const statValue = boxElement.querySelector(".stat-value");
  if (statValue) statValue.textContent = stat || "";

  const infoRow = boxElement.querySelector(".info-stat");
  if (infoRow) {
    const infoValue = infoRow.querySelector(".info-stat-value");
    if (infoValue) infoValue.textContent = stat || "";
    infoRow.style.display = stat ? "table-row" : "none";
  }
}

// Add, update or remove the Stat row (placed after Size) in a box's details
function setDrawerStat(content, stat) {
  let label = content.querySelector(".drawer-stat-label");
  let value = content.querySelector(".drawer-stat");

  if (!stat) {
    if (label) label.remove();
    if (value) value.remove();
    return;
  }

  if (!label || !value) {
    const metadata = content.querySelector(".drawer-meta");
    if (!metadata) return;

    label = document.createElement("dt");
    label.className = "drawer-stat-label";
    label.textContent = "Stat";

    value = document.createElement("dd");
    value.className = "drawer-stat";
    const valueText = document.createElement("span");
    valueText.className = "drawer-metadata-value";
    value.append(valueText);

    const sizeLabel = Array.from(metadata.querySelectorAll("dt")).find(dt => dt.textContent === "Size");
    const sizeValue = sizeLabel ? sizeLabel.nextElementSibling : null;
    if (sizeValue) {
      sizeValue.after(label, value);
    } else {
      metadata.append(label, value);
    }
  }

  value.querySelector(".drawer-metadata-value").textContent = stat;
}

// Change alert level of a box
function changeAlertLevel(target, status, message) {
  if (["amber", "green", "grey", "noUpdate", "red"].indexOf(status) === -1) {
    status = "grey";
  }
  target.classList.remove("amber", "green", "grey", "noUpdate", "red");
  target.classList.add(status);
  const statusCell = target.querySelector(".info-status");
  if (statusCell) statusCell.textContent = status;
  let tileMessage = target.getElementsByClassName("message")[0];
  if (tileMessage !== undefined) {
    tileMessage.textContent = message;
  }
  let tileLastUpdated = target.getElementsByClassName("lastUpdated")[0];
  if (tileLastUpdated !== undefined) {
    tileLastUpdated.innerHTML = myTime();
  }
  let pMessages = target.getElementsByClassName("previousMessages");
  if (typeof (pMessages[0] != "undefined") && pMessages[0] != null) {
    const entry = document.createElement("li");
    entry.textContent = `${myTime()}: ${status.toUpperCase()} (${message})`;
    pMessages[0].prepend(entry);
  }
}

  // Make big box to fit as many biggest boxes as will fit the current window
  function rightSizeBigBox(pageType) {
    const bigBox = elements.bigBox;
    if (!bigBox) return;

    let widthBox;
    if (pageType === "dashboard") {
      let drawerWidth = 0;
      if (document.body.classList.contains("drawer-open") && elements.drawerPanel) {
        drawerWidth = elements.drawerPanel.getBoundingClientRect().width;
      }
      // Reduce width to prevent status bar overflow (subtract extra margin)
      widthBox = document.documentElement.clientWidth - drawerWidth - 8;
    } else {
      widthBox = window.innerWidth - 30;
    }
    bigBox.style.width = `${widthBox}px`;
  }

  // Public API - expose functions that need to be called from HTML
  return {
    boxHover,
    boxOut,
    boxClick,
    closeDrawer,
    initDashboard,
    keepalive,
    rightSizeBigBox,
    switchDrawerTab
  };
})();

// Make functions available globally for HTML inline event handlers
window.boxHover = Dashboard.boxHover;
window.boxOut = Dashboard.boxOut;
window.boxClick = Dashboard.boxClick;
window.closeDrawer = Dashboard.closeDrawer;
window.initDashboard = Dashboard.initDashboard;
window.keepalive = Dashboard.keepalive;
window.rightSizeBigBox = Dashboard.rightSizeBigBox;
window.switchDrawerTab = Dashboard.switchDrawerTab;
