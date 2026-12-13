(function (global) {
  function applyOutlineUpdateToDom(doc, payload) {
    if (!doc || typeof doc.getElementById !== 'function') return;
    const frame = doc.getElementById('outlineFrame');
    const pill = doc.getElementById('outlinePill');
    if (!frame) return;

    const corners = typeof doc.querySelectorAll === 'function'
      ? Array.from(doc.querySelectorAll('.corner-tick'))
      : [];

    if (!payload || !payload.visible || !payload.slice || !payload.slice.outlineBoxLocal) {
      frame.classList.remove('visible');
      if (pill) pill.classList.remove('visible');
      return;
    }

    const box = payload.slice.outlineBoxLocal;
    const edges = payload.slice.edges || { left: true, right: true, top: true, bottom: true };
    const allowedCorners = new Set(Array.isArray(payload.slice.corners) ? payload.slice.corners : []);

    frame.setAttribute('data-phase', payload.phase || 'preview');
    frame.style.left = `${Math.round(box.x)}px`;
    frame.style.top = `${Math.round(box.y)}px`;
    frame.style.width = `${Math.round(box.width)}px`;
    frame.style.height = `${Math.round(box.height)}px`;

    frame.classList.toggle('seam-left', !edges.left);
    frame.classList.toggle('seam-right', !edges.right);
    frame.classList.toggle('seam-top', !edges.top);
    frame.classList.toggle('seam-bottom', !edges.bottom);
    frame.classList.add('visible');

    for (const c of corners) {
      const dir = c.dataset && c.dataset.corner;
      c.classList.toggle('active', Boolean(dir && allowedCorners.has(dir)));
    }

    if (pill) {
      const text = payload.slice.pillText || '';
      pill.textContent = text;
      pill.classList.toggle('visible', Boolean(text));
    }
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { applyOutlineUpdateToDom };
  }
  if (global) {
    global.applyOutlineUpdateToDom = applyOutlineUpdateToDom;
  }

  if (typeof document !== 'undefined' && global && global.captureOutlineApi && typeof global.captureOutlineApi.onUpdate === 'function') {
    global.captureOutlineApi.onUpdate((payload) => {
      applyOutlineUpdateToDom(document, payload);
    });
  }
})(typeof window !== 'undefined' ? window : globalThis);
