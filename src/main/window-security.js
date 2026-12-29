function isMainFrame(event, windowRef) {
  const wc = windowRef?.webContents;
  return Boolean(wc && event?.sender === wc && event.senderFrame && event.senderFrame === wc.mainFrame);
}

function hardenWindow(windowRef) {
  const wc = windowRef?.webContents;
  if (!wc) return windowRef;
  if (typeof wc.setWindowOpenHandler === "function") {
    wc.setWindowOpenHandler(() => ({ action: "deny" }));
  }
  if (typeof wc.on === "function") {
    wc.on("will-navigate", (event) => {
      event.preventDefault();
    });
  }
  return windowRef;
}

function hardenSession(electronSession) {
  const target = electronSession?.defaultSession || electronSession;
  if (!target?.setPermissionRequestHandler) return;
  target.setPermissionRequestHandler((_webContents, _permission, callback) => {
    callback(false);
  });
}

module.exports = { hardenWindow, hardenSession, isMainFrame };
