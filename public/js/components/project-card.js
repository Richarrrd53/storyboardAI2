/**
 * StoryboardAI — ProjectCard Component & Geometry Module
 * 
 * 負責專案卡片 (Project Folder Card) 的 HTML 結構渲染、比例正規化、
 * 時間格式化、固定 16:9 外框幾何運算與轉場尺寸計算。
 * 
 * 符合 StoryboardAI Design System:
 * - 實體文件夾隱喻 (Project Folder Card)
 * - 固定 16:9 封面外框 (Adaptive Cover Frame)
 * - 懸浮物理抬升 (Hover Lift / Rotate)
 * - 首鏡跨頁轉場幾何 (Transition Target Size & Contained Rect)
 */

(function (global) {
  'use strict';

  const projectData = new WeakMap();

  function escapeHtml(str) {
    return String(str || '').replace(/[&<>"']/g, function (m) {
      return {
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;'
      }[m];
    });
  }

  function formatRatioBadge(ratio) {
    if (!ratio) return '16:9';
    return ratio;
  }

  function normalizeRatio(ratio) {
    if (!ratio) return '16:9';
    const str = String(ratio).trim();
    if (str.includes('9:16') || str.includes('9/16')) return '9:16';
    if (str.includes('2:3') || str.includes('2/3')) return '2:3';
    if (str.includes('1:1') || str.includes('1/1')) return '1:1';
    if (str.includes('4:3') || str.includes('4/3')) return '4:3';
    if (str.includes('3:2') || str.includes('3/2')) return '3:2';
    if (str.includes('21:9') || str.includes('21/9')) return '21:9';
    if (str.includes('16:9') || str.includes('16/9')) return '16:9';
    const match = str.match(/\d+[:/]\d+/);
    return match ? match[0].replace('/', ':') : '16:9';
  }

  function parseAspectRatio(ratioInput, width, height) {
    if (width > 0 && height > 0) {
      const r = width / height;
      if (isFinite(r) && r > 0) return r;
    }
    if (typeof ratioInput === 'number' && ratioInput > 0 && isFinite(ratioInput)) {
      return ratioInput;
    }
    const str = String(ratioInput || '').trim();
    if (!str) return 16 / 9;

    const match = str.match(/(\d+(?:\.\d+)?)\s*[:/]\s*(\d+(?:\.\d+)?)/);
    if (match) {
      const w = parseFloat(match[1]);
      const h = parseFloat(match[2]);
      if (w > 0 && h > 0) return w / h;
    }

    const floatVal = parseFloat(str);
    if (!isNaN(floatVal) && floatVal > 0) {
      return floatVal;
    }

    if (str.includes('直向')) return 9 / 16;
    if (str.includes('方形')) return 1;
    if (str.includes('超寬')) return 21 / 9;
    return 16 / 9;
  }

  function calculateProjectCoverGeometry(options = {}) {
    // Compatibility return shape, now delegated to the canonical width model.
    const width=options.width || (options.isMobile ? Math.max(1,((options.viewportWidth || global.innerWidth || 390)-44)/2) : 316);
    const model=resolveFolderGeometry(width);
    const r=Number.isFinite(Number(options.aspectRatio)) && Number(options.aspectRatio)>0 ? Number(options.aspectRatio) : 16/9;
    const frame={width:model.previewWidth,height:model.previewHeight,insertDepth:model.insertDepth,aspectRatio:16/9};
    const hoverLift=Math.max(6,Math.min(16,width*.05)),hoverRotate=width<=268 ? -2 : -4.5;
    return {frame,collapsed:{...frame},expanded:{...frame,x:0,hoverLift,hoverRotate},
      width:frame.width,height:frame.height,insertDepth:frame.insertDepth,trueRatio:r,hoverLift,hoverRotate};
  }

  function calculateTransitionTargetSize(options = {}) {
    const {
      aspectRatio = 16 / 9,
      viewportWidth = (typeof window !== 'undefined' ? window.innerWidth : 1200),
      viewportHeight = (typeof window !== 'undefined' ? window.innerHeight : 800)
    } = options;

    let r = Number(aspectRatio) || (16 / 9);
    if (r <= 0 || !isFinite(r)) r = 16 / 9;

    const vw = viewportWidth;
    const vh = viewportHeight;
    const isMob = vw < 768;

    // Spec limits:
    // max-width: 45% ~ 60% of viewport
    // max-height: 60% ~ 72% of viewport
    const maxW = isMob ? Math.min(vw * 0.88, 520) : Math.min(vw * 0.58, 860);
    const maxH = Math.min(vh * 0.68, 640);

    let targetW, targetH;

    if (r < 0.8) {
      // Portrait (e.g. 9:16, 2:3, 3:4)
      targetH = Math.min(maxH, isMob ? vh * 0.62 : 620);
      targetW = targetH * r;
      if (targetW > maxW) {
        targetW = maxW;
        targetH = targetW / r;
      }
    } else if (r <= 1.15) {
      // Square-ish (e.g. 1:1)
      const side = Math.min(maxW, maxH, isMob ? 360 : 500);
      targetW = side;
      targetH = targetW / r;
    } else {
      // Landscape (e.g. 4:3, 16:9, 21:9)
      targetW = Math.min(maxW, r >= 2.0 ? 840 : 760);
      targetH = targetW / r;
      if (targetH > maxH) {
        targetH = maxH;
        targetW = targetH * r;
      }
    }

    targetW = Math.round(targetW * 10) / 10;
    targetH = Math.round(targetH * 10) / 10;

    const targetLeft = Math.round((vw - targetW) / 2);
    const targetTop = Math.round((vh - targetH) / 2);

    return {
      width: targetW,
      height: targetH,
      left: targetLeft,
      top: targetTop,
      aspectRatio: r
    };
  }

  function getContainedImageRect(img) {
    if (!img) return null;
    const box = img.getBoundingClientRect ? img.getBoundingClientRect() : { width: 0, height: 0, left: 0, top: 0 };
    if (box.width <= 0 || box.height <= 0) return box;

    const naturalWidth = img.naturalWidth || box.width;
    const naturalHeight = img.naturalHeight || box.height;

    if (!naturalWidth || !naturalHeight) return box;

    const imageRatio = naturalWidth / naturalHeight;
    const boxRatio = box.width / box.height;

    let width;
    let height;
    let left;
    let top;

    if (imageRatio > boxRatio) {
      width = box.width;
      height = width / imageRatio;
      left = box.left;
      top = box.top + (box.height - height) / 2;
    } else {
      height = box.height;
      width = height * imageRatio;
      left = box.left + (box.width - width) / 2;
      top = box.top;
    }

    return {
      left: Math.round(left * 10) / 10,
      top: Math.round(top * 10) / 10,
      width: Math.round(width * 10) / 10,
      height: Math.round(height * 10) / 10
    };
  }

  function calculateBalancedPreviewSize(options = {}) {
    return calculateProjectCoverGeometry(options);
  }

  function formatRatioText(ratio) {
    const clean = normalizeRatio(ratio);
    if (clean === '16:9') return '橫向 16:9';
    if (clean === '9:16') return '直向 9:16';
    if (clean === '1:1') return '方形 1:1';
    if (clean === '4:3') return '橫向 4:3';
    if (clean === '3:2') return '橫向 3:2';
    if (clean === '2:3') return '直向 2:3';
    if (clean === '21:9') return '超寬 21:9';
    return ratio || '橫向 16:9';
  }

  function formatRelativeTime(dateInput) {
    if (!dateInput) return '剛剛編輯';
    const now = Date.now();
    const time = new Date(dateInput).getTime();
    if (isNaN(time)) return '剛剛編輯';
    const diffSec = Math.max(0, Math.floor((now - time) / 1000));
    
    if (diffSec < 60) return '剛剛編輯';
    const diffMin = Math.floor(diffSec / 60);
    if (diffMin < 60) return `${diffMin} 分鐘前編輯`;
    const diffHour = Math.floor(diffMin / 60);
    if (diffHour < 24) return `${diffHour} 小時前編輯`;
    const diffDay = Math.floor(diffHour / 24);
    if (diffDay < 30) return `${diffDay} 天前編輯`;
    const diffMonth = Math.floor(diffDay / 30);
    if (diffMonth < 12) return `${diffMonth} 個月前編輯`;
    const diffYear = Math.floor(diffDay / 365);
    return `${diffYear} 年前編輯`;
  }

  function formatTrashRetentionText(p, nowMs = Date.now()) {
    if (!p) return '已刪除';
    const retention = p.retention;
    if (retention && typeof retention === 'object') {
      if (retention.pendingCleanup || retention.isExpired) return '等待清理';
      if (typeof retention.remainingMs === 'number') {
        if (retention.remainingMs <= 0) return '等待清理';
        if (retention.remainingMs < 24 * 60 * 60 * 1000) return '剩餘不到 1 天';
        return `${Math.ceil(retention.remainingMs / (24 * 60 * 60 * 1000))} 天後永久刪除`;
      }
    }
    if (p.deletedAt) {
      const deletedMs = new Date(p.deletedAt).getTime();
      if (Number.isFinite(deletedMs)) {
        const remainingMs = (deletedMs + 30 * 24 * 60 * 60 * 1000) - nowMs;
        if (remainingMs <= 0) return '等待清理';
        if (remainingMs < 24 * 60 * 60 * 1000) return '剩餘不到 1 天';
        return `${Math.ceil(remainingMs / (24 * 60 * 60 * 1000))} 天後永久刪除`;
      }
    }
    return '保留 30 天後自動刪除';
  }

  function resolveProjectTags(p) {
    const rawTags = Array.isArray(p?.tags) ? p.tags : p?.metadata?.tags;
    return Array.isArray(rawTags)
      ? Array.from(new Set(rawTags.filter(t => typeof t === 'string').map(t => t.trim()).filter(Boolean)))
      : [];
  }

  function resolveProjectPinned(p, isHistory = false) {
    if (isHistory || p?.is_deleted) return false;
    return Boolean(p?.isPinned ?? p?.metadata?.isPinned);
  }

  function buildTabInnerHTML(tags, isPinned) {
    const hasTags = tags.length > 0;
    const tabAria = hasTags ? `標籤：${tags.map(escapeHtml).join('、')}` : '未分類';
    const tagItemsHTML = hasTags
      ? tags.map((tag, idx) => `<span class="project-folder-tab-tag-text" data-tag-index="${idx}">${escapeHtml(tag)}</span>`).join('')
      : '<span class="project-folder-tab-tag-text">未分類</span>';
    return `
      <span class="project-folder-tab-tag ${hasTags ? 'has-tags' : 'is-uncategorized'}" aria-label="${tabAria}">
        <span class="project-folder-tab-dot" aria-hidden="true"></span>
        ${tagItemsHTML}
        ${tags.length > 1 ? `<span class="project-folder-tab-tag-more">${tags.length - 1}+</span>` : ''}
      </span>
      ${isPinned ? `
        <span class="project-folder-pin-bookmark" aria-label="已置頂" title="已置頂">
          <svg viewBox="0 0 14 18" fill="currentColor" aria-hidden="true">
            <path d="M2 0h10a2 2 0 0 1 2 2v15.2a.8.8 0 0 1-1.32.61L7 12.9l-5.68 4.91A.8.8 0 0 1 0 17.2V2a2 2 0 0 1 2-2Z"/>
          </svg>
        </span>
      ` : ''}
    `;
  }

  function syncTabTagOverflow(card) {
    if (!card || typeof card.querySelector !== 'function') return;
    const tabEl = card.querySelector('.project-folder-tab');
    const tagEl = tabEl?.querySelector?.('.project-folder-tab-tag');
    if (!tabEl || !tagEl || !tagEl.classList?.contains?.('has-tags')) return;

    const items = Array.from(tagEl.querySelectorAll?.('.project-folder-tab-tag-text') || []);
    const moreEl = tagEl.querySelector?.('.project-folder-tab-tag-more');
    if (items.length === 0) return;

    const tabWidth = tabEl.clientWidth || tabEl.getBoundingClientRect?.().width || 0;
    if (tabWidth <= 0) return;

    items.forEach(item => { item.hidden = false; });

    const csCard = global.getComputedStyle?.(card);
    const csTag = global.getComputedStyle?.(tagEl);
    const leftPad = parseFloat(csTag?.left) || 16;
    const fillet = parseFloat(csCard?.getPropertyValue?.('--folder-fillet')) || 24;
    const isPinned = Boolean(tabEl.classList?.contains?.('is-pinned') || card.classList?.contains?.('is-pinned'));
    const pinEl = isPinned ? tabEl.querySelector?.('.project-folder-pin-bookmark') : null;

    let rightReserve = fillet + 10;
    if (isPinned) {
      if (pinEl) {
        const pinWidth = pinEl.getBoundingClientRect?.().width || 21;
        const pinRight = parseFloat(global.getComputedStyle?.(pinEl)?.right);
        rightReserve = (Number.isFinite(pinRight) ? pinRight : Math.max(0, fillet - 4.5)) + pinWidth + 6;
      } else {
        rightReserve = fillet + 24;
      }
    }

    const maxBoxWidth = Math.max(40, tabWidth - leftPad - rightReserve);
    // Expanded capsule reserves 14px inline padding + 5px dot + 5px gap
    const contentBudget = Math.max(20, maxBoxWidth - 24);
    const itemWidths = items.map(item => Math.ceil(item.scrollWidth || item.getBoundingClientRect?.().width || 0));
    const moreWidth = moreEl ? Math.max(24, Math.ceil(moreEl.scrollWidth || moreEl.getBoundingClientRect?.().width || 0)) + 5 : 29;

    let usedWidth = itemWidths[0];
    let visibleCount = 1;
    for (let i = 1; i < items.length; i++) {
      const remainingAfter = items.length - 1 - i;
      const neededMore = remainingAfter > 0 ? moreWidth : 0;
      const itemCost = 5 + 6 + itemWidths[i]; // gap + divider spacing + text width
      if (usedWidth + itemCost + neededMore <= contentBudget) {
        usedWidth += itemCost;
        visibleCount++;
      } else {
        break;
      }
    }

    items.forEach((item, idx) => {
      item.hidden = idx >= visibleCount;
    });

    const overflowCount = items.length - visibleCount;
    if (moreEl) {
      if (overflowCount > 0) {
        moreEl.textContent = `${overflowCount}+`;
        moreEl.hidden = false;
      } else {
        moreEl.textContent = '';
        moreEl.hidden = true;
      }
    }
  }

  function renderProjectCard(p, options = {}) {
    if (!p) return '';
    const variant = options.variant || (options.isCompact ? 'compact' : 'default');
    const isHistory = options.isHistory || false;
    const readonly = options.readonly === true;
    const titleTag = readonly ? 'span' : isHistory || p.is_deleted ? 'button' : 'a';
    const titleAttrs = readonly ? '' : titleTag === 'a' ? `href="/project/${encodeURIComponent(p.id)}"` : 'type="button"';
    const shotsCount = p.shotCount || (Array.isArray(p.shots) ? p.shots.length : 0);
    const cleanRatio = normalizeRatio(p.ratio);
    const ratioText = escapeHtml(formatRatioText(p.ratio));
    const relativeTime = formatRelativeTime(p.updateAt || p.createAt);
    const titleEsc = escapeHtml(p.title || '未命名分鏡');

    const numericRatio = parseAspectRatio(p.ratio, p.width, p.height);
    const isMob = typeof options.isMobile === 'boolean'
      ? options.isMobile
      : (typeof global !== 'undefined' && typeof global.isMobileView === 'function'
          ? global.isMobileView()
          : false);
    const geom = calculateProjectCoverGeometry({
      aspectRatio: numericRatio,
      variant,
      isMobile: isMob
    });

    const hasSecondary = shotsCount > 1;

    const tags = resolveProjectTags(p);
    const isPinned = resolveProjectPinned(p, isHistory);

    return `
      <div class="project-preview-zone project-folder-preview-stack" data-ratio="${cleanRatio}">
        ${hasSecondary ? `
          <div class="project-preview-secondary" aria-hidden="true"></div>
        ` : ''}
        <div class="project-preview-primary project-cover-frame project-thumb loading"
             data-ratio="${cleanRatio}"
             data-true-ratio="${numericRatio}"
             style="--cover-width: ${geom.frame.width}px; --cover-height: ${geom.frame.height}px; --insert-depth: ${geom.frame.insertDepth}px; --collapsed-width: ${geom.collapsed.width}px; --collapsed-height: ${geom.collapsed.height}px; --collapsed-insert-depth: ${geom.collapsed.insertDepth}px; --expanded-width: ${geom.expanded.width}px; --expanded-height: ${geom.expanded.height}px; --expanded-insert-depth: ${geom.collapsed.insertDepth}px; --expanded-x: 0px; --hover-lift: ${geom.hoverLift}px; --hover-rotate: ${geom.hoverRotate}deg;"
             data-src="/api/projects/${encodeURIComponent(p.id)}/cover">
          <div class="thumb-fallback">
            <div class="fallback-frame">
              <span class="fallback-clapper">
                <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 11v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8H4Z"/><path d="m4 11 2.3-4.6A2 2 0 0 1 8.1 5h7.8a2 2 0 0 1 1.8 1.4L20 11H4Z"/><path d="m6.5 5 2 6"/><path d="m11.5 5 2 6"/><path d="m16.5 5 2 6"/></svg>
              </span>
              <span class="fallback-status">草稿分鏡</span>
              <span class="fallback-sub">尚未生成封面</span>
            </div>
          </div>
        </div>
      </div>
      <div class="project-folder-shell">
        <div class="project-folder-header-row">
          <div class="project-folder-tab${isPinned ? ' is-pinned' : ''}">
            ${buildTabInnerHTML(tags, isPinned)}
          </div>
          <span class="project-select-indicator" aria-hidden="true">
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"></polyline></svg>
          </span>
          <div class="project-folder-notch-wrap">
            <div class="project-option-slot">
              ${readonly ? '<span class="project-option-btn" aria-hidden="true">' : '<button class="project-option-btn" type="button" title="更多選項" aria-label="更多選項" data-morph-align="end">'}
                <span class="option-icon">
                  <svg width="15" height="15" viewBox="0 0 16 16" fill="currentColor">
                    <circle cx="8" cy="5" r="1.5" />
                    <circle cx="8" cy="11" r="1.5" />
                  </svg>
                </span>
              ${readonly ? '</span>' : '</button>'}
            </div>
          </div>
        </div>
        <div class="project-folder-content">
          <div class="project-updated${(isHistory || p.is_deleted) ? ' project-retention-label' : ''}">${isHistory || p.is_deleted ? escapeHtml(formatTrashRetentionText(p)) : relativeTime}</div>
          <div class="project-title-wrapper">
            <${titleTag} class="project-title" ${titleAttrs} title="${titleEsc}">${titleEsc}</${titleTag}>
          </div>
          <div class="project-meta">
            <span class="project-meta-pill project-meta-shot">${shotsCount} 鏡頭</span>
            <span class="project-meta-pill project-meta-ratio">${ratioText}</span>
            ${(isHistory || p.is_deleted) ? `<span class="project-meta-pill project-restore-badge">已刪除</span>` : ''}
          </div>
        </div>
      </div>
    `;
  }

  function buildLightFilmCardHTML(p, isHistory = false) {
    return renderProjectCard(p, { variant: 'default', isHistory });
  }

  function buildHomeRecentCardHTML(p) {
    return renderProjectCard(p, { variant: 'compact' });
  }

  // Same coefficients as the component CSS; viewport/page ancestors are not inputs.
  function resolveFolderGeometry(width = 316, options = {}) {
    const input=Number(width);
    const w = Number.isFinite(input) && input>0 ? input : 316;
    const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));
    const previewWidth = w * 304 / 316, previewHeight = previewWidth * 9 / 16;
    const optionWidth=clamp(w*54/316,28,54), optionHeight=clamp(w*42/316,22,42), optionOffset=clamp(w*6/316,3,6);
    const baseTabHeight=clamp(w*36/316,18,36), tabHeight=Math.max(baseTabHeight,optionHeight+optionOffset);
    const insertDepth=Math.max(0,clamp(w*46/316,20,46)-(tabHeight-baseTabHeight));
    return {width:w, previewWidth, previewHeight, insertDepth, tabHeight, baseTabHeight, optionWidth, optionHeight, optionOffset, notchRadius:tabHeight * 2 / 3,
      shellMinHeight:clamp(w*160/316,80,160), headroom:clamp(w*12/316,6,12), density:w <= 268 ? 'dense' : 'default', shape:'folder', origin:{x:.5,y:.5}};
  }
  function captureGeometry(card) {
    if (!card?.getBoundingClientRect) return null;
    const rect = node => {
      if (!node?.getBoundingClientRect) return null;
      const r = node.getBoundingClientRect(); return {x:r.left,y:r.top,left:r.left,top:r.top,width:r.width,height:r.height};
    };
    const sourceRect = rect(card);
    return {...resolveFolderGeometry(parseFloat(global.getComputedStyle?.(card)?.width) || sourceRect.width || card.clientWidth), sourceRect,
      shell:rect(card.querySelector('.project-folder-shell')), tab:rect(card.querySelector('.project-folder-tab')),
      preview:rect(card.querySelector('.project-preview-primary')), media:getContainedImageRect(card.querySelector('.cover-main, .project-preview-primary-image'))};
  }
  function createPreview(source, options = {}) {
    const doc = global.document || document;
    const p = source?.nodeType || source?.querySelector
      ? projectData.get(source) || global.ProjectStore?.getProjects?.().find(item => String(item.id) === String(source.dataset?.id))
        || {id:source.dataset?.id || '',title:source.querySelector?.('.project-title')?.textContent || '未命名分鏡'}
      : source;
    if (!p) return null;
    const card = doc.createElement('div');
    card.className = 'project-card project-folder-card variant-preview'; card.setAttribute('data-readonly','');
    card.style.width = `${Math.max(1, Number(options.width) || 240)}px`;
    card.setAttribute('role','img'); card.setAttribute('aria-label', `${p.title || '未命名分鏡'}，專案文件夾預覽`);
    card.innerHTML = renderProjectCard(p,{readonly:true,isHistory:!!p.is_deleted});
    const liveImage = source?.querySelector?.('.cover-main, .project-preview-primary-image');
    const url = liveImage?.currentSrc || liveImage?.src || p.previewImages?.[0];
    const frame = card.querySelector('.project-preview-primary');
    if (url && frame) {
      frame.classList.remove('loading');frame.classList.add('has-contain-preview');
      const image = doc.createElement('img');image.className='project-preview-primary-image cover-main';image.alt='';
      const fallback=frame.querySelector('.thumb-fallback');
      let background=null;
      if(parseAspectRatio(p.ratio)<16/9) { background=doc.createElement('img');background.className='project-preview-primary-bg cover-background';background.alt='';background.src=url;frame.appendChild(background); }
      image.onload=()=>{if(fallback)fallback.style.display='none';};
      image.onerror=()=>{image.remove();background?.remove();frame.classList.remove('has-contain-preview');if(fallback)fallback.style.display='';};
      image.src=url;frame.appendChild(image);
      if(image.complete && image.naturalWidth && fallback)fallback.style.display='none';
    }
    projectData.set(card,p);return card;
  }

  function getCardSignature(p, options = {}) {
    if (!p) return '';
    const variant = options.variant || (options.isCompact ? 'compact' : 'default');
    const isHistory = Boolean(options.isHistory || p.is_deleted);
    const shotsCount = p.shotCount || p.shotsCount || (Array.isArray(p.shots) ? p.shots.length : 0);
    const tags = resolveProjectTags(p);
    const isPinned = resolveProjectPinned(p, isHistory);
    const timeKey = isHistory ? formatTrashRetentionText(p) : formatRelativeTime(p.updateAt || p.updatedAt || p.createAt);
    return `${p.id}|${variant}|${isHistory ? 1 : 0}|${isPinned ? 1 : 0}|${p.title || ''}|${normalizeRatio(p.ratio)}|${shotsCount}|${timeKey}|${tags.join(',')}|${p.cover || ''}`;
  }

  function patchCardElement(card, p, options = {}) {
    if (!card || !p || typeof card.querySelector !== 'function') return false;
    const contentEl = card.querySelector('.project-folder-content');
    if (!contentEl) return false;

    const variant = options.variant || (options.isCompact ? 'compact' : (card.dataset?.variant || 'default'));
    const isHistory = Boolean(options.isHistory || p.is_deleted);
    const shotsCount = p.shotCount || p.shotsCount || (Array.isArray(p.shots) ? p.shots.length : 0);
    const cleanRatio = normalizeRatio(p.ratio);
    const ratioText = formatRatioText(p.ratio);
    const titleText = p.title || '未命名分鏡';
    const timeText = isHistory ? formatTrashRetentionText(p) : formatRelativeTime(p.updateAt || p.updatedAt || p.createAt);

    // 1. Title text & attributes (preserve element identity)
    const titleEl = contentEl.querySelector('.project-title');
    if (titleEl) {
      if (titleEl.textContent !== titleText) titleEl.textContent = titleText;
      if (titleEl.getAttribute?.('title') !== titleText) titleEl.setAttribute?.('title', titleText);
      if (titleEl.tagName === 'A') {
        const nextHref = `/project/${encodeURIComponent(p.id)}`;
        if (titleEl.getAttribute?.('href') !== nextHref) titleEl.setAttribute?.('href', nextHref);
      }
    }

    // 2. Updated / retention time
    const updatedEl = contentEl.querySelector('.project-updated');
    if (updatedEl) {
      if (updatedEl.textContent !== timeText) updatedEl.textContent = timeText;
      updatedEl.classList?.toggle?.('project-retention-label', isHistory);
    }

    // 3. Shot count & ratio pills
    const shotPill = contentEl.querySelector('.project-meta-shot');
    if (shotPill) {
      const nextShotText = `${shotsCount} 鏡頭`;
      if (shotPill.textContent !== nextShotText) shotPill.textContent = nextShotText;
    }
    const ratioPill = contentEl.querySelector('.project-meta-ratio');
    if (ratioPill) {
      if (ratioPill.textContent !== ratioText) ratioPill.textContent = ratioText;
    }

    // 4. Tags row (incremental update without touching .project-option-btn)
    const tags = resolveProjectTags(p);
    const isPinned = resolveProjectPinned(p, isHistory);
    const tabEl = card.querySelector('.project-folder-tab');
    if (tabEl) {
      tabEl.classList?.toggle?.('is-pinned', isPinned);
      const nextTabSig = `${isPinned ? 1 : 0}|${tags.join('\u0001')}`;
      if (tabEl.dataset?.tabSig !== nextTabSig) {
        if (tabEl.dataset) tabEl.dataset.tabSig = nextTabSig;
        tabEl.innerHTML = buildTabInnerHTML(tags, isPinned);
      }
    }
    card.classList?.toggle?.('is-pinned', isPinned);
    contentEl.querySelector('.project-tags-row')?.remove?.();

    // 5. Secondary preview card (stack indicator for > 1 shots)
    const stack = card.querySelector('.project-folder-preview-stack');
    if (stack) {
      if (stack.dataset) stack.dataset.ratio = cleanRatio;
      const secondary = stack.querySelector('.project-preview-secondary');
      const hasSecondary = shotsCount > 1;
      if (hasSecondary && !secondary) {
        const doc = card.ownerDocument || (typeof document !== 'undefined' ? document : null);
        if (doc) {
          const sec = doc.createElement('div');
          sec.className = 'project-preview-secondary';
          sec.setAttribute?.('aria-hidden', 'true');
          const primary = stack.querySelector('.project-preview-primary');
          if (primary && typeof stack.insertBefore === 'function') stack.insertBefore(sec, primary);
          else stack.appendChild(sec);
        }
      } else if (!hasSecondary && secondary) {
        secondary.remove?.();
      }
    }

    // 6. Update project data reference (no stale closures!)
    projectData.set(card, p);
    global.ProjectCardInteractions?.updateProject?.(card, p);
    syncTabTagOverflow(card);
    return true;
  }

  const ProjectCard = {
    register:(card, project)=>projectData.set(card,project),
    getCardSignature,
    patchCardElement,
    syncTabTagOverflow,
    resolveFolderGeometry, captureGeometry, createPreview,
    escapeHtml,
    formatRatioBadge,
    normalizeRatio,
    parseAspectRatio,
    calculateProjectCoverGeometry,
    calculateTransitionTargetSize,
    getContainedImageRect,
    calculateBalancedPreviewSize,
    formatRatioText,
    formatRelativeTime,
    formatTrashRetentionText,
    renderProjectCard,
    buildLightFilmCardHTML,
    buildHomeRecentCardHTML
  };

  // Mount on global window
  if (typeof global !== 'undefined') {
    global.ProjectCard = ProjectCard;
    // Top-level compatibility aliases
    global.calculateProjectCoverGeometry = calculateProjectCoverGeometry;
    global.calculateBalancedPreviewSize = calculateBalancedPreviewSize;
    global.calculateTransitionTargetSize = calculateTransitionTargetSize;
    global.getContainedImageRect = getContainedImageRect;
    global.parseAspectRatio = parseAspectRatio;
    global.normalizeRatio = normalizeRatio;
    global.formatRatioBadge = formatRatioBadge;
    global.formatRatioText = formatRatioText;
    global.formatRelativeTime = formatRelativeTime;
    global.renderProjectCard = renderProjectCard;
    global.buildLightFilmCardHTML = buildLightFilmCardHTML;
    global.buildHomeRecentCardHTML = buildHomeRecentCardHTML;
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = ProjectCard;
  }
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));
