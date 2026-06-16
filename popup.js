const DEFAULTS = { vault: "", folder: "", nextEntry: 151, alsoCopy: false };

const $ = (id) => document.getElementById(id);

// ---- view switching -------------------------------------------------------
function showMain() {
  $("view-main").classList.remove("hidden");
  $("view-settings").classList.remove("active");
}

function showSettings() {
  $("view-main").classList.add("hidden");
  $("view-settings").classList.add("active");
}

$("go-settings").addEventListener("click", showSettings);
$("back").addEventListener("click", showMain);

// ---- settings form --------------------------------------------------------
chrome.storage.local.get(DEFAULTS, (cfg) => {
  $("vault").value     = cfg.vault;
  $("folder").value    = cfg.folder;
  $("nextEntry").value = cfg.nextEntry;
  $("alsoCopy").checked = cfg.alsoCopy;
});

$("save").addEventListener("click", () => {
  const next = parseInt($("nextEntry").value, 10);
  const cfg = {
    vault:     $("vault").value.trim(),
    folder:    $("folder").value.trim().replace(/^\/+|\/+$/g, ""),
    nextEntry: Number.isFinite(next) && next > 0 ? next : 151,
    alsoCopy:  $("alsoCopy").checked
  };
  chrome.storage.local.set(cfg, () => {
    const s = $("settings-status");
    s.textContent = "Saved ✓";
    s.className = "settings-status ok";
    setTimeout(() => { s.textContent = ""; s.className = "settings-status"; }, 1600);
  });
});

// ---- prefix picker --------------------------------------------------------
let selectedPrefix = "";

document.querySelectorAll(".prefix-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".prefix-btn").forEach((b) => b.classList.remove("selected"));
    btn.classList.add("selected");
    selectedPrefix = btn.dataset.prefix;
  });
});

// ---- send to obsidian -----------------------------------------------------
$("send").addEventListener("click", () => {
  const btn = $("send");
  const status = $("status");

  btn.disabled = true;
  btn.textContent = "Working…";
  status.textContent = "";
  status.className = "status";

  chrome.tabs.query({ active: true, currentWindow: true }, ([tab]) => {
    chrome.tabs.sendMessage(tab.id, { action: "createNote", prefix: selectedPrefix }, (resp) => {
      btn.disabled = false;
      btn.textContent = "→ Obsidian";

      if (chrome.runtime.lastError || !resp) {
        status.textContent = "Content script not ready — reload the page.";
        status.className = "status err";
        return;
      }

      if (resp.ok) {
        status.textContent = `Created "${resp.title}"`;
        status.className = "status ok";
      } else {
        status.textContent = resp.error || "Something went wrong.";
        status.className = "status err";
      }
    });
  });
});
