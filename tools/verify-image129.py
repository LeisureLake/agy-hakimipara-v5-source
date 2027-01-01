"""Exercise the production opt-in panel with a local mock. No upload or real key."""
import os
from pathlib import Path
from playwright.sync_api import sync_playwright

root = Path('.runtime-ts/public')
html = (root / 'partials/07-social-engine.html').read_text(encoding='utf8')
panel = html.index('id="v2ImageSearch"')
markup = html[html.rindex('<details', 0, panel):html.index('</details>', panel)+10]
with sync_playwright() as driver:
    browser = driver.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH') or None)
    for width in [360, 1240]:
        tab = browser.new_page(viewport={'width': width, 'height': 840})
        tab.set_default_timeout(3500)
        errors = []
        tab.on('pageerror', lambda error: errors.append(str(error)))
        tab.set_content(markup)
        tab.add_script_tag(content=(root / 'views/v5-social-hub.js').read_text(encoding='utf8'))
        tab.evaluate("""() => {
          window.posts = [];
          window.uiConfirm = async () => true;
          const config = {engine:'lens', enabled:false, visionFallback:false, allowPublicUpload:false,
            hasApiKey:false,keySource:'none',hasSauceApiKey:false,sauceKeySource:'none'};
          window.api = async (url, method, body) => {
            if (url !== '/api/reverse-image-search/config') throw Error('bad route');
            if (method === 'POST') {
              posts.push(body);
              const {apiKey, sauceApiKey, serpApiKey, clearSerpApiKey, clearApiKey, clearSauceApiKey, ...rest} = body;
              Object.assign(config, rest);
              if (serpApiKey) Object.assign(config,{hasSerpApiKey:true,serpKeySource:'file',serpDailyUsed:1,serpMonthlyUsed:2});
              if (clearSerpApiKey) Object.assign(config,{hasSerpApiKey:false,serpKeySource:'none',serpApiFallback:false});
              if (apiKey) Object.assign(config, {hasApiKey:true,keySource:'file'});
              if (sauceApiKey) Object.assign(config, {hasSauceApiKey:true,sauceKeySource:'file'});
              if (clearApiKey) Object.assign(config, {enabled:false,allowPublicUpload:false,hasApiKey:false,keySource:'none'});
              if (clearSauceApiKey) Object.assign(config, {sauceNaoEnabled:false,hasSauceApiKey:false,sauceKeySource:'none'});
            }
            return {ok:true, config};
          };
          const panel = document.getElementById('v2ImageSearch');
          panel.hidden = false;
          panel.open = true;
          bindImageSearchSettings(panel);
        }""")
        def control(name):
            return tab.locator('#v2ImageSearch' + name)
        assert not control('Enabled').is_checked() and not control('Members').is_checked()
        assert control('Engine').input_value() == 'lens' and not control('Fallback').is_checked()
        assert not control('Key').is_visible()
        control('Upload').check(force=True)
        control('Fallback').check(force=True)
        assert not control('Upload').is_checked() and control('Key').is_visible()
        control('Upload').check(force=True)
        control('Engine').select_option('google_vision')
        assert not control('Upload').is_checked()
        control('Enabled').check(force=True)
        control('Key').fill('demo-fake')
        control('Save').click()
        assert tab.evaluate('posts.length') == 0
        control('Upload').check(force=True)
        control('Save').click()
        assert tab.evaluate('posts.length === 1 && posts[0].allowPublicUpload && !posts[0].allowMembers')
        assert control('Key').input_value() == ''
        control('Clear').click()
        assert tab.evaluate('posts.length === 2 && posts[1].clearApiKey')
        assert not control('Enabled').is_checked() and not errors, errors
        control('ServicesToggle').click()
        assert control('Smart').is_checked() and not control('TraceMoe').is_checked()
        assert not control('SauceNao').is_checked() and not control('SauceKey').is_visible()
        control('Engine').select_option('lens')
        control('Enabled').check(force=True)
        control('Upload').check(force=True)
        control('TraceMoe').check(force=True)
        control('SauceNao').check(force=True)
        control('Save').click()
        assert tab.evaluate('posts.length === 2')
        control('SauceKey').fill('demo-sauce')
        control('Save').click()
        assert tab.evaluate('posts[2].traceMoeEnabled && posts[2].sauceNaoEnabled && posts[2].sauceApiKey === "demo-sauce"')
        assert control('SauceKey').input_value() == ''
        control('SauceClear').click()
        assert tab.evaluate('posts[3].clearSauceApiKey === true')
        assert not control('SauceNao').is_checked() and control('TraceMoe').is_checked()
        control('Smart').uncheck(force=True)
        control('Save').click()
        assert tab.evaluate('!posts[4].smartRouting && !posts[4].traceMoeEnabled && !posts[4].sauceNaoEnabled')
        control('Smart').check(force=True)
        assert not control('TraceMoe').is_checked() and not control('SauceNao').is_checked()
        assert not errors, errors
        assert not control('NaturalLanguage').is_checked() and not control('PersistentCache').is_checked()
        control('NaturalLanguage').check(force=True)
        control('PersistentCache').check(force=True)
        control('Cache').uncheck(force=True)
        assert control('PersistentCache').is_disabled() and not control('PersistentCache').is_checked()
        control('Cache').check(force=True)
        control('PersistentCache').check(force=True)
        control('Fallback').check(force=True)
        control('SerpFallback').check(force=True)
        assert not control('Fallback').is_checked() and not control('Upload').is_checked()
        control('Upload').check(force=True)
        control('Save').click()
        assert tab.evaluate('posts.length === 5')
        control('SerpKey').fill('test-only')
        control('SerpDailyLimit').fill('0')
        control('Save').click()
        assert tab.evaluate('posts.length === 5')
        control('SerpDailyLimit').fill('4')
        control('Save').click()
        assert tab.evaluate('posts[5].serpDailyLimit === 4 && posts[5].persistentCacheEnabled && posts[5].naturalLanguageEnabled && posts[5].serpApiFallback')
        assert control('SerpKey').input_value() == '' and 'test-only' not in tab.locator('body').inner_text()
        control('SerpClear').click()
        assert tab.evaluate('posts[6].clearSerpApiKey') and not control('SerpFallback').is_checked()
        assert not errors, errors
        print('PASS opt-in, separate service grants, key redaction and revoke', width)
        tab.close()
    browser.close()
