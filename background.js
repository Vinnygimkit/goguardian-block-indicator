// GoGuardian Block Indicator - Background Service Worker

// Handle messages from content scripts
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.type === "checkUrl") {
    checkUrlPolicy(message.url)
      .then((result) => sendResponse(result))
      .catch((err) => sendResponse({ blocked: false, error: err.message }));
    return true; // Keep channel open for async response
  }

  if (message.type === "getSettings") {
    chrome.storage.sync.get(
      {
        enabled: true,
        showBlockIcons: true,
        showHoverIndicator: true,
        showOnGoogleSearch: true
      },
      (data) => sendResponse(data)
    );
    return true;
  }
});

async function checkUrlPolicy(url) {
  try {
    const response = await fetch(
      `https://policy.goguardian/violates/url?u=${encodeURIComponent(url)}`,
      { method: "GET" }
    );

    if (response.ok) {
      const data = await response.json();
      return {
        blocked: !!(data.violates || data.redirectUrl || data.blocked),
        data
      };
    }

    if (response.status === 403) {
      return { blocked: true };
    }

    return { blocked: false };
  } catch (err) {
    return { blocked: false, error: err.message };
  }
}

// Install default settings
chrome.runtime.onInstalled.addListener(() => {
  chrome.storage.sync.get({ enabled: true }, (data) => {
    if (data.enabled === undefined) {
      chrome.storage.sync.set({
        enabled: true,
        showBlockIcons: true,
        showHoverIndicator: true,
        showOnGoogleSearch: true
      });
    }
  });
});