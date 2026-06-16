// ---------------------------------------------------------------------------
// LeetCode -> Obsidian  (isolated-world content script)
// ---------------------------------------------------------------------------

const DEFAULTS = {
  vault: "",                  // Obsidian vault name (blank = last-used vault)
  folder: "02-dev/Leetcode/",
  nextEntry: 151,             // the next "latest entry number" to use
  alsoCopy: false             // also copy the note to the clipboard as a fallback
};

// ---- config ---------------------------------------------------------------
function getConfig() {
  return new Promise((resolve) => {
    chrome.storage.local.get(DEFAULTS, (cfg) => resolve(cfg));
  });
}

// ---- ask the MAIN-world script for the editor code ------------------------
function getEditorCode(timeoutMs = 1500) {
  return new Promise((resolve) => {
    const id = "lc2o-" + Math.random().toString(36).slice(2);
    let done = false;

    function onMsg(event) {
      if (event.source !== window) return;
      const d = event.data;
      if (!d || d.__lc2o !== "response" || d.id !== id) return;
      done = true;
      window.removeEventListener("message", onMsg);
      resolve({ code: d.code, lang: d.lang });
    }

    window.addEventListener("message", onMsg);
    window.postMessage({ __lc2o: "request", id }, "*");

    setTimeout(() => {
      if (done) return;
      window.removeEventListener("message", onMsg);
      resolve({ code: null, lang: null }); // fall back to DOM scrape later
    }, timeoutMs);
  });
}

// Last-resort code grab from the rendered editor lines. Monaco virtualises the
// DOM, so this only sees on-screen lines — fine for short solutions.
function scrapeCodeFromDom() {
  const lines = document.querySelectorAll(".view-line");
  if (!lines.length) return null;
  return Array.from(lines)
    .map((el) => el.textContent.replace(/\u00a0/g, " "))
    .join("\n");
}

// ---- problem number + title ----------------------------------------------
function currentSlug() {
  const m = location.pathname.match(/\/problems\/([^/]+)/);
  return m ? m[1] : null;
}

async function fetchProblemMeta(slug) {
  // Primary source: LeetCode's GraphQL API (same origin, robust).
  try {
    const res = await fetch("https://leetcode.com/graphql", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({
        query:
          "query q($titleSlug:String!){question(titleSlug:$titleSlug){questionFrontendId title}}",
        variables: { titleSlug: slug }
      })
    });
    const json = await res.json();
    const q = json && json.data && json.data.question;
    if (q && q.questionFrontendId && q.title) {
      return { number: q.questionFrontendId, title: q.title };
    }
  } catch (e) {
    // fall through to DOM
  }

  // Fallback: find a "123. Title" string on the page.
  const match = (document.body.innerText || "").match(/^\s*(\d+)\.\s+(.{1,100})$/m);
  if (match) return { number: match[1], title: match[2].trim() };
  return null;
}

// ---- note building --------------------------------------------------------
const LANG_FENCE = {
  cpp: "cpp", c: "c", java: "java", python: "python", python3: "python",
  javascript: "javascript", typescript: "typescript", csharp: "csharp",
  go: "go", golang: "go", rust: "rust", kotlin: "kotlin", swift: "swift",
  ruby: "ruby", scala: "scala", php: "php", dart: "dart",
  racket: "racket", erlang: "erlang", elixir: "elixir",
  mysql: "sql", mssql: "sql", oraclesql: "sql"
};

function fenceFor(lang) {
  if (!lang) return "python";
  return LANG_FENCE[lang.toLowerCase()] || lang.toLowerCase();
}

function buildNote(code, fence) {
  return (
    "Tags: [[indexes/leetcode|leetcode]]\n" +
    "# Notes\n" +
    "- \n" +
    "# My solution\n" +
    "- Time: O($ $)\n" +
    "- Space: O($ $)\n" +
    "```" + fence + "\n" +
    (code || "") + "\n" +
    "```\n" +
    "# Neetcode Solution\n" +
    "```" + fence + "\n" +
    "\n" +
    "```\n"
  );
}

// Strip characters that aren't allowed in note/file names.
function safeName(s) {
  return s.replace(/[\\/:*?"<>|#^[\]]/g, "").replace(/\s+/g, " ").trim();
}

// ---- the action -----------------------------------------------------------
let busy = false;

async function createNote(prefix = "") {
  if (busy) throw new Error("Already working…");
  busy = true;

  try {
    const slug = currentSlug();
    if (!slug) throw new Error("Not on a problem page.");

    const cfg = await getConfig();
    const meta = await fetchProblemMeta(slug);
    if (!meta) throw new Error("Couldn't read the problem number/title.");

    let { code, lang } = await getEditorCode();
    if (code == null) code = scrapeCodeFromDom();
    const fence = fenceFor(lang);

    const entry = Number(cfg.nextEntry) || 151;
    const paddedEntry = String(entry).padStart(3, "0");
    const prefixPart = prefix ? prefix + " " : "";
    const title = safeName(`${paddedEntry} - ${prefixPart}${meta.number}. ${meta.title}`);
    const note = buildNote(code, fence);

    // Build the Obsidian URI.
    const params = [];
    if (cfg.vault) params.push("vault=" + encodeURIComponent(cfg.vault));
    if (cfg.folder) {
      const path = cfg.folder.replace(/\/+$/, "") + "/" + title;
      params.push("file=" + encodeURIComponent(path));
    } else {
      params.push("name=" + encodeURIComponent(title));
    }
    params.push("content=" + encodeURIComponent(note));
    const uri = "obsidian://new?" + params.join("&");

    // Optional clipboard copy (and automatic fallback if the URI is huge).
    if (cfg.alsoCopy || uri.length > 12000) {
      try { await navigator.clipboard.writeText(note); } catch (e) {}
    }

    if (uri.length > 30000) {
      toast(`Solution too long for a direct link — note copied to clipboard. Paste it into "${title}".`);
      throw new Error("Solution too long — note copied to clipboard instead.");
    }

    openUri(uri);

    // Advance the counter.
    chrome.storage.local.set({ nextEntry: entry + 1 });

    return title;
  } finally {
    busy = false;
  }
}

function openUri(uri) {
  // A click on a real anchor reliably hands off to the OS protocol handler
  // without unloading the LeetCode tab.
  const a = document.createElement("a");
  a.href = uri;
  a.style.display = "none";
  document.body.appendChild(a);
  a.click();
  setTimeout(() => a.remove(), 0);
}

// ---- toast (page-level feedback) -----------------------------------------
function toast(msg) {
  let t = document.getElementById("lc2o-toast");
  if (!t) {
    t = document.createElement("div");
    t.id = "lc2o-toast";
    t.style.cssText =
      "position:fixed;bottom:20px;right:20px;max-width:340px;z-index:2147483647;" +
      "background:#1f1f28;color:#eee;font:13px/1.4 system-ui,sans-serif;" +
      "padding:10px 14px;border-radius:10px;box-shadow:0 6px 24px rgba(0,0,0,.35);" +
      "border:1px solid #3a2f63;opacity:0;transition:opacity .2s;";
    document.body.appendChild(t);
  }
  t.textContent = msg;
  t.style.opacity = "1";
  clearTimeout(t._h);
  t._h = setTimeout(() => (t.style.opacity = "0"), 4000);
}

// ---- message listener (triggered by popup) --------------------------------
chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg.action !== "createNote") return false;
  createNote(msg.prefix || "")
    .then((title) => sendResponse({ ok: true, title }))
    .catch((err) => sendResponse({ ok: false, error: err.message }));
  return true; // keep channel open for async response
});
