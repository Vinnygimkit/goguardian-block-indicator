// GoGuardian Block Indicator - Popup Script

const toggles = {
  "toggle-enabled": "enabled",
  "toggle-block-icons": "showBlockIcons",
  "toggle-hover": "showHoverIndicator",
  "toggle-google": "showOnGoogleSearch"
};

const statusText = document.getElementById("status-text");

// Load current settings
chrome.storage.sync.get(
  {
    enabled: true,
    showBlockIcons: true,
    showHoverIndicator: true,
    showOnGoogleSearch: true
  },
  (data) => {
    for (const [id, key] of Object.entries(toggles)) {
      const el = document.getElementById(id);
      if (el) {
        el.checked = data[key];
      }
    }
    updateStatus(data.enabled);
    updateDisabledState(data.enabled);
  }
);

// Handle toggle changes
for (const [id, key] of Object.entries(toggles)) {
  const el = document.getElementById(id);
  if (el) {
    el.addEventListener("change", () => {
      const update = { [key]: el.checked };
      chrome.storage.sync.set(update);
      updateStatus(el.checked && key === "enabled" ? el.checked : undefined);

      if (key === "enabled") {
        updateDisabledState(el.checked);
      }
    });
  }
}

function updateStatus(enabled) {
  if (enabled === undefined) {
    chrome.storage.sync.get({ enabled: true }, (data) => {
      enabled = data.enabled;
      renderStatus(enabled);
    });
  } else {
    renderStatus(enabled);
  }
}

function renderStatus(enabled) {
  statusText.textContent = enabled ? "Active" : "Disabled";
  statusText.className = "status" + (enabled ? "" : " disabled");
}

function updateDisabledState(enabled) {
  const rows = document.querySelectorAll(".setting-row:not(:first-child)");
  rows.forEach((row) => {
    row.style.opacity = enabled ? "1" : "0.4";
    row.style.pointerEvents = enabled ? "auto" : "none";
  });
}