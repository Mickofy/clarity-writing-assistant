// Electron's Linux basic_text fallback does not protect secrets.
function hasSecureStorage(storage, platform = process.platform) {
  return storage.isEncryptionAvailable() &&
    !(platform === "linux" && storage.getSelectedStorageBackend() === "basic_text");
}

module.exports = { hasSecureStorage };
