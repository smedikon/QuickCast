(function () {
  'use strict';

  const lightbox = document.getElementById('shotLightbox');
  const lightboxImg = document.getElementById('lightboxImg');
  const lightboxTitle = document.getElementById('lightboxTitle');
  const lightboxCaption = document.getElementById('lightboxCaption');
  const lightboxCloseBtn = document.getElementById('lightboxCloseBtn');
  const lightboxBody = lightbox ? lightbox.querySelector('.lightbox-body') : null;

  function openLightbox(src, alt, title, caption) {
    if (!lightbox || !lightboxImg) return;
    const resolvedSrc = src || '';
    lightboxImg.src = resolvedSrc;
    lightboxImg.alt = alt || title || 'Expanded preview';
    lightboxImg.classList.toggle('lightbox-img-svg', /\.svg(?:[?#]|$)/i.test(resolvedSrc));
    if (lightboxTitle) lightboxTitle.textContent = title || 'Full-size preview';
    if (lightboxCaption) lightboxCaption.textContent = caption || '';
    lightbox.classList.remove('hidden');
    if (lightboxBody) {
      lightboxBody.scrollTop = 0;
      lightboxBody.scrollLeft = 0;
    }
  }

  function closeLightbox() {
    if (lightbox) lightbox.classList.add('hidden');
  }

  if (lightboxCloseBtn) {
    lightboxCloseBtn.addEventListener('click', closeLightbox);
  }
  if (lightbox) {
    lightbox.addEventListener('click', function (e) {
      if (e.target === lightbox) closeLightbox();
    });
  }
  window.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && lightbox && !lightbox.classList.contains('hidden')) {
      closeLightbox();
    }
  });

  function isExcludedImage(img) {
    if (!img || img.id === 'lightboxImg') return true;
    if (img.closest('#shotLightbox, header, nav, footer')) return true;
    if (img.hasAttribute('data-no-lightbox')) return true;
    if (img.getAttribute('aria-hidden') === 'true') return true;
    if (img.getAttribute('role') === 'presentation') return true;
    if (img.classList.contains('decorative-icon')) return true;
    const src = img.getAttribute('src') || '';
    if (!src || /favicon/i.test(src)) return true;
    return false;
  }

  function getImageMeta(img) {
    const fig = img.closest('figure');
    const figCap = fig ? fig.querySelector('figcaption') : null;
    const figText = figCap ? figCap.textContent.trim() : '';
    const altText = (img.getAttribute('alt') || '').trim();
    if (figText) {
      return {
        title: altText || figText,
        caption: figText
      };
    }
    return {
      title: altText || 'Full-size preview',
      caption: altText
    };
  }

  function enhanceContentImages() {
    if (!lightbox) return;
    const candidates = document.querySelectorAll('main img, .doc-band img, section img, article img, figure img');
    candidates.forEach(function (img) {
      if (isExcludedImage(img) || img.dataset.lightboxBound === '1') return;
      img.dataset.lightboxBound = '1';
      img.classList.add('zoomable-img');

      const externalControlId = img.getAttribute('data-enlarge-control');
      if (externalControlId && document.getElementById(externalControlId)) {
        return;
      }

      function openThisImage() {
        const meta = getImageMeta(img);
        openLightbox(img.currentSrc || img.src, img.alt, meta.title, meta.caption);
      }

      img.addEventListener('click', openThisImage);

      if (img.parentNode && !img.closest('.img-zoom-wrap')) {
        const wrap = document.createElement('span');
        wrap.className = 'img-zoom-wrap';

        if (img.style.width === '100%') {
          wrap.classList.add('is-full-width');
        }
        if (img.style.maxWidth) {
          wrap.style.maxWidth = img.style.maxWidth;
          img.style.maxWidth = '100%';
        }
        if (img.style.width && img.style.width !== '100%') {
          wrap.style.width = img.style.width;
        }
        ['margin', 'marginTop', 'marginBottom', 'marginLeft', 'marginRight'].forEach(function (prop) {
          if (img.style[prop]) {
            wrap.style[prop] = img.style[prop];
            img.style[prop] = '0';
          }
        });

        img.parentNode.insertBefore(wrap, img);
        wrap.appendChild(img);

        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'img-enlarge-btn';
        btn.textContent = '+';
        btn.title = 'Enlarge image';
        const altLabel = (img.getAttribute('alt') || 'image').trim();
        btn.setAttribute('aria-label', 'Enlarge ' + altLabel);
        btn.addEventListener('click', function (e) {
          e.stopPropagation();
          openThisImage();
        });
        wrap.appendChild(btn);
      }
    });
  }

  window.QuickCastLightbox = {
    open: openLightbox,
    close: closeLightbox,
    enhance: enhanceContentImages
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', enhanceContentImages);
  } else {
    enhanceContentImages();
  }
})();
