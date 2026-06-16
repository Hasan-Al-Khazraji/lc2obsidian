// Runs in the PAGE's JS context (MAIN world) so it can reach the `monaco` global.
// The content script (isolated world) cannot see `monaco`, so it asks us over
// window.postMessage and we answer with the current editor contents.
(function () {
  function getCode() {
    try {
      if (window.monaco && window.monaco.editor) {
        const models = window.monaco.editor.getModels() || [];
        if (models.length) {
          // LeetCode can have more than one model on the page (e.g. a diff view).
          // The user's solution is almost always the model with the most text.
          let best = null;
          for (const m of models) {
            const v = m.getValue();
            if (!best || v.length > best.value.length) {
              best = { value: v, lang: (m.getLanguageId && m.getLanguageId()) || null };
            }
          }
          if (best) return best;
        }
      }
    } catch (e) {
      // fall through
    }
    return null;
  }

  window.addEventListener("message", function (event) {
    if (event.source !== window) return;
    const data = event.data;
    if (!data || data.__lc2o !== "request") return;
    const result = getCode();
    window.postMessage(
      {
        __lc2o: "response",
        id: data.id,
        code: result ? result.value : null,
        lang: result ? result.lang : null
      },
      "*"
    );
  });
})();
