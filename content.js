// GoGuardian Block Indicator v2 - Content Script
(function () {
  "use strict";

  // ============ CONFIGURATION ============
  const CONFIG = {
    POLICY_ENDPOINT: "https://policy.goguardian",
    CACHE_TTL: 60000, // 60 seconds cache
    HOVER_DELAY: 200,
    GOOGLE_SEARCH_SELECTORS: [
      "#search .g a[href]",
      "#rso .g a[href]",
      "#search a[href^='http']",
      "#rso a[href^='http']",
      ".g a[href]",
      "div[data-hveid] a[href^='http']"
    ],
    RETRY_ATTEMPTS: 3,
    RETRY_DELAY: 500,
    OBSERVER_DEBOUNCE: 300
  };

  // ============ STATE ============
  let cache = new Map();
  let settings = {
    enabled: true,
    showBlockIcons: true,
    showHoverIndicator: true,
    showOnGoogleSearch: true
  };
  let indicator = null;
  let hoverTimeout = null;
  let observerDebounce = null;
  let processedLinks = new WeakSet();
  let iconUrl = chrome.runtime.getURL("goguardianicon.svg");

  // ============ LOAD SETTINGS ============
  chrome.storage.sync.get(
    {
      enabled: true,
      showBlockIcons: true,
      showHoverIndicator: true,
      showOnGoogleSearch: true
    },
    (data) => {
      settings = { ...settings, ...data };
      if (settings.enabled) {
        init();
      }
    }
  );

  // Listen for settings changes
  chrome.storage.onChanged.addListener((changes) => {
    for (const key in changes) {
      if (changes[key].newValue !== undefined) {
        settings[key] = changes[key].newValue;
      }
    }
    if (!settings.enabled) {
      removeAllIndicators();
    } else {
      init();
    }
  });

  // ============ INITIALIZATION ============
  function init() {
    createIndicator();
    setupHoverListeners();
    setupMutationObserver();

    // Process existing links
    setTimeout(() => {
      processExistingLinks();
      if (isGoogleSearch()) {
        processGoogleSearchLinks();
      }
    }, 500);
  }

  // ============ INDICATOR ELEMENT ============
  function createIndicator() {
    if (indicator) return;
    indicator = document.createElement("div");
    indicator.id = "gg-block-indicator";
    document.body.appendChild(indicator);
  }

  // ============ URL CHECKING ============
  function getHostname(url) {
    try {
      if (!url.startsWith("http://") && !url.startsWith("https://")) {
        url = "https://" + url;
      }
      return new URL(url).hostname.replace(/^www\./, "");
    } catch {
      return "";
    }
  }

  function getCachedResult(url) {
    const cached = cache.get(url);
    if (cached && Date.now() - cached.timestamp < CONFIG.CACHE_TTL) {
      return cached;
    }
    cache.delete(url);
    return null;
  }

  function setCachedResult(url, blocked) {
    cache.set(url, { blocked, timestamp: Date.now() });
    // Limit cache size
    if (cache.size > 200) {
      const firstKey = cache.keys().next().value;
      cache.delete(firstKey);
    }
  }

  async function checkUrlBlocked(url, retries = CONFIG.RETRY_ATTEMPTS) {
    const cached = getCachedResult(url);
    if (cached) return cached.blocked;

    try {
      const response = await fetch(
        `${CONFIG.POLICY_ENDPOINT}/violates/url?u=${encodeURIComponent(url)}`,
        {
          method: "GET",
          headers: { Accept: "application/json" }
        }
      );

      if (response.ok) {
        const data = await response.json();
        const blocked = !!(
          data.violates ||
          data.redirectUrl ||
          data.blocked
        );
        setCachedResult(url, blocked);
        return blocked;
      }

      // If 403 or other error, try alternate check
      if (response.status === 403) {
        setCachedResult(url, true);
        return true;
      }

      throw new Error(`HTTP ${response.status}`);
    } catch (err) {
      if (retries > 0) {
        await new Promise((r) => setTimeout(r, CONFIG.RETRY_DELAY));
        return checkUrlBlocked(url, retries - 1);
      }
      // Fallback: check if it's a known blocked domain pattern
      return fallbackCheck(url);
    }
  }

  function fallbackCheck(url) {
    const hostname = getHostname(url);
    const knownBlocked = [
      "blocked.com-default.ws",
      "blocked.goguardian.com"
    ];
    return knownBlocked.some((d) => hostname.includes(d));
  }

  // ============ HOVER INDICATOR ============
  function setupHoverListeners() {
    document.addEventListener(
      "mouseover",
      (e) => {
        if (!settings.enabled || !settings.showHoverIndicator) return;

        const link = e.target.closest("a[href]");
        if (!link) return;

        const href = link.href;
        if (!href || href.startsWith("javascript:") || href === "#") return;

        clearTimeout(hoverTimeout);
        hoverTimeout = setTimeout(() => {
          showHoverIndicator(link, e.clientX, e.clientY);
        }, CONFIG.HOVER_DELAY);
      },
      { passive: true }
    );

    document.addEventListener(
      "mousemove",
      (e) => {
        if (indicator && indicator.style.display === "flex") {
          indicator.style.left = e.clientX + 15 + "px";
          indicator.style.top = e.clientY + 20 + "px";
        }
      },
      { passive: true }
    );

    document.addEventListener(
      "mouseout",
      (e) => {
        const link = e.target.closest("a[href]");
        if (link) {
          clearTimeout(hoverTimeout);
          hideIndicator();
        }
      },
      { passive: true }
    );
  }

  async function showHoverIndicator(link, x, y) {
    const href = link.href;
    const hostname = getHostname(href);
    if (!hostname) return;

    // Show checking state
    indicator.className = "gg-checking";
    indicator.innerHTML = `
      <span class="gg-spinner"></span>
      <span class="gg-ind-text">Checking...</span>
      <span class="gg-ind-domain">${hostname}</span>
    `;
    indicator.style.left = x + 15 + "px";
    indicator.style.top = y + 20 + "px";
    indicator.style.display = "flex";

    try {
      const blocked = await checkUrlBlocked(href);
      indicator.className = blocked ? "gg-blocked" : "gg-unblocked";
      indicator.innerHTML = `
        <span class="gg-ind-icon">${
          blocked
            ? `<img src="${iconUrl}" width="16" height="16" alt="blocked">`
            : `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#16a34a" stroke-width="2"><path d="M20 6L9 17l-5-5"/></svg>`
        }</span>
        <span class="gg-ind-text">${blocked ? "Blocked" : "Unblocked"}</span>
        <span class="gg-ind-domain">${hostname}</span>
      `;
    } catch {
      hideIndicator();
    }
  }

  function hideIndicator() {
    if (indicator) {
      indicator.style.display = "none";
    }
  }

  // ============ GOOGLE SEARCH LINKS ============
  function isGoogleSearch() {
    const host = window.location.hostname;
    return (
      host === "www.google.com" ||
      host === "google.com" ||
      host.endsWith(".google.com")
    );
  }

  function processGoogleSearchLinks() {
    if (!settings.enabled || !settings.showOnGoogleSearch) return;

    CONFIG.GOOGLE_SEARCH_SELECTORS.forEach((selector) => {
      try {
        const links = document.querySelectorAll(selector);
        links.forEach((link) => {
          if (processedLinks.has(link)) return;
          processedLinks.add(link);
          processLink(link, true);
        });
      } catch {}
    });
  }

  // ============ INLINE BLOCK ICONS ============
  async function processLink(link, isGoogle = false) {
    if (!settings.showBlockIcons) return;
    if (processedLinks.has(link)) return;
    processedLinks.add(link);

    const href = link.href;
    if (!href || href.startsWith("javascript:") || href === "#") return;

    const hostname = getHostname(href);
    if (!hostname) return;

    // Skip Google's own links
    if (
      hostname === "google.com" ||
      hostname === "www.google.com" ||
      hostname.endsWith(".google.com")
    ) {
      return;
    }

    try {
      const blocked = await checkUrlBlocked(href);

      if (blocked && settings.showBlockIcons) {
        addBlockIcon(link, hostname, isGoogle);
      }
    } catch {}
  }

  function addBlockIcon(link, hostname, isGoogle = false) {
    // Don't add duplicate icons
    if (link.querySelector(".gg-inline-block-icon")) return;

    const icon = document.createElement("span");
    icon.className = "gg-inline-block-icon" + (isGoogle ? " gg-google-result" : "");
    icon.setAttribute("data-tooltip", `Blocked by GoGuardian: ${hostname}`);
    icon.innerHTML = `<img src="${iconUrl}" width="14" height="14" alt="Blocked by GoGuardian">`;

    // Insert icon after the link text
    if (isGoogle) {
      // For Google search, try to add next to the title
      const h3 = link.closest(".g")?.querySelector("h3");
      if (h3) {
        h3.style.display = "inline-flex";
        h3.style.alignItems = "center";
        h3.style.gap = "4px";
        h3.appendChild(icon);
      } else {
        link.appendChild(icon);
      }
    } else {
      link.appendChild(icon);
    }
  }

  function processExistingLinks() {
    if (!settings.showBlockIcons) return;

    const links = document.querySelectorAll("a[href]");
    const batchSize = 20;
    let index = 0;

    function processBatch() {
      const batch = Array.from(links).slice(index, index + batchSize);
      batch.forEach((link) => processLink(link, isGoogleSearch()));
      index += batchSize;

      if (index < links.length) {
        requestAnimationFrame(processBatch);
      }
    }

    processBatch();
  }

  function removeAllIndicators() {
    hideIndicator();
    document.querySelectorAll(".gg-inline-block-icon").forEach((el) => el.remove());
    processedLinks = new WeakSet();
  }

  // ============ MUTATION OBSERVER ============
  function setupMutationObserver() {
    const observer = new MutationObserver((mutations) => {
      if (!settings.enabled) return;

      clearTimeout(observerDebounce);
      observerDebounce = setTimeout(() => {
        let hasNewLinks = false;

        for (const mutation of mutations) {
          for (const node of mutation.addedNodes) {
            if (node.nodeType === 1) {
              if (node.tagName === "A" && node.href) {
                hasNewLinks = true;
                processLink(node, isGoogleSearch());
              } else if (node.querySelectorAll) {
                const links = node.querySelectorAll("a[href]");
                if (links.length > 0) {
                  hasNewLinks = true;
                  links.forEach((link) => processLink(link, isGoogleSearch()));
                }
              }
            }
          }
        }

        // Re-process Google search if on Google
        if (isGoogleSearch() && hasNewLinks) {
          processGoogleSearchLinks();
        }
      }, CONFIG.OBSERVER_DEBOUNCE);
    });

    observer.observe(document.body, {
      childList: true,
      subtree: true
    });
  }

  // ============ PERIODIC RE-CHECK (fixes missing indicators) ============
  setInterval(() => {
    if (!settings.enabled) return;

    if (isGoogleSearch()) {
      processGoogleSearchLinks();
    }

    // Re-check links that might have been missed
    const links = document.querySelectorAll("a[href]");
    let processed = 0;
    links.forEach((link) => {
      if (!processedLinks.has(link) && processed < 10) {
        processLink(link, isGoogleSearch());
        processed++;
      }
    });
  }, 5000);

  // ============ HANDLE SPA NAVIGATION ============
  let lastUrl = window.location.href;
  const urlObserver = new MutationObserver(() => {
    if (window.location.href !== lastUrl) {
      lastUrl = window.location.href;
      setTimeout(() => {
        processedLinks = new WeakSet();
        if (isGoogleSearch()) {
          processGoogleSearchLinks();
        } else {
          processExistingLinks();
        }
      }, 1000);
    }
  });

  urlObserver.observe(document.body, {
    childList: true,
    subtree: true
  });

  // Also listen for popstate
  window.addEventListener("popstate", () => {
    setTimeout(() => {
      processedLinks = new WeakSet();
      if (isGoogleSearch()) {
        processGoogleSearchLinks();
      }
    }, 1000);
  });
})();