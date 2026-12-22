// Chrome-only side-panel behavior. Safari uses action.default_popup and does not
// expose chrome.sidePanel; keep the shared source safe in both browsers.
if (chrome.sidePanel?.setPanelBehavior) {
  chrome.runtime.onInstalled.addListener(() => {
    chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => undefined);
  });
  chrome.action.onClicked.addListener((tab) => {
    if (tab.windowId !== undefined) {
      chrome.sidePanel.open({ windowId: tab.windowId }).catch(() => undefined);
    }
  });
}
