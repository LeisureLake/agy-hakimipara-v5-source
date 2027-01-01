interface Window {
  __catTouchCanceled?: (event: Event) => boolean;
  __catTouchClicks?: WeakSet<MouseEvent>;
}

// Track taps in capture phase without preventing browser scrolling or zoom.
// Older WebViews send MouseEvent for touch clicks; keyboard activation has detail 0.
(function bindTouchGuard() {
  if (!window.addEventListener || window.__catTouchClicks) return;
  const clicks = window.__catTouchClicks = new WeakSet<MouseEvent>();
  let point: {id: number; x: number; y: number; moved: boolean; canceled: boolean; ended: number} | undefined;
  const passive = { capture: true, passive: true };
  const cancel = () => { if (point && !point.ended) point.canceled = true; };
  window.__catTouchCanceled = ev => !!point?.canceled && (ev as PointerEvent).pointerId === point.id;
  window.addEventListener('pointerdown', ev => {
    if (ev.pointerType !== 'touch') { point = undefined; return; }
    if (ev.isPrimary === false) { cancel(); return; }
    point = {id: ev.pointerId, x: ev.clientX, y: ev.clientY, moved: false, canceled: false, ended: 0};
  }, passive);
  function track(ev: PointerEvent) {
    if (!point || ev.pointerId !== point.id || point.ended) return;
    const dx = Math.abs(ev.clientX - point.x);
    const dy = Math.abs(ev.clientY - point.y);
    if (Math.hypot(dx, dy) >= 10) point.moved = true;
    if (dy >= 8 && dy >= dx) point.canceled = true;
    if (ev.type === 'pointercancel') point.canceled = true;
    if (ev.type !== 'pointermove') point.ended = performance.now();
  }
  window.addEventListener('pointermove', track, passive);
  window.addEventListener('pointerup', track, passive);
  window.addEventListener('pointercancel', track, passive);
  window.addEventListener('scroll', cancel, passive);
  window.addEventListener('blur', cancel);
  window.addEventListener('click', ev => {
    const kind = (ev as PointerEvent).pointerType;
    if (!ev.detail || (kind && kind !== 'touch')) return;
    const recent = point?.ended && performance.now() - point.ended < 650;
    if (kind !== 'touch' && !recent) return;
    clicks.add(ev);
    if (!recent || !point || (!point.moved && !point.canceled)) return;
    ev.preventDefault();
    ev.stopImmediatePropagation();
  }, true);
})();

function bindBottomDockEvents(host: RouteControl) {
  if (!host.__lgWheelBound && typeof host.addEventListener === 'function') {
    host.__lgWheelBound = true;
    host.addEventListener(
      'wheel',
      (ev) => {
        const bar = (ev.target as HTMLElement)?.closest?.<HTMLElement>('.lg-bottom-dock');
        if (!bar || (Number(bar.scrollWidth) || 0) <= (Number(bar.clientWidth) || 0) + 4) return;
        if (Math.abs(ev.deltaY) > Math.abs(ev.deltaX) && ev.deltaY !== 0) {
          bar.scrollLeft += ev.deltaY;
          window.__lgHorizontalScrollMask?.syncElement?.(bar);
          ev.preventDefault?.();
        }
      },
      { passive: false },
    );
  }
  if (!window.__lgBottomDockThemeObsBound && typeof MutationObserver === 'function' && document.documentElement) {
    window.__lgBottomDockThemeObsBound = true;
    new MutationObserver(() => {
      const cur = typeof currentConsolePage === 'string' ? currentConsolePage : 'overview';
      const bar = syncLiquidBottomDock(cur);
      if (typeof requestAnimationFrame === 'function') {
        requestAnimationFrame(() => {
          if (bar) bar.__lgSeg?.sync?.({ immediate: true });
          document
            .querySelectorAll<SegmentTrack>('.v2-main-tabs.has-lg-thumb')
            .forEach((el) => el?.__lgSeg?.sync?.({ immediate: true }));
        });
      }
    }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme-variant'] });
  }
}

function revealConsoleSections(page: string, prevPage: string, target: string, isExtPage: boolean) {
  document.querySelectorAll<SegmentTrack>('[data-page]').forEach((el) => {
    if (el.id === 'onboardingQuickBanner') {
      el.hidden = page !== 'overview' || el.dataset?.shouldShow !== '1';
      return;
    }
    // Hidden pages have no live position to interpolate from on rapid re-entry.
    if (!el.hidden && el.dataset.page === prevPage && prevPage !== page) {
      pageCascadeCleanup.get(el)?.();
      el.querySelectorAll?.<HTMLElement>('.is-stagger-pop').forEach((child) => pageCascadeCleanup.get(child)?.());
    }
    const hidden = isExtPage ? el.id !== 'extCapsulePage' : el.dataset.page !== page;
    if (el.hidden !== hidden) el.hidden = hidden;
  });
  delete document.documentElement.dataset.routePending;
  // 紧跟在全局 [data-page] 切换后同步二级单焦点分栏与已连接自动收起状态，杜绝跨页泄漏与整页长墙堆叠
  if ((target || !window.syncActivePageSubTabs) && typeof window.syncOnboardingSectionVisibility === 'function') {
    window.syncOnboardingSectionVisibility();
  }
  if (page === 'social-v2' && typeof setV2MainTab === 'function') {
    if (['section-v2-factcheck', 'section-v2-trpg', 'section-v2-tabletop', 'section-v2-qzone', 'section-v2-idiom'].includes(target)) {
      if (typeof setV2AddonTab === 'function') setV2AddonTab(target, { animate: false });
      setV2MainTab('addons', { animate: false });
    } else if (['v2OwnerProactivePage', 'v2FriendProactivePage', 'v2GroupProactivePage', 'v2FeatureHub'].includes(target)) {
      setV2MainTab('features', { animate: false });
      if (target === 'v2OwnerProactivePage' && typeof openOwnerProactivePage === 'function') void openOwnerProactivePage();
      if (target === 'v2FriendProactivePage' && typeof openFriendProactivePage === 'function') void openFriendProactivePage();
      if (target === 'v2GroupProactivePage' && typeof openProactiveGroups === 'function') void openProactiveGroups();
    } else {
      setV2MainTab(typeof currentV2MainTab === 'string' ? currentV2MainTab : 'wake', { animate: false });
    }
  } else {
    const addonsNav = document.getElementById('v2AddonsSubTabs') as RouteControl;
    const factSec = document.getElementById('section-v2-factcheck') as RouteControl;
    const trpgSec = document.getElementById('section-v2-trpg') as RouteControl;
    const tabletopSec = document.getElementById('section-v2-tabletop') as RouteControl;
    const qzoneSec = document.getElementById('section-v2-qzone') as RouteControl;
    const idiomSec = document.getElementById('section-v2-idiom') as RouteControl;
    if (addonsNav) addonsNav.hidden = true;
    if (factSec) factSec.hidden = true;
    if (trpgSec) trpgSec.hidden = true;
    if (tabletopSec) tabletopSec.hidden = true;
    if (qzoneSec) qzoneSec.hidden = true;
    if (idiomSec) idiomSec.hidden = true;
  }
  if (page === 'persona' && typeof setPersonaMainTab === 'function') {
    const targetPersonaPanel = target
      ? (document.getElementById(target) as RouteControl)?.dataset?.personaPanel
      : '';
    setPersonaMainTab(targetPersonaPanel || (typeof currentPersonaTab === 'string' ? currentPersonaTab : 'role'), {
      animate: false,
    });
  }
  if (target && typeof window.revealSectionInSubTabs === 'function') {
    window.revealSectionInSubTabs(page, target);
  } else if (typeof window.syncActivePageSubTabs === 'function') {
    window.syncActivePageSubTabs(page);
  }
  if (target && (page === 'sessions' || page === 'access' || page === 'operations' || page === 'onboarding')) {
    const jumpId =
      page === 'sessions'
        ? 'sessionsJumpNav'
        : page === 'access'
          ? 'accessJumpNav'
          : page === 'operations'
            ? 'opsJumpNav'
            : 'obJumpNav';
    const jumpNavEl = document.getElementById(jumpId) as RouteControl;
    if (jumpNavEl) {
      jumpNavEl.querySelectorAll<SegmentTrack>('[data-jump-target]').forEach((b) => {
        const on = b.dataset.jumpTarget === target;
        b.classList.toggle('is-active', on);
        b.setAttribute('aria-selected', String(on));
      });
    }
  }
}

function markActiveNavigation(page: string) {
  syncLiquidBottomDock(page);
  const primaryNavRoot = document.getElementById('mainNav') as RouteNav;
  (primaryNavRoot && typeof primaryNavRoot.querySelectorAll === 'function'
    ? primaryNavRoot.querySelectorAll<SegmentTrack>('[data-view]')
    : []
  ).forEach((button) => {
    const selected = button.dataset.view === page;
    button.classList.toggle('active', selected);
    if (selected) {
      button.setAttribute('aria-current', 'page');
    } else {
      button.removeAttribute('aria-current');
    }
  });
  if (typeof window.onConsolePageChangedForSidebar === 'function') {
    window.onConsolePageChangedForSidebar(page);
  }
}

// Keep the selected item visible across portrait/desktop layout changes.
function revealActiveNavItem(nav: RouteNav, button: HTMLElement, pos: {x: number; y: number}, immediate: boolean) {
  const horizontal = window.innerWidth <= 860;
  if (horizontal && nav.scrollWidth > nav.clientWidth + 4) {
    const left = Math.max(0, Math.round(pos.x + (button.offsetWidth - nav.clientWidth) / 2));
    if (!immediate && typeof nav.scrollTo === 'function' && window.__allViewsBootstrapped && !navMotionReduced()) {
      nav.scrollTo({ left, behavior: 'smooth' });
    } else nav.scrollLeft = left;
    window.__lgHorizontalScrollMask?.syncElement?.(nav);
  } else if (!horizontal && nav.clientHeight) {
    const bottom = pos.y + button.offsetHeight;
    if (pos.y < nav.scrollTop) nav.scrollTop = Math.max(0, pos.y - 4);
    else if (bottom > nav.scrollTop + nav.clientHeight) nav.scrollTop = bottom + 4 - nav.clientHeight;
  }
}

function scheduleIndicatorFrame(page: string) {
  // 单帧合并全页所有液态滑块校准回调，杜绝分散多组 rAF 反复读写布局
  if (pageLifecycle.sliderFrame && typeof cancelAnimationFrame === 'function') {
    cancelAnimationFrame(pageLifecycle.sliderFrame);
    pageLifecycle.sliderFrame = 0;
  }
  pageLifecycle.sliderFrame = requestAnimationFrame(() => {
    pageLifecycle.sliderFrame = 0;
    if (currentConsolePage !== page) return;
    document
      .querySelector<SegmentTrack>(`.page-jump-nav[data-page="${page}"]`)
      ?.__lgSeg?.sync?.({ immediate: true });
    document
      .querySelectorAll<SegmentTrack>(
        `[data-page="${page}"].has-lg-thumb, [data-page="${page}"] .has-lg-thumb, [data-page="${page}"] .v2-main-tabs, [data-page="${page}"] .sess-filter-tabs, #lgBottomDockHost .lg-bottom-dock:not([hidden])`,
      )
      .forEach((bar) => {
        bar?.__lgSeg?.sync?.({ immediate: true });
      });
    if (page === 'overview' && typeof syncLiquidEffortThumb === 'function')
      syncLiquidEffortThumb({ immediate: true });
    if (page === 'slang' && typeof syncSlangTabIndicator === 'function') syncSlangTabIndicator();
    if (page === 'sessions' && typeof syncSessTabIndicators === 'function')
      syncSessTabIndicators({ immediate: true });
  });
}

// Exact critical damping keeps the lift continuous when a second selection
// interrupts the landing. No frame-rate-dependent kick or extra timer.
function advanceNavLift(st: NavThumbState, target: number, dt: number) {
  const rate = target ? 35 : 13.5;
  const delta = st.liftP - target;
  const impulse = (st.vLift + rate * delta) * dt;
  const decay = Math.exp(-rate * dt);
  st.liftP = target + (delta + impulse) * decay;
  st.vLift = (st.vLift - rate * impulse) * decay;
}

function projectNavRelease(
  st: NavThumbState, items: HTMLElement[], getNavOffset: NavOffsetFn, dragVy: number, releaseAge: number,
) {
  // The last move can arrive before the next animation frame. A held pointer has no fling.
  const releaseVy = dragVy * Math.max(0, 1 - releaseAge / 80) ** 2;
  const projectedCenterY = (st.ty + st.ty2) * 0.5 + Math.max(-st.th, Math.min(st.th, releaseVy * 0.025));
  let best = items[0];
  let bestDist = Infinity;
  let bestTop = st.ty;
  for (const b of items) {
    const p = getNavOffset(b);
    const cY = p.y + b.offsetHeight * 0.5;
    const d = Math.abs(cY - projectedCenterY);
    if (d < bestDist) {
      bestDist = d;
      best = b;
      bestTop = p.y;
    }
  }
  // Do not fling through a nearby target. Ease the handoff down as the
  // remaining travel approaches zero, retaining the edges' own velocities.
  const remaining = Math.abs(bestTop - st.y);
  const maxHandoff = Math.min(960, remaining * 14);
  const handoffVy = Math.max(-maxHandoff, Math.min(maxHandoff, releaseVy * 0.55));
  return { best, handoffVy };
}

function bindNavDrag(nav: RouteNav, st: NavThumbState, sync: NonNullable<RouteNav["__lgNav"]>["sync"], getNavOffset: NavOffsetFn, stepSpring: FrameRequestCallback) {
  let dragPtrId: number | null = null;
  let startY = 0;
  let baseThumbY = 0;
  let lastMoveY = 0;
  let lastMoveT = 0;
  let dragVy = 0;
  let dragNavSnapshot: RouteNavSnapshot | null = null;
  const cancelThumbDrag = () => {
    if (dragPtrId == null) return;
    dragNavSnapshot = null;
    dragPtrId = null;
    window.__lgNavDragging = false;
    st.pressing = false;
    st.dragging = false;
    nav.classList?.remove?.('is-nav-pressing', 'is-nav-dragging');
    sync({ immediate: true });
  };
  nav.addEventListener?.('pointerdown', (ev) => {
    if (ev.button !== 0) return;
    if (
      (ev.target as HTMLElement)?.closest?.<HTMLElement>('.nav-drag-handle') ||
      document.documentElement?.dataset?.sidebarDragging === '1'
    )
      return;
    const btn = (ev.target as HTMLElement)?.closest?.<HTMLElement>('.nav-item.active');
    if (!btn || window.innerWidth <= 860) return;
    dragPtrId = ev.pointerId;
    startY = ev.clientY;
    baseThumbY = st.y;
    lastMoveY = ev.clientY;
    lastMoveT = ev.timeStamp;
    dragVy = 0;
    const visItems = Array.from(nav.querySelectorAll<SegmentTrack>('.nav-item')).filter(
      (b) => !b.hidden && b.offsetHeight > 0 && b.style.display !== 'none',
    );
    const measuredBoxes = visItems.map((b) => {
      const p = getNavOffset(b);
      return { el: b, top: p.y, cy: p.y + b.offsetHeight * 0.5 };
    });
    dragNavSnapshot = measuredBoxes.length
      ? {
          minY: measuredBoxes[0]!.top,
          maxY: measuredBoxes[measuredBoxes.length - 1]!.top,
          boxes: measuredBoxes,
        }
      : null;
    window.__lgNavDragging = true;
    st.lifting = st.pressing = true;
    st.dragging = false;
    nav.classList?.add?.('is-nav-pressing');
    if (!st.raf && typeof requestAnimationFrame === 'function') {
      st.lastTs = 0;
      st.raf = requestAnimationFrame(stepSpring);
    }
  });
  window.addEventListener?.('pointermove', (ev) => {
    if (dragPtrId == null || (ev.pointerId != null && ev.pointerId !== dragPtrId)) return;
    if (document.documentElement?.dataset?.sidebarDragging === '1') {
      cancelThumbDrag();
      return;
    }
    const dy = ev.clientY - startY;
    if (!st.dragging && Math.abs(dy) < 5) return;
    st.dragging = true;
    const now = ev.timeStamp;
    const dt = Math.max(4, now - lastMoveT) / 1000;
    const instVy = Math.max(-2400, Math.min(2400, (ev.clientY - lastMoveY) / dt));
    // Filter by elapsed time rather than event count. During a reversal
    // brake the old momentum without ever projecting toward the old row.
    const retain = Math.exp(-dt / .014);
    const speed = Math.abs(dragVy);
    const sample = instVy * (1 - retain);
    dragVy = sample + (instVy * dragVy < 0
      ? Math.sign(dragVy) * Math.min(speed * retain, Math.abs(sample) * .5)
      : dragVy * retain);
    // Input-driven deformation only. No extra spring or redraw while held.
    updateNavStrain(st, speed, Math.abs(dragVy), dt);
    lastMoveY = ev.clientY;
    lastMoveT = now;
    if (!dragNavSnapshot) return;
    const { minY, maxY } = dragNavSnapshot;
    let targetY = baseThumbY + dy;
    if (targetY < minY) targetY = minY - (1 - Math.exp(-(minY - targetY) / 28)) * 7;
    else if (targetY > maxY) targetY = maxY + (1 - Math.exp(-(targetY - maxY) / 28)) * 7;
    st.ty = targetY;
    st.ty2 = targetY + st.th;
    if (!st.raf && typeof requestAnimationFrame === 'function') st.raf = requestAnimationFrame(stepSpring);
  });
  const finishDrag = (ev: PointerEvent) => {
    if (dragPtrId == null || (ev?.pointerId != null && ev.pointerId !== dragPtrId)) return;
    if (document.documentElement?.dataset?.sidebarDragging === '1') {
      cancelThumbDrag();
      return;
    }
    const wasDragging = st.dragging;
    const snap = dragNavSnapshot;
    dragNavSnapshot = null;
    dragPtrId = null;
    window.__lgNavDragging = false;
    st.pressing = false;
    st.dragging = false;
    nav.classList?.remove?.('is-nav-pressing', 'is-nav-dragging');
    if (!wasDragging) {
      if (!st.raf && typeof requestAnimationFrame === 'function') {
        st.lastTs = 0;
        st.raf = requestAnimationFrame(stepSpring);
      }
      return;
    }
    const items = snap
      ? snap.boxes.map((x) => x.el)
      : Array.from(nav.querySelectorAll<SegmentTrack>('.nav-item')).filter(
          (b) => !b.hidden && b.offsetHeight > 0 && b.style.display !== 'none',
        );
    if (!items.length) {
      sync({ fromDrag: true });
      return;
    }
    const { best, handoffVy } = projectNavRelease(
      st, items, getNavOffset, dragVy, Math.max(0, ev.timeStamp - lastMoveT),
    );
    // Preserve the mean handoff velocity as the release stretches the edges
    // and a stationary hold needs no extra frames.
    const stretch = (st.vy2 - st.vy) / 2 + Math.min(72, Math.abs(handoffVy) * .16);
    st.vy = handoffVy - stretch;
    st.vy2 = handoffVy + stretch;
    if (best?.dataset?.view) {
      nav.__suppressNextClick = true;
      setTimeout(() => {
        nav.__suppressNextClick = false;
      }, 60);
      setConsolePage(best.dataset.view, { focus: false });
      sync({ fromDrag: true });
    } else {
      sync({ fromDrag: true });
    }
  };
  window.addEventListener?.('pointerup', finishDrag);
  window.addEventListener?.('pointercancel', ev => {
    if (ev.pointerId === dragPtrId) cancelThumbDrag();
  });
  window.addEventListener?.('blur', cancelThumbDrag);
  window.addEventListener?.('pagehide', cancelThumbDrag);
  document.addEventListener?.('visibilitychange', () => {
    if (document.hidden) cancelThumbDrag();
  });
}
