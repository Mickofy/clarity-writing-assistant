function createClipboardHelpers({ clipboard, ClipboardItem, Blob }) {
  async function readClipboardText() {
    try {
      const result = clipboard.readText();
      const resolved = await Promise.resolve(result);
      if (typeof resolved === "string") return resolved;
      if (resolved && typeof resolved.text === "function") {
        const text = await resolved.text();
        return typeof text === "string" ? text : "";
      }
      return "";
    } catch {
      console.warn("Could not read clipboard text.");
      return "";
    }
  }

  async function writeClipboardText(value) {
    try {
      const result = clipboard.writeText(String(value ?? ""));
      await Promise.resolve(result);
      return true;
    } catch {
      console.warn("Could not write clipboard text.");
      return false;
    }
  }

  async function snapshotClipboardForPersistentCapture() {
    if (
      typeof clipboard.read !== "function" ||
      typeof ClipboardItem !== "function"
    ) {
      throw new Error("Electron clipboard snapshot API is unavailable.");
    }

    const items = await clipboard.read();
    const snapshot = [];

    for (const item of items || []) {
      const representations = [];
      for (const type of item.types || []) {
        try {
          const value = await item.getType(type);
          if (
            type === "electron application/bookmark" &&
            value &&
            typeof value === "object"
          ) {
            representations.push({
              type,
              kind: "bookmark",
              value: {
                title: String(value.title || ""),
                url: String(value.url || ""),
              },
            });
            continue;
          }
          if (value && typeof value.arrayBuffer === "function") {
            const buffer = Buffer.from(await value.arrayBuffer());
            representations.push({ type, kind: "blob", buffer });
            continue;
          }
          if (typeof value === "string") {
            representations.push({ type, kind: "string", value });
          }
        } catch {
          console.warn("Could not snapshot a clipboard format.");
        }
      }
      if (representations.length) snapshot.push(representations);
    }

    return snapshot;
  }

  async function restoreClipboardAfterPersistentCapture(snapshot) {
    if (!Array.isArray(snapshot)) return false;
    if (!snapshot.length) {
      await Promise.resolve(clipboard.clear());
      return true;
    }

    const items = [];
    for (const representations of snapshot) {
      const data = {};
      for (const entry of representations || []) {
        if (!entry?.type) continue;
        if (entry.kind === "bookmark") {
          data[entry.type] = {
            title: String(entry.value?.title || ""),
            url: String(entry.value?.url || ""),
          };
        } else if (entry.kind === "blob") {
          data[entry.type] = new Blob([
            Buffer.isBuffer(entry.buffer)
              ? entry.buffer
              : Buffer.from(entry.buffer || []),
          ]);
        } else if (entry.kind === "string") {
          data[entry.type] = String(entry.value || "");
        }
      }
      if (Object.keys(data).length) {
        items.push(new ClipboardItem(data));
      }
    }

    if (!items.length) {
      await Promise.resolve(clipboard.clear());
      return true;
    }

    await clipboard.write(items);
    return true;
  }

  return {
    readClipboardText,
    writeClipboardText,
    snapshotClipboardForPersistentCapture,
    restoreClipboardAfterPersistentCapture,
  };
}

module.exports = { createClipboardHelpers };
