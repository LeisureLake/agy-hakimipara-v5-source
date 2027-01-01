function collectPageCards(page: string) {
  const topCards: HTMLElement[] = [];
  const jumpNav = document.querySelector<MotionPanel>(`.page-jump-nav[data-page="${page}"]:not([hidden])`);
  if (jumpNav && !jumpNav.classList?.contains('lg-bottom-dock')) topCards.push(jumpNav);
  if (page === 'persona') {
    const pWrap = document.getElementById('personaSubNavWrap');
    if (pWrap && !pWrap.hidden && !pWrap.classList?.contains('is-dock-emptied')) topCards.push(pWrap);
  }
  if (page === 'overview') {
    const banner = document.getElementById('onboardingQuickBanner');
    if (banner && !banner.hidden) topCards.push(banner);
    document
      .querySelectorAll<MotionPanel>('#overviewSummary:not([hidden]) > .metric')
      .forEach((m) => topCards.push(m));
  }
  document.querySelectorAll<MotionPanel>(`section.card[data-page="${page}"]:not([hidden])`).forEach((sec) => {
    if (!sec.classList?.contains('persona-tab-hidden')) {
      topCards.push(sec);
    }
  });
  return topCards;
}

let lastPageReveal = -Infinity;
function triggerPageCardCascade(page: string, { dirY = 1, span = 1 } = {}) {
  if (navMotionReduced()) return;
  const now = performance.now();
  const rapid = now - lastPageReveal < 280;
  lastPageReveal = now;
  const streamlined = isStreamlinedMotionTheme();
  const sign = dirY < 0 ? -1 : 1;
  const shiftY = Math.round(sign * (rapid ? 6 : Math.min(20, 14 + Math.max(0, span - 1))));
  const heading = rapid ? null : document.querySelector<MotionPanel>('.page-heading');
  const dockHost = document.getElementById('lgBottomDockHost');
  const showDockPop = Boolean(!rapid && dockHost && !dockHost.hidden && !streamlined);

  const topCards = collectPageCards(page);
  // Reset heading and dock before measuring cards, sharing the same layout pass.
  if (heading) {
    heading.style.setProperty('--lg-page-shift-y', `${Math.round(sign * 9)}px`);
    heading.style.animation = 'none';
  }
  if (showDockPop) {
    if (__dockPopTimer) clearTimeout(__dockPopTimer);
    dockHost!.classList.remove('is-dock-page-pop');
  }
  const measuredTop = topCards
    .filter((el) => el.offsetParent !== null)
    .map((el) => {
      const r = el.getBoundingClientRect();
      return { el, offscreen: r.bottom < -32 || r.top >= (window.innerHeight || Infinity) + 48, row: Math.round(r.top / 24), left: r.left };
    })
    .sort((a, b) => (a.row !== b.row ? a.row - b.row : a.left - b.left));

  if (!topCards.length && (heading || showDockPop)) void (heading || dockHost)!.offsetWidth;
  if (heading) {
    heading.style.animation = '';
  }

  // 已完成预排序，显式禁用 staggerRevealCards 内部二次 getBoundingClientRect，并免除内部碎块套娃级联以保切页首帧满帧
  staggerRevealCards(
    measuredTop.filter((x, i) => !x.offscreen || i < 2).map((x) => x.el),
    rapid ? { shiftY, stepMs: 0, sortVisual: false } : pageCascadeTiming(streamlined, shiftY),
  );

  if (showDockPop) {
    dockHost!.classList.add('is-dock-page-pop');
    __dockPopTimer = setTimeout(() => {
      __dockPopTimer = 0;
      dockHost!.classList.remove('is-dock-page-pop');
    }, 560);
  }
}
window.triggerPageCardCascade = triggerPageCardCascade;
function resolveDetailsBodyContainer(det: HTMLDetailsElement) {
  let content = det.querySelector?.<HTMLElement>(
    ':scope > .settings-content, :scope > .live-block-thinking-body, :scope > .live-tool-detail, :scope > .lg-details-body',
  );
  if (content) return content;
  const kids = (Array.from(det.children || []) as HTMLElement[]).filter((c) => c.tagName !== 'SUMMARY');
  if (kids.length === 1 && kids[0]!.tagName === 'DIV') return kids[0]!;
  if (kids.length > 0 && typeof document.createElement === 'function') {
    const wrap = document.createElement('div');
    wrap.className = 'lg-details-body';
    kids.forEach((k) => wrap.appendChild(k));
    det.appendChild(wrap);
    return wrap;
  }
  return null;
}

document.addEventListener('click', (ev) => {
  if (
    (__reducedMotionQuery && __reducedMotionQuery.matches) ||
    document.documentElement?.classList?.contains('spring-reduced-motion')
  )
    return;
  const target = ev.target as Element | null;
  const summary = target && target.closest ? target.closest('details > summary') : null;
  if (!summary) return;
  const det = summary.parentElement as HTMLDetailsElement | null;
  if (!det || det.tagName !== 'DETAILS') return;
  const content = resolveDetailsBodyContainer(det);
  if (!content) return;

  ev.preventDefault();
  const prev = __detailsState.get(det);
  const timer = prev?.timer;
  const wasInFlight = Boolean(timer);
  if (timer) clearTimeout(timer);

  const isClosing = det.open && !det.classList.contains('is-closing');
  const clearInline = () => {
    content.style.transition = '';
    content.style.height = '';
    content.style.opacity = '';
    content.style.transform = '';
    content.style.overflow = '';
    det.classList.remove('is-drawer-opening');
  };

  let liveOpacity = '';
  let liveTransform = '';
  if (wasInFlight && typeof window.getComputedStyle === 'function') {
    const cs = window.getComputedStyle(content);
    liveOpacity = cs && cs.opacity ? String(cs.opacity) : '';
    liveTransform = cs && cs.transform && cs.transform !== 'none' ? String(cs.transform) : '';
  }

  const fastMotion = isStreamlinedMotionTheme();
  if (isClosing) {
    const startH = content.offsetHeight;
    det.classList.remove('is-drawer-opening');
    det.classList.add('is-closing');
    content.style.overflow = 'hidden';
    content.style.transition = 'none';
    content.style.height = `${startH}px`;
    content.style.opacity = liveOpacity || '1';
    content.style.transform = liveTransform || 'translate3d(0, 0, 0)';
    void content.offsetHeight;
    const dur = fastMotion ? 115 : 170;
    content.style.transition = fastMotion
      ? `height ${dur}ms cubic-bezier(0.2, 0, 0, 1), opacity ${dur}ms ease`
      : 'height 0.17s cubic-bezier(0.32, 0.72, 0, 1), opacity 0.15s ease, transform 0.17s cubic-bezier(0.32, 0.72, 0, 1)';
    content.style.height = '0px';
    content.style.opacity = '0';
    if (!fastMotion) content.style.transform = 'translate3d(0, -5px, 0)';

    const timer = setTimeout(() => {
      det.open = false;
      det.classList.remove('is-closing');
      clearInline();
      __detailsState.delete(det);
    }, dur + 14);
    __detailsState.set(det, { timer });
  } else {
    const curH = det.open ? content.offsetHeight : 0;
    det.classList.remove('is-closing');
    det.classList.add('is-drawer-opening');
    det.open = true;
    content.style.transition = 'none';
    content.style.height = 'auto';
    const endH = content.scrollHeight;
    content.style.overflow = 'hidden';
    content.style.height = `${curH}px`;
    content.style.opacity = liveOpacity || (curH > 0 ? '0.78' : '0');
    if (!fastMotion) {
      content.style.transform =
        liveTransform || (curH > 0 ? 'translate3d(0, -2px, 0)' : 'translate3d(0, -6px, 0)');
    }
    void content.offsetHeight;
    const dur = fastMotion ? 130 : 230;
    content.style.transition = fastMotion
      ? `height ${dur}ms cubic-bezier(0.2, 0, 0, 1), opacity ${dur}ms ease`
      : 'height 0.23s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.19s ease, transform 0.23s cubic-bezier(0.22, 1, 0.36, 1)';
    content.style.height = `${endH}px`;
    content.style.opacity = '1';
    content.style.transform = 'translate3d(0, 0, 0)';

    const timer = setTimeout(() => {
      clearInline();
      __detailsState.delete(det);
    }, dur + 16);
    __detailsState.set(det, { timer });

    if (!fastMotion && !wasInFlight) {
      const innerCards = det.querySelectorAll<MotionPanel>('.v2-tool-item');
      if (innerCards.length > 0) {
        staggerRevealCards(Array.from(innerCards).slice(0, 32), {
          baseDelay: 8,
          stepMs: 14,
          maxDelay: 84,
          sortVisual: true,
        });
      } else if (det.classList.contains('settings-group')) {
        const rows = det.querySelectorAll<MotionPanel>(
          ':scope > .settings-content > .row, :scope > .settings-content > pre, :scope > .settings-content > .tool-log-table',
        );
        staggerRevealCards(Array.from(rows).slice(0, 14), {
          baseDelay: 8,
          stepMs: 16,
          maxDelay: 84,
          sortVisual: false,
        });
      }
    }
  }
});

// ── 全站模态弹窗 (.modal-overlay) 触发点锚定苹果弹簧绽放与可打断速度继承离场引擎 ─────────
(function mountAppleModalChoreography() {
  if (typeof MutationObserver !== 'function') return;
  let lastTriggerX = 0;
  let lastTriggerY = 0;
  let lastTriggerAt = 0;
  document.addEventListener?.(
    'pointerdown',
    (ev) => {
      if (typeof ev?.clientX === 'number' && typeof ev?.clientY === 'number') {
        lastTriggerX = ev.clientX;
        lastTriggerY = ev.clientY;
        lastTriggerAt = Date.now();
      }
    },
    { passive: true, capture: true },
  );

  const modalCloseTimers = new WeakMap<HTMLElement, number>();
  const modalOpenTimestamps = new WeakMap<HTMLElement, number>();
  const modalWaapiMap = new WeakMap<HTMLElement, Animation>();

  document.querySelectorAll<MotionPanel>('.modal-overlay').forEach((overlay) => {
    if (!overlay || overlay.classList?.contains('lg-modal-bound')) return;
    overlay.classList?.add('lg-modal-bound');
    let wasOpen = overlay.classList.contains('open');
    new MutationObserver(() => {
      const isOpen = overlay.classList.contains('open');
      if (isOpen === wasOpen) return;
      wasOpen = isOpen;

      const modalEl = overlay.querySelector?.<HTMLElement>(':scope > .modal') || null;
      const prevTimer = modalCloseTimers.get(overlay);
      const wasClosingMidFlight = Boolean(prevTimer);
      const openedAt = modalOpenTimestamps.get(overlay) || 0;
      const wasOpeningMidFlight = !isOpen && Date.now() - openedAt < 250;

      let snapOp = '';
      let snapTf = '';
      if (
        modalEl &&
        (wasClosingMidFlight || wasOpeningMidFlight) &&
        typeof window.getComputedStyle === 'function'
      ) {
        const cs = window.getComputedStyle(modalEl);
        snapOp = cs && cs.opacity ? String(cs.opacity) : '';
        snapTf = cs && cs.transform && cs.transform !== 'none' ? String(cs.transform) : '';
      }
      const prevAnim = modalEl ? modalWaapiMap.get(modalEl) : null;
      if (prevAnim) {
        try {
          prevAnim.cancel();
        } catch (_) {
          globalThis.noteFallback?.('navigation-motion:cleanup:mountAppleModalChoreography.cancel');
        }
        modalWaapiMap.delete(modalEl!);
        if (modalEl && modalEl.style) modalEl.style.animation = '';
      }

      if (prevTimer) {
        clearTimeout(prevTimer);
        modalCloseTimers.delete(overlay);
      }
      const reduced = Boolean(
        (__reducedMotionQuery && __reducedMotionQuery.matches) ||
        document.documentElement?.classList?.contains('spring-reduced-motion'),
      );
      yieldForModalTransition(isOpen, reduced);
      if (isOpen) {
        modalOpenTimestamps.set(overlay, Date.now());
        document.getElementById('lgVolumetric')?.classList?.remove('is-playing');
        overlay.classList.remove('is-closing');
        if (!reduced && Date.now() - lastTriggerAt < 900 && window.innerWidth > 0 && window.innerHeight > 0) {
          const dx = Math.max(-44, Math.min(44, (lastTriggerX - window.innerWidth * 0.5) * 0.12));
          const dy = Math.max(-32, Math.min(32, (lastTriggerY - window.innerHeight * 0.5) * 0.12));
          overlay.style?.setProperty('--modal-ox', `${Math.round(dx)}px`);
          overlay.style?.setProperty('--modal-oy', `${Math.round(dy)}px`);
        } else {
          overlay.style?.setProperty('--modal-ox', '0px');
          overlay.style?.setProperty('--modal-oy', '12px');
        }
        if (!reduced && wasClosingMidFlight && modalEl && snapTf && typeof modalEl.animate === 'function') {
          modalEl.style.animation = 'none';
          const anim = modalEl.animate(
            [
              { opacity: snapOp || '0.5', transform: snapTf },
              { opacity: 1, transform: 'translate3d(0, 0, 0) scale(1)' },
            ],
            { duration: 210, easing: 'cubic-bezier(0.22, 1.02, 0.36, 1)' },
          );
          modalWaapiMap.set(modalEl, anim);
          anim.onfinish = () => {
            if (modalWaapiMap.get(modalEl) === anim) {
              modalWaapiMap.delete(modalEl);
              modalEl.style.animation = '';
            }
          };
        }
      } else if (!reduced) {
        overlay.classList.add('is-closing');
        if (wasOpeningMidFlight && modalEl && snapTf && typeof modalEl.animate === 'function') {
          modalEl.style.animation = 'none';
          const anim = modalEl.animate(
            [
              { opacity: snapOp || '0.85', transform: snapTf },
              { opacity: 0, transform: 'translate3d(0, 6px, 0) scale(0.96)' },
            ],
            { duration: 155, easing: 'cubic-bezier(0.32, 0, 0.67, 0)' },
          );
          modalWaapiMap.set(modalEl, anim);
        }
        const t = setTimeout(() => {
          overlay.classList.remove('is-closing');
          modalCloseTimers.delete(overlay);
          if (modalEl) {
            const curA = modalWaapiMap.get(modalEl);
            if (curA) {
              try {
                curA.cancel();
              } catch (_) {
                globalThis.noteFallback?.('navigation-motion:cleanup:mountAppleModalChoreography.cancel');
              }
              modalWaapiMap.delete(modalEl);
            }
            if (modalEl.style) modalEl.style.animation = '';
          }
        }, 172);
        modalCloseTimers.set(overlay, t);
      }
    }).observe(overlay, { attributes: true, attributeFilter: ['class'] });
  });
})();
function createModalFocusStack() {
  // ── Apple macOS 模态层与抽屉焦点闭环管理（Focus Trap + inert 背景隔离 + 触发源焦点归还）──
  const FOCUSABLE_SEL =
    'a[href], button:not(:disabled), input:not(:disabled):not([type="hidden"]), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])';
  const activeDialogStack: { host: HTMLElement; container: HTMLElement }[] = [];
  const returnFocusMap = new WeakMap<HTMLElement, HTMLElement>();
  let lastFocusedTrigger: HTMLElement | null = null;

  document.addEventListener?.(
    'pointerdown',
    (ev) => {
      const btn = (ev?.target as Element | null)?.closest?.<HTMLElement>(
        'button, a[href], summary, [role="button"], [tabindex]',
      );
      if (btn) lastFocusedTrigger = btn;
    },
    { passive: true, capture: true },
  );

  function getBackgroundShellNodes() {
    return [
      document.querySelector?.<HTMLElement>('.sidebar'),
      document.querySelector?.<HTMLElement>('.workspace'),
      document.getElementById?.('lgBottomDockHost'),
    ].filter((node): node is HTMLElement => Boolean(node));
  }

  function syncBackgroundInertState() {
    const shouldInert = activeDialogStack.length > 0;
    for (const node of getBackgroundShellNodes()) {
      if (shouldInert) {
        node.inert = true;
        node.setAttribute?.('aria-hidden', 'true');
      } else {
        node.inert = false;
        node.removeAttribute?.('aria-hidden');
      }
    }
  }

  function isElementVisibleForFocus(el: MotionPanel) {
    if (!el || el.hidden || el.disabled) return false;
    if (typeof el.closest === 'function' && el.closest('[hidden]')) return false;
    if (typeof el.getClientRects === 'function' && el.getClientRects().length === 0) return false;
    return true;
  }

  function getFocusableWithin(container: HTMLElement) {
    if (!container || typeof container.querySelectorAll !== 'function') return [];
    return Array.from(container.querySelectorAll<MotionPanel>(FOCUSABLE_SEL)).filter(
      isElementVisibleForFocus,
    );
  }

  function pushActiveDialog(hostEl: HTMLElement, dialogContainer?: HTMLElement | null) {
    if (!hostEl) return;
    const prevIdx = activeDialogStack.findIndex((x) => x.host === hostEl);
    if (prevIdx !== -1) activeDialogStack.splice(prevIdx, 1);
    const activeEl = document.activeElement as HTMLElement | null;
    const opener =
      activeEl &&
      activeEl !== document.body &&
      activeEl !== document.documentElement &&
      !hostEl.contains?.(activeEl)
        ? activeEl
        : lastFocusedTrigger;
    if (opener) returnFocusMap.set(hostEl, opener);
    activeDialogStack.push({ host: hostEl, container: dialogContainer || hostEl });
    syncBackgroundInertState();
    setTimeout(() => {
      if (!activeDialogStack.some((x) => x.host === hostEl)) return;
      const box = dialogContainer || hostEl;
      if (document.activeElement && box.contains?.(document.activeElement)) return;
      const focusables = getFocusableWithin(box);
      const preferred = box.querySelector?.<HTMLElement>('[autofocus]') || focusables[0] || box;
      if (preferred && typeof preferred.focus === 'function') {
        try {
          preferred.focus({ preventScroll: true });
        } catch {
          preferred.focus();
        }
      }
    }, 18);
  }

  function popActiveDialog(hostEl: HTMLElement) {
    if (!hostEl) return;
    const idx = activeDialogStack.findIndex((x) => x.host === hostEl);
    if (idx === -1) return;
    activeDialogStack.splice(idx, 1);
    syncBackgroundInertState();
    const opener = returnFocusMap.get(hostEl);
    returnFocusMap.delete(hostEl);
    if (
      activeDialogStack.length === 0 &&
      opener &&
      opener.isConnected &&
      typeof opener.focus === 'function'
    ) {
      setTimeout(() => {
        if (activeDialogStack.length > 0) return;
        try {
          opener.focus({ preventScroll: true });
        } catch {
          opener.focus();
        }
      }, 16);
    }
  }

  return { activeDialogStack, pushActiveDialog, popActiveDialog, getFocusableWithin };
}
(function mountDialogFocus() {
  if (typeof MutationObserver !== 'function') return;
  const { activeDialogStack, pushActiveDialog, popActiveDialog, getFocusableWithin } =
    createModalFocusStack();
  document.querySelectorAll<MotionPanel>('.modal-overlay').forEach((overlay) => {
    const dialogBox = overlay.querySelector?.<HTMLElement>(':scope > .modal') || overlay;
    let openState = overlay.classList.contains('open');
    if (openState) pushActiveDialog(overlay, dialogBox);
    new MutationObserver(() => {
      const nextOpen = overlay.classList.contains('open') && !overlay.classList.contains('is-closing');
      if (nextOpen === openState) return;
      openState = nextOpen;
      if (nextOpen) pushActiveDialog(overlay, dialogBox);
      else popActiveDialog(overlay);
    }).observe(overlay, { attributes: true, attributeFilter: ['class'] });
  });

  for (const extraId of ['sessionDetailDrawer', 'wpGalleryModal']) {
    const extraEl = document.getElementById(extraId);
    if (!extraEl) continue;
    let extraOpen = !extraEl.hidden && !extraEl.classList.contains('is-closing');
    if (extraOpen) pushActiveDialog(extraEl, extraEl);
    new MutationObserver(() => {
      const nextOpen = !extraEl.hidden && !extraEl.classList.contains('is-closing');
      if (nextOpen === extraOpen) return;
      extraOpen = nextOpen;
      if (nextOpen) pushActiveDialog(extraEl, extraEl);
      else popActiveDialog(extraEl);
    }).observe(extraEl, { attributes: true, attributeFilter: ['hidden', 'class'] });
  }

  document.addEventListener?.(
    'keydown',
    (ev) => {
      if (activeDialogStack.length === 0) return;
      const top = activeDialogStack[activeDialogStack.length - 1];
      if (!top || !top.container) return;

      if (ev.key === 'Escape') {
        if (top.host.id === 'sessionDetailDrawer') {
          const closeBtn = document.getElementById('sdCloseBtn');
          if (closeBtn) {
            ev.preventDefault();
            closeBtn.click();
          }
        } else if (top.host.classList?.contains('modal-overlay')) {
          const closeTrigger = top.container.querySelector?.<HTMLElement>(
            '[id$="CloseBtn"], [id$="Cancel"], .modal-close, button[aria-label*="关闭"]',
          );
          ev.preventDefault();
          if (closeTrigger) closeTrigger.click();
          else top.host.classList.remove('open');
        }
        return;
      }

      if (ev.key !== 'Tab') return;
      const list = getFocusableWithin(top.container);
      if (list.length === 0) {
        ev.preventDefault();
        if (typeof top.container.focus === 'function') top.container.focus();
        return;
      }
      const first = list[0];
      const last = list[list.length - 1];
      const cur = document.activeElement;
      if (ev.shiftKey) {
        if (cur === first || !top.container.contains?.(cur)) {
          ev.preventDefault();
          last!.focus();
        }
      } else if (cur === last || !top.container.contains?.(cur)) {
        ev.preventDefault();
        first!.focus();
      }
    },
    true,
  );

  window.__appleModalFocusController = {
    getStackSize: () => activeDialogStack.length,
    getFocusableWithin,
  };
})();
