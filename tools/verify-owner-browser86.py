"""Run after the TypeScript build. All browser traffic is fulfilled locally."""
import subprocess
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright

root = Path(".runtime-ts/public").resolve()
html = subprocess.check_output([
    "node", "--input-type=module", "-e",
    "import {readConsoleHtmlCached} from './.runtime-ts/src/console-template-assembler.js';"
    "process.stdout.write(readConsoleHtmlCached('.runtime-ts'))"
]).decode()
state = {
    "available": [{"id": "100", "name": "测试群"}, {"id": "200", "name": "群名<img src=x>"}],
    "memoryCount": 0,
    "policy": {"enabled": False, "groups": [], "version": "v1", "botId": "10", "ownerId": "20"},
}


def intercept(route):
    url = urlsplit(route.request.url)
    if url.netloc != "app.invalid":
        return route.abort()
    if url.path == "/":
        return route.fulfill(content_type="text/html;charset=utf-8", body=html)
    if url.path == "/api/owner-control":
        if route.request.method == "POST":
            policy = route.request.post_data_json["policy"]
            assert policy["version"] == state["policy"]["version"]
            state["policy"] = dict(policy, version=policy["version"] + "x")
        return route.fulfill(json=state)
    asset = (root / url.path.lstrip("/")).resolve()
    if root in asset.parents and asset.is_file():
        return route.fulfill(path=str(asset))
    if url.path.startswith("/api/"):
        return route.fulfill(json={"ok": True})
    return route.abort()


with sync_playwright() as pw:
    browser = pw.chromium.launch(channel="chrome", headless=True)
    page = browser.new_page(viewport={"width": 1240, "height": 800}, service_workers="block")
    page.set_default_timeout(10000)
    page.on("dialog", lambda dialog: dialog.accept())
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.route("**/*", intercept)
    try:
        page.goto("https://app.invalid/#sessions", wait_until="load")
        page.locator('#section-whitelist-hub a[href="#ownerControl"]').wait_for()
        assert page.locator("#mainNav .nav-item[data-view]:visible").count() == 17
        page.locator('#section-whitelist-hub a[href="#ownerControl"]').click()
        host = page.locator("#ownerControlHost")
        for width in [1240, 360]:
            page.set_viewport_size({"width": width, "height": 800})
            host.locator("input[type=checkbox]").first.check()
            host.locator("summary").first.click()
            host.locator("select").first.select_option("both")
            assert host.evaluate("(el)=>el.scrollWidth<=el.clientWidth")
            host.locator("button[type=submit]").click()
            host.get_by_text("已更新授权", exact=True).wait_for()
            config = state["policy"]
            assert config["enabled"] and len(config["groups"]) == 1
            assert config["groups"][0]["id"] == "100" and config["groups"][0]["share"]
            assert host.locator("img").count() == 0
            host.locator("button.danger").click()
            host.locator("input[type=checkbox]:not(:checked)").first.wait_for()
            assert not state["policy"]["enabled"] and not state["policy"]["groups"]
            print("PASS", width, "save, isolation, emergency stop")
        page.locator('#section-owner-control a[href="#sessions"]').click()
        page.locator("#section-whitelist-hub").wait_for()
        assert not errors, errors
    finally:
        browser.close()
