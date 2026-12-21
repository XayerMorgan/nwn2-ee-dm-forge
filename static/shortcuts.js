// ============================================================
// NWN2 EE DM Forge — Global Keyboard Shortcuts & Cheat Sheet (?)
// ============================================================
(function () {
  function isTypingTarget(el) {
    if (!el) return false;
    const tag = (el.tagName || "").toUpperCase();
    return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || el.isContentEditable;
  }

  function openShortcutsModal() {
    const modal = document.getElementById("dmShortcutsModal");
    if (!modal) return;
    modal.classList.remove("hidden");
    document.getElementById("dmShortcutsCloseBtn")?.focus();
  }

  function closeShortcutsModal() {
    document.getElementById("dmShortcutsModal")?.classList.add("hidden");
  }

  function bindShortcuts() {
    document.getElementById("openShortcutsHeaderBtn")?.addEventListener("click", openShortcutsModal);
    document.getElementById("dmShortcutsCloseBtn")?.addEventListener("click", closeShortcutsModal);
    document.getElementById("dmShortcutsModal")?.addEventListener("click", (e) => {
      if (e.target && e.target.id === "dmShortcutsModal") closeShortcutsModal();
    });

    document.addEventListener("keydown", (e) => {
      const modal = document.getElementById("dmShortcutsModal");
      if (e.key === "Escape" && modal && !modal.classList.contains("hidden")) {
        e.preventDefault();
        closeShortcutsModal();
        return;
      }

      // Shift+? (or ? key) opens Keyboard Shortcuts cheat sheet when not typing in an input
      if ((e.key === "?" || (e.key === "/" && e.shiftKey)) && !e.ctrlKey && !e.altKey && !e.metaKey && !isTypingTarget(e.target)) {
        e.preventDefault();
        if (modal && !modal.classList.contains("hidden")) closeShortcutsModal();
        else openShortcutsModal();
        return;
      }

      // Ctrl+S: Quick-Save active Dungeon Forge project (.dmforge.json) instead of browser Save Page
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        const procStage = document.getElementById("proceduralStudioStage");
        if (procStage && !procStage.classList.contains("hidden")) {
          e.preventDefault();
          const saveBtn = document.getElementById("procSaveProjectBtn");
          if (saveBtn) {
            saveBtn.click();
          } else if (typeof showToast === "function") {
            showToast("Open a dungeon first to save project (.dmforge.json).", "info");
          }
        }
      }
    });
  }

  window.DMForgeShortcuts = { open: openShortcutsModal, close: closeShortcutsModal };
  window.addEventListener("DOMContentLoaded", bindShortcuts);
})();
