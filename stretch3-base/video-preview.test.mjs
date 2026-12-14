import {chromium} from './qa/node_modules/playwright/index.mjs';
import assert from 'node:assert/strict';
const browser = await chromium.launch({executablePath:process.env.BLOCK2SCRIPT_BROWSER});
try {
    const page = await browser.newPage({viewport:{width:1366,height:768}});
    const errors = [];
    page.on('pageerror',error=>errors.push(error.message));
    page.setDefaultTimeout(10000);
    await page.addInitScript(()=>{
        window.requests = 0;
        navigator.mediaDevices.getUserMedia = async ()=>{
            window.requests++;
            const source = document.createElement('canvas');
            source.width = 480;
            source.height = 360;
            const ctx = source.getContext('2d');
            window.color = 'red';
            const paint = ()=>{
                ctx.fillStyle = window.color;
                ctx.fillRect(0,0,480,360);
            };
            paint();
            window.paintTimer = setInterval(paint,65);
            return source.captureStream(15);
        };
    });
    await page.goto(process.env.BLOCK2SCRIPT_TEST_URL || 'http://127.0.0.1:5175/block2script-v2/');
    await page.waitForSelector('#choose');
    const pick = async id=>{
        await page.click('#choose');
        await page.locator('#layouts div button').nth(id-1).click();
        await page.waitForSelector('body[data-view="'+id+'"]');
    };
    assert.equal(await page.locator("#layouts div button:not([hidden])").count(),4);
    await pick(3);
    await page.evaluate(async ()=>{
        const native = document.querySelector('iframe').contentWindow.scratchNative;
        window.runtime = native.vm.runtime;
        await native.stretch.load('microbitMore');
    });
    await page.waitForSelector('#link');
    await pick(5);
    await page.click('#simulate');
    await page.waitForFunction(()=>document.querySelector('#signal').textContent.includes('仮想'));
    await pick(7);
    await page.evaluate(async ()=>{
        window.w = document.querySelector('iframe').contentWindow;
        window.io = runtime.ioDevices.video;
        await io.enableVideo();
        io.setPreviewGhost(0);
        window.pixel = ()=>new Promise(resolve=>runtime.renderer.requestSnapshot(url=>{
            const image = new Image();
            image.onload = ()=>{
                const ctx = document.createElement('canvas').getContext('2d');
                ctx.drawImage(image,0,0);
                const [r,,b] = ctx.getImageData(20,20,1,1).data;
                resolve(r-b);
            };
            image.src = url;
        }));
    });
    async function expectColor(sign) {
        for (let i=0;i<35;i++) {
            if (await page.evaluate(()=>pixel())*sign>100) return;
            await page.waitForTimeout(80);
        }
        assert.fail('Stage did not refresh to '+(sign>0?'red':'blue'));
    }
    await expectColor(1);
    await page.click('#run');
    await page.evaluate(async()=>{
        await runtime._primitives.microbitMore_playTone({FREQ:262,VOL:50},{});
        w.color = 'blue';
    });
    await expectColor(-1);
    await page.evaluate(async()=>{
        window.source = io.provider.video;
        window.startTime = source.currentTime;
        w.clearTimeout(io._renderPreviewTimeout);
        await runtime._primitives.microbitMore_playTone({FREQ:294,VOL:50},{});
        w.color = 'red';
    });
    await page.waitForFunction(()=>source.currentTime>startTime+.3 && document.querySelector('#speaker').value.includes('294'));
    await expectColor(1);
    await pick(8);
    await page.evaluate(()=>{
        // Simulate the same stale cache left by a backwards system clock change.
        for (const space of io.provider._workspace) {
            space.lastUpdate = Date.now()+60000;
            for (const entry of Object.values(space.cacheData)) entry.lastUpdate = space.lastUpdate;
        }
        w.color='blue';
    });
    await expectColor(-1);
    assert.ok(await page.evaluate(()=>source===io.provider.video && w.requests===1));
    await page.evaluate(()=>{
        window.oldCanvas = io.provider._workspace[0].canvas;
        w.color='red';
    });
    await page.click('#refresh-video');
    await expectColor(1);
    assert.ok(await page.evaluate(()=>oldCanvas!==io.provider._workspace[0].canvas &&
        source===io.provider.video && w.requests===1 && document.querySelector('#speaker').value.includes('294')));
    await page.evaluate(()=>{
        io.disableVideo();
        w.clearInterval(w.paintTimer);
    });
    await page.waitForTimeout(1600);
    assert.ok(await page.evaluate(()=>!io._renderPreviewFrame && w.requests===1));
    assert.ok(await page.locator('#refresh-video').isHidden());
    assert.deepEqual(errors,[]);
} finally {
    await browser.close();
}
