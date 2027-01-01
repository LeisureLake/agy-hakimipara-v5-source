"""Exercise the production navigation, using an isolated local console and synthetic frames."""
import json
import os
import re
import sys
import time
from pathlib import Path

from playwright.sync_api import sync_playwright
from console_fixture90 import serve


def wait(page, expression, timeout=8):
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        if page.evaluate(expression):
            return
        page.wait_for_timeout(40)
    raise AssertionError(f"Timed out waiting for {expression}")


def drag(page):
    def center(selector):
        rect = page.locator('#mainNav .nav-item' + selector).first.bounding_box()
        return rect['x'] + 52, rect['y'] + rect['height'] / 2

    x, y = center('.active')
    _, dest = center('[data-view="telegram"]')
    page.mouse.move(x, y)
    page.mouse.down()
    page.mouse.move(x, dest - 8, steps=4)
    wait(page, 'mainNav.__lgNav._state.dragging && lensAlpha() > 0.85')
    # Holding a steady pointer must not leave a spring running indefinitely.
    wait(page, 'mainNav.__lgNav._state.dragging && !mainNav.__lgNav._state.raf')
    page.wait_for_timeout(100)


def check_navigation(page):
    for theme in ('dark', 'light'):
        borders = page.evaluate("""theme => {
            const root = document.documentElement;
            const prior = root.getAttribute('data-theme');
            root.dataset.theme = theme;
            const colors = [getComputedStyle(document.querySelector('.sidebar > .brand')).borderBottomColor,
                            getComputedStyle(sidebarServiceMonitor).borderTopColor];
            if (prior === null) root.removeAttribute('data-theme');
            else root.dataset.theme = prior;
            return colors;
        }""", theme)
        assert borders == ['rgba(0, 0, 0, 0)'] * 2, (theme, borders)
    print('PASS sidebar separators hidden in dark and light modes')
    page.evaluate("""() => {
        window.lensAlpha = () => {
            const lens = mainNav.querySelector('.nav-glass-lens');
            if (!lens || lens.hidden) return 0;
            const css = getComputedStyle(lens);
            return css.display === 'none' ? 0 : Number(css.opacity);
        };
        window.settled = () => !mainNav.__lgNav._state.raf &&
            !mainNav.classList.contains('is-nav-live') && !lensAlpha();
        window.currentView = () => mainNav.querySelector('.nav-item.active').dataset.view;
    }""")
    wait(page, 'settled() && currentView() === "onboarding"')
    rect = page.locator('#mainNav .nav-item.active').first.bounding_box()
    page.mouse.move(rect['x'] + 35, rect['y'] + rect['height'] / 2)
    wait(page, "mainNav.querySelector('.nav-item.active').style.getPropertyValue('--lg-hover-x') !== ''")
    drag(page)
    assert page.evaluate("""() => {
        const active = mainNav.querySelector('.nav-item.active');
        return !active.style.getPropertyValue('--lg-hover-x') &&
            !!mainNav.querySelector('.nav-touch-light.lit') && mainNav.__lgNav._state.lifting;
    }""")
    # A CSS color tween chasing the spring keeps the entire backdrop repainting.
    assert page.evaluate("""() => {
        const style = getComputedStyle(mainNav.querySelector('.nav-item.active'));
        return style.transitionProperty === 'none' || style.transitionDuration === '0s';
    }"""), 'Navigation ink must follow the lens without a second transition'
    page.evaluate("window.dispatchEvent(new Event('blur'))")
    page.mouse.up()
    wait(page, 'settled() && currentView() === "onboarding"')
    drag(page)
    page.evaluate("""() => {
        window.release = [lensAlpha()];
        window.addEventListener('pointerup', () => {
            const measure = () => {
                release.push(lensAlpha());
                if (!settled()) requestAnimationFrame(measure);
            };
            requestAnimationFrame(measure);
        }, {once:true});
    }""")
    page.mouse.up()
    wait(page, "settled() && currentView() === 'telegram' && release.at(-1) === 0")
    assert page.evaluate("!mainNav.querySelector('.nav-touch-light.lit') && !mainNav.__lgNav._state.lifting")
    samples = page.evaluate("release")
    largest = max(abs(a - b) for a, b in zip(samples, samples[1:]))
    assert largest < .5 and any(.15 < a < .75 for a in samples), samples
    error = page.evaluate("""() => {
        const y = selector => {
            const r = mainNav.querySelector(selector).getBoundingClientRect();
            return r.top + r.height / 2;
        };
        return Math.abs(y('.lg-nav-thumb') - y('.nav-item.active'));
    }""")
    assert error <= 1.5, error
    page.evaluate("""() => {
        window.restWrites = 0;
        const observer = new MutationObserver(batch => {restWrites += batch.length});
        for (const el of mainNav.querySelectorAll('.lg-nav-thumb, .nav-glass-lens')) {
            observer.observe(el, {attributes: true});
        }
    }""")
    page.wait_for_timeout(500)
    writes = page.evaluate('restWrites')
    assert writes == 0, writes
    print(f'PASS cancel, drag, settle, {len(samples)} frames, peak fade step {largest:.3f}, '
          f'center offset {error:.2f}px, {writes} idle mutations/500ms')


def check_video(page):
    available = page.evaluate("""async () => {
        const probe = document.createElement('canvas').getContext('webgl');
        window.dockDraws = 0;
        window.dockUploads = 0;
        window.dockTexture = 0;
        for (const gl of [window.WebGLRenderingContext, window.WebGL2RenderingContext]) {
            if (!gl) continue;
            const upload = gl.prototype.texSubImage2D;
            gl.prototype.texSubImage2D = function(...args) {
                if (this.canvas.classList?.contains('nav-glass-base')) {
                    dockUploads++;
                    dockTexture = args.at(-1).width;
                }
                return upload.apply(this, args);
            };
            const draw = gl.prototype.drawArrays;
            gl.prototype.drawArrays = function(...args) {
                if (this.canvas.classList?.contains('nav-glass-base')) dockDraws++;
                return draw.apply(this, args);
            };
        }
        const source = document.createElement('canvas');
        const ctx = source.getContext('2d');
        const video = document.getElementById('customBgVideo') || document.createElement('video');
        video.id = 'customBgVideo';
        video.hidden = false;
        video.muted = true;
        video.className = 'custom-bg-video';
        document.getElementById('customBgLayer').append(video);
        video.srcObject = source.captureStream(24);
        document.documentElement.dataset.hasCustomBg = '1';
        let tick = 0;
        window.drawTimer = setInterval(() => {
            ctx.fillStyle = tick++ % 2 ? '#fc8' : '#035';
            ctx.fillRect(0, 0, source.width, source.height);
        }, 35);
        window.baseVisible = () => !!mainNav.querySelector('.nav-glass-base:not([hidden])')?.offsetWidth;
        await video.play();
        return !!probe;
    }""")
    if available:
        wait(page, "baseVisible() && dockDraws > 1")
        page.evaluate("document.documentElement.dataset.lgPowerMode = 'low-power'")
        wait(page, "mainNav.querySelector('.nav-glass-base').width < mainNav.clientWidth")
        start, before = page.evaluate('[performance.now(),dockDraws]')
        page.wait_for_timeout(900)
        end, after = page.evaluate('[performance.now(),dockDraws]')
        # Count actual draws rather than relying on the monitor refresh rate.
        count = after - before
        assert 0 < count <= (end - start) / 65 + 2, (count, end - start)
        print(f'Low power: {count} background draws in {end - start:.0f}ms')
        page.evaluate("mainNav.style.translate = '-200vw'")
        page.wait_for_timeout(350)
        away = page.evaluate("dockDraws")
        page.wait_for_timeout(320)
        assert page.evaluate("dockDraws") == away, 'Offscreen navigation rendered video'
        page.evaluate("mainNav.style.removeProperty('translate')")
        wait(page, f'dockDraws > {away + 1}')
        stopped = page.evaluate("""() => {
            window.dispatchEvent(new PageTransitionEvent('pagehide', {persisted: true}));
            window.dispatchEvent(new Event('resize'));
            document.documentElement.style.setProperty('--lg-vibrancy', '1.31');
            return dockDraws;
        }""")
        page.wait_for_timeout(350)
        assert page.evaluate("dockDraws") == stopped, 'Hidden page restarted video rendering'
        page.evaluate("window.dispatchEvent(new PageTransitionEvent('pageshow', {persisted: true}))")
        wait(page, f'dockDraws > {stopped + 1}')
        page.evaluate("customBgVideo.pause()")
        page.wait_for_timeout(300)
        draws = page.evaluate("dockDraws")
        page.wait_for_timeout(450)
        assert page.evaluate("dockDraws") == draws, 'Paused video keeps uploading frames'
        page.evaluate("window.dispatchEvent(new Event('resize'))")
        page.wait_for_timeout(180)
        assert page.evaluate("dockDraws") == draws, 'Unchanged geometry redrew paused wallpaper'
        print('PASS offscreen suspension, re-entry and unchanged geometry')
        viewport = page.viewport_size
        before = page.evaluate('([mainNav.clientWidth,mainNav.clientHeight,dockUploads,customBgVideo.clientWidth])')
        page.set_viewport_size(dict(width=viewport['width'] + 160, height=viewport['height']))
        page.wait_for_timeout(450)
        after = page.evaluate('([mainNav.clientWidth,mainNav.clientHeight,dockUploads,customBgVideo.clientWidth])')
        print('Width-only resize', before, after)
        assert after[3] != before[3] and after[2] > before[2], 'Stale wallpaper crop after width-only resize'
        page.set_viewport_size(viewport)
        wait(page, f'dockUploads > {after[2]}')
        page.wait_for_timeout(250)
        draws = page.evaluate("dockDraws")
        uploads, tex, width = page.evaluate("[dockUploads, dockTexture, mainNav.querySelector('.nav-glass-base').width]")
        page.evaluate("document.documentElement.style.setProperty('--lg-vibrancy','1.47')")
        wait(page, f'dockDraws > {draws}')
        assert page.evaluate("dockUploads") == uploads, 'Uniform change uploaded a paused video again'
        page.evaluate("document.documentElement.style.setProperty('--custom-bg-blur','12px')")
        wait(page, f'dockUploads > {uploads}')
        small, output = page.evaluate("[dockTexture,mainNav.querySelector('.nav-glass-base').width]")
        assert small <= tex / 2 + 1 and width == output, (small, tex, width, output)
        print(f'PASS optical redraw without upload, video texture {tex} -> {small}, output {width}px')
        page.evaluate("""() => {
            for (const key of ['--lg-vibrancy','--custom-bg-blur']) document.documentElement.style.removeProperty(key);
        }""")
        page.wait_for_timeout(150)
        draws = page.evaluate("dockDraws")
        page.evaluate("customBgVideo.play()")
        wait(page, f'dockDraws > {draws}')
    else:
        assert page.evaluate("!baseVisible() && settled()")
    page.evaluate("document.documentElement.dataset.reducedTransparency = '1'")
    wait(page, "!baseVisible()")
    page.evaluate("""() => {
        clearInterval(drawTimer);
        for (const track of customBgVideo.srcObject.getTracks()) track.stop();
        customBgVideo.remove();
    }""")
    print('PASS video playback, pause and resume' if available else 'PASS WebGL unavailable fallback',
          'and reduced transparency')


def check_controls(page, origin):
    # The mock must return the saved effort when the model refreshes after POST.
    model = dict(ok=True, model='sample', reasoningEffort='low', models=[])

    def model_api(route):
        if route.request.method == 'POST':
            model.update(route.request.post_data_json)
        route.fulfill(json=model)

    page.route('**/api/engine/model*', model_api)
    page.goto(origin + '/?controls#memory', wait_until='domcontentloaded')
    wait(page, 'window.__allViewsBootstrapped && !!mainNav.__lgNav?._state.ready')
    page.evaluate('refreshDshModel()')
    page.evaluate("""() => {
        const box = document.createElement('div');
        box.id = 'glassControls';
        box.style.cssText = 'position:fixed;z-index:100000;left:310px;top:110px;width:540px;padding:24px;display:grid;gap:24px';
        document.body.appendChild(box);
        box.innerHTML = '<div id="segTest" class="sess-filter-tabs" style="display:flex;width:320px">' +
            '<button class="active">A</button><button>B</button><button>C</button></div>' +
            '<label class="v2-switch" id="switchTest"><input type="checkbox"><span></span></label>' +
            '<div class="aq-select-menu" style="position:relative;display:block">Menu</div>';
        const seg = box.querySelector('#segTest');
        mountLiquidSegmented(seg, {
            itemSelector: 'button', activeClass: 'active',
            onPick: item => seg.querySelectorAll('button').forEach(b=>b.classList.toggle('active', b===item))
        }).sync({immediate:true});
        box.prepend(msEffortTrack);
        renderModelStudioUI();
        syncLiquidEffortThumb({immediate:true});
    }""")

    def center(item):
        rect = item.bounding_box()
        return rect['x'] + rect['width']/2, rect['y'] + rect['height']/2

    wait(page, "msEffortTrack.querySelectorAll(':scope > button:enabled').length >= 2")
    for name in ['msEffortTrack', 'segTest']:
        buttons = page.locator('#' + name + ' > button:enabled')
        if name == 'msEffortTrack':
            expected = buttons.last.get_attribute('data-effort-id')
        page.mouse.move(*center(buttons.first))
        page.mouse.down()
        page.mouse.move(*center(buttons.last), steps=6)
        wait(page, f"+{name}.style.getPropertyValue('--seg-press-p') > .65")
        page.mouse.up()
        wait(page, f"!{name}.classList.contains('is-droplet-live') && !{name}.querySelector('.is-lg-under-droplet')")
    assert model['reasoningEffort'] == expected
    assert page.locator('#msEffortTrack > .is-selected').get_attribute('data-effort-id') == expected, (expected, model, page.locator('#msEffortTrack').inner_text())
    assert page.locator('#segTest > .active').inner_text() == 'C'
    page.mouse.move(*center(page.locator('#switchTest')))
    page.mouse.down()
    wait(page, "switchTest.classList.contains('lg-toggle-live') && +switchTest.style.getPropertyValue('--tg-press') > .8")
    page.mouse.up()
    wait(page, "!switchTest.classList.contains('lg-toggle-live') && switchTest.querySelector('input').checked")
    assert 'blur(' in page.locator('#glassControls .aq-select-menu').evaluate('e=>getComputedStyle(e).backdropFilter')
    panel = page.evaluate("""() => {
        const overlay = document.createElement('div');
        overlay.className = 'modal-overlay open';
        overlay.innerHTML = '<div class="modal">Test</div>';
        glassControls.append(overlay);
        const names = () => [getComputedStyle(overlay.firstChild).animationName,
            getComputedStyle(glassControls.querySelector('.aq-select-menu')).animationName];
        const opened = names();
        overlay.classList.add('is-closing');
        const closing = names()[0];
        const root = document.documentElement;
        const wasReduced = root.classList.contains('spring-reduced-motion');
        root.classList.add('spring-reduced-motion');
        overlay.classList.remove('is-closing');
        const reduced = names();
        root.classList.toggle('spring-reduced-motion', wasReduced);
        overlay.remove();
        return [opened, closing, reduced];
    }""")
    if page.evaluate("matchMedia('(prefers-reduced-transparency: no-preference)').matches && document.documentElement.dataset.lgPowerMode !== 'low-power'"):
        assert panel[0] == ['glassDialogSettle', 'glassMenuReveal'], panel
        assert panel[1] == 'lgModalBackdropOut', panel
    assert not set(panel[2]).intersection(['glassDialogSettle', 'glassMenuReveal']), panel
    print('PASS effort save, segmented selection, switch lift and release, and menu surface')



def main():
    root = Path(sys.argv[1] if len(sys.argv) > 1 else '.runtime-ts/public')
    html = re.sub(r'<!-- @include (partials/[\w-]+\.html) -->',
                  lambda m: (root / m[1]).read_text(encoding='utf8'),
                  (root / 'console.html').read_text(encoding='utf8'))
    data = json.dumps(dict(ok=True, active=False, saved=False, config={}, data={}, sessions=[],
                           messages=[], groups=[], friends=[], roles=[], items=[])).encode()
    server, origin = serve(root, html, lambda _: (200, data))
    try:
        with sync_playwright() as pw:
            shells = Path(os.getenv('LOCALAPPDATA', '~')).expanduser() / 'ms-playwright'
            exe = os.getenv('CHROMIUM_PATH') or next(shells.rglob('chrome-headless-shell.exe'), None)
            browser = pw.chromium.launch(executable_path=str(exe) if exe else None)
            page = browser.new_page(viewport={'width': 1400, 'height': 840}, reduced_motion='no-preference')
            page.set_default_timeout(12000)
            page.route('**/*', lambda r: r.continue_() if r.request.url.startswith(origin + '/') else r.abort())
            page.goto(origin + '/#onboarding', wait_until='domcontentloaded')
            wait(page, 'window.__allViewsBootstrapped && !!mainNav.__lgNav?._state.ready')
            check_navigation(page)
            # Same-frame reversal keeps the destination visible without a delay queue.
            rapid = page.evaluate('''() => {
                setConsolePage('overview');
                setConsolePage('telegram');
                return [...document.querySelectorAll('section.card[data-page="telegram"].is-stagger-pop')]
                    .map(el => [el.style.getPropertyValue('--stagger-delay'), el.style.getPropertyValue('--lg-page-shift-y')]);
            }''')
            assert rapid and all(delay == '0ms' and abs(float(y[:-2])) == 6 for delay, y in rapid), rapid
            wait(page, "settled() && currentView() === 'telegram'")
            print('PASS interrupted route, short travel and no stagger delay')
            check_video(page)
            check_controls(page, origin)
            browser.close()
    finally:
        server.shutdown()
        server.server_close()


if __name__ == '__main__':
    main()
