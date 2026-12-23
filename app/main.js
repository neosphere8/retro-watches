'use strict';

const mgu = require('./kit/mgu');
const { Canvas } = require('./kit/canvas');

const WW = 384, WH = 256;

const DIGITS = {
    '0': new Array(1, 1, 1, 1, 1, 1, 0),
    '1': new Array(0, 1, 1, 0, 0, 0, 0),
    '2': new Array(1, 1, 0, 1, 1, 0, 1),
    '3': new Array(1, 1, 1, 1, 0, 0, 1),
    '4': new Array(0, 1, 1, 0, 0, 1, 1),
    '5': new Array(1, 0, 1, 1, 0, 1, 1),
    '6': new Array(1, 0, 1, 1, 1, 1, 1),
    '7': new Array(1, 1, 1, 0, 0, 0, 0),
    '8': new Array(1, 1, 1, 1, 1, 1, 1),
    '9': new Array(1, 1, 1, 1, 0, 1, 1),
    ' ': new Array(0, 0, 0, 0, 0, 0, 0)
};
const SEG_NAMES = ['a', 'b', 'c', 'd', 'e', 'f', 'g'];

function loadWatchModule(name) {
    try { return require('./watches/' + name); } catch (e1) {
        try { return require('./' + name); } catch (e2) {
            return null;
        }
    }
}

const WATCHES = [
    { id: 'el_5_29367', titleEn: 'Elektronika 5-29367', titleRu: 'Электроника 5-29367' },
    { id: 'el_59',      titleEn: 'Elektronika 59',      titleRu: 'Электроника 59' }
];

function blitRotatedHand(dstBuf, hand, pivotX, pivotY, angleRad) {
    if (!hand || !hand.buf) return;
    const { w, h, ox, oy, buf } = hand;
    const cos = Math.cos(angleRad);
    const sin = Math.sin(angleRad);

    const corners = [
        [ox, oy],
        [ox + w, oy],
        [ox, oy + h],
        [ox + w, oy + h]
    ];
    let minX = WW, maxX = 0, minY = WH, maxY = 0;
    for (let i = 0; i < 4; i++) {
        const rx = pivotX + corners[i][0] * cos - corners[i][1] * sin;
        const ry = pivotY + corners[i][0] * sin + corners[i][1] * cos;
        if (rx < minX) minX = rx;
        if (rx > maxX) maxX = rx;
        if (ry < minY) minY = ry;
        if (ry > maxY) maxY = ry;
    }

    const x0 = Math.max(0, Math.floor(minX) - 1);
    const x1 = Math.min(WW - 1, Math.ceil(maxX) + 1);
    const y0 = Math.max(0, Math.floor(minY) - 1);
    const y1 = Math.min(WH - 1, Math.ceil(maxY) + 1);

    for (let y = y0; y <= y1; y++) {
        const dy = y - pivotY;
        const rowOff = y * WW * 4;
        for (let x = x0; x <= x1; x++) {
            const dx = x - pivotX;
            const sx = Math.floor(dx * cos + dy * sin - ox + 0.5);
            const sy = Math.floor(-dx * sin + dy * cos - oy + 0.5);
            if (sx < 0 || sx >= w || sy < 0 || sy >= h) continue;

            const sIdx = (sy * w + sx) * 4;
            const sa = buf[sIdx + 3];
            if (sa < 20) continue;

            const dIdx = rowOff + x * 4;
            if (sa >= 245) {
                dstBuf[dIdx]     = buf[sIdx];
                dstBuf[dIdx + 1] = buf[sIdx + 1];
                dstBuf[dIdx + 2] = buf[sIdx + 2];
                dstBuf[dIdx + 3] = 255;
            } else {
                const inv = 255 - sa;
                dstBuf[dIdx]     = (buf[sIdx] * sa + dstBuf[dIdx] * inv) >> 8;
                dstBuf[dIdx + 1] = (buf[sIdx + 1] * sa + dstBuf[dIdx + 1] * inv) >> 8;
                dstBuf[dIdx + 2] = (buf[sIdx + 2] * sa + dstBuf[dIdx + 2] * inv) >> 8;
                dstBuf[dIdx + 3] = 255;
            }
        }
    }
}

mgu.run({
    async start(ctx) {
        const { ui, settings, log } = ctx;

        const lang = String(ctx.lang || ctx.language || '').toLowerCase();
        const isRu = lang.indexOf('ru') !== -1;

        let watchIdx = Number(settings.get('watchIdx') || 0) % WATCHES.length;
        let showDate = settings.get('showDate') === true;

        let baseLayer = null;
        let curSegments = null;
        let curHands = null;
        let curWatchId = '';
        let lastRenderKey = '';
        const widgetCanvas = new Canvas(WW, WH);

        function loadWatch(idx) {
            watchIdx = idx % WATCHES.length;
            const entry = WATCHES[watchIdx];
            if (!entry.mod) entry.mod = loadWatchModule(entry.id);
            const w = entry.mod;
            curWatchId = entry.id;
            if (!w) {
                curSegments = {};
                curHands = null;
                baseLayer = new Canvas(WW, WH).clear('#121316');
                return;
            }
            curSegments = w.segments || {};
            curHands = typeof w.getHands === 'function' ? w.getHands() : null;
            lastRenderKey = '';

            const size = w.size || 180;
            const offX = Math.floor((WW - size) / 2);
            const offY = Math.floor((WH - size) / 2);

            baseLayer = new Canvas(WW, WH).clear('#121316');
            const rgba = w.getCase();
            if (rgba && rgba.length === size * size * 4) {
                const dst = baseLayer.d;
                for (let y = 0; y < size; y++) {
                    const srcRow = y * size * 4;
                    const dstRow = ((offY + y) * WW + offX) * 4;
                    rgba.copy(dst, dstRow, srcRow, srcRow + size * 4);
                }
            }

            // Светло-серый контур всех неактивных сегментов
            for (const name of Object.keys(curSegments)) {
                if (curSegments[name] && curSegments[name].length) {
                    baseLayer.fillPolys(curSegments[name], new Array(24, 26, 23, 28));
                }
            }
        }

        loadWatch(watchIdx);

        // Применяем локализованные подписи и состояние чекбокса
        try {
            if (isRu) {
                if (ui.title) ui.title('MAIN', 'Выбор часов');
                ui.text('BTN_WATCH_0', WATCHES[0].titleRu);
                ui.text('BTN_WATCH_1', WATCHES[1].titleRu);
                ui.text('CHK_DATE', 'Показывать дату');
            }
            if (ui.check) ui.check('CHK_DATE', showDate);
        } catch (e) {}

        WATCHES.forEach((w, idx) => {
            try {
                ui.onClick('BTN_WATCH_' + idx, () => {
                    loadWatch(idx);
                    settings.set('watchIdx', idx);
                });
            } catch (e) {}
        });

        try {
            const toggleDate = (val) => {
                showDate = typeof val === 'boolean' ? val : !showDate;
                settings.set('showDate', showDate);
                if (ui.check) ui.check('CHK_DATE', showDate);
                lastRenderKey = '';
            };
            if (ui.onCheck) ui.onCheck('CHK_DATE', toggleDate);
            else ui.onClick('CHK_DATE', () => toggleDate());
        } catch (e) {}
        function drawDigit(cv, prefix, ch) {
            const mask = DIGITS[ch] || DIGITS[' '];
            for (let i = 0; i < 7; i++) {
                if (mask[i]) {
                    const key = prefix + '_' + SEG_NAMES[i];
                    if (curSegments[key] && curSegments[key].length) {
                        cv.fillPolys(curSegments[key], '#181a17');
                    }
                }
            }
        }

        function getLocalDate() {
            const raw = new Date();
            // Если при холодном старте ГУ система ещё не применила часовой пояс (offset === 0), ставим UTC+3 (MSK)
            if (raw.getTimezoneOffset() === 0) {
                return new Date(raw.getTime() + 3 * 3600000);
            }
            return raw;
        }

        let monoEpochSec = 0;

        function getSmoothDate() {
            const raw = getLocalDate();
            const realSec = Math.floor(raw.getTime() / 1000);
            if (!monoEpochSec || Math.abs(realSec - monoEpochSec) >= 3) {
                monoEpochSec = realSec;
            } else if (realSec > monoEpochSec) {
                monoEpochSec += 1;
            }
            return new Date(monoEpochSec * 1000);
        }

        function renderWidget() {
            const now = getSmoothDate();
            const hours = now.getHours();
            const mins = now.getMinutes();
            const sec = now.getSeconds();
            const key = `${watchIdx}|${showDate ? 1 : 0}|${hours}:${mins}:${sec}`;
            if (key === lastRenderKey) return widgetCanvas;
            lastRenderKey = key;

            widgetCanvas.copyRows(baseLayer, 0, 0);

            if (curWatchId === 'el_59') {
                if (!showDate) {
                    const hh = String(hours).padStart(2, ' ');
                    const mm = String(mins).padStart(2, '0');
                    const ss = String(sec).padStart(2, '0');
                    drawDigit(widgetCanvas, 'h1', hh[0]);
                    drawDigit(widgetCanvas, 'h2', hh[1]);
                    drawDigit(widgetCanvas, 'm1', mm[0]);
                    drawDigit(widgetCanvas, 'm2', mm[1]);
                    drawDigit(widgetCanvas, 's1', ss[0]);
                    drawDigit(widgetCanvas, 's2', ss[1]);
                    if (curSegments.colon && curSegments.colon.length) {
                        widgetCanvas.fillPolys(curSegments.colon, '#181a17');
                    }
                } else {
                    const dd = String(now.getDate()).padStart(2, ' ');
                    const mo = String(now.getMonth() + 1).padStart(2, ' ');
                    const yy = String(now.getFullYear() % 100).padStart(2, '0');
                    drawDigit(widgetCanvas, 'h1', dd[0]);
                    drawDigit(widgetCanvas, 'h2', dd[1]);
                    drawDigit(widgetCanvas, 'm1', mo[0]);
                    drawDigit(widgetCanvas, 'm2', mo[1]);
                    drawDigit(widgetCanvas, 's1', yy[0]);
                    drawDigit(widgetCanvas, 's2', yy[1]);
                }

                if (curHands) {
                    const secAngle  = (sec / 60) * Math.PI * 2;
                    const minAngle  = ((mins + sec / 60) / 60) * Math.PI * 2;
                    const hourAngle = (((hours % 12) + mins / 60) / 12) * Math.PI * 2;
                    blitRotatedHand(widgetCanvas.d, curHands.hour, curHands.pivotX, curHands.pivotY, hourAngle);
                    blitRotatedHand(widgetCanvas.d, curHands.min,  curHands.pivotX, curHands.pivotY, minAngle);
                    blitRotatedHand(widgetCanvas.d, curHands.sec,  curHands.pivotX, curHands.pivotY, secAngle);
                }
            } else {
                const hh = String(hours).padStart(2, ' ');
                const mm = String(mins).padStart(2, '0');
                const ss = String(sec).padStart(2, '0');
                const dd = String(now.getDate()).padStart(2, '0');
                const wd = (now.getDay() + 6) % 7;

                drawDigit(widgetCanvas, 'h1', hh[0]);
                drawDigit(widgetCanvas, 'h2', hh[1]);
                drawDigit(widgetCanvas, 'm1', mm[0]);
                drawDigit(widgetCanvas, 'm2', mm[1]);

                const rightVal = showDate ? dd : ss;
                drawDigit(widgetCanvas, 's1', rightVal[0]);
                drawDigit(widgetCanvas, 's2', rightVal[1]);

                const datePoly = curSegments.date_label || curSegments.DATA;
                if (showDate && datePoly && datePoly.length) {
                    widgetCanvas.fillPolys(datePoly, '#181a17');
                }

                const dotOn = showDate ? ((sec % 2) === 0) : true;
                if (dotOn && curSegments.dot && curSegments.dot.length) {
                    widgetCanvas.fillPolys(curSegments.dot, '#181a17');
                }

                const wdKey = 'wd_' + wd;
                if (curSegments[wdKey] && curSegments[wdKey].length) {
                    widgetCanvas.fillPolys(curSegments[wdKey], '#181a17');
                }
            }

            return widgetCanvas;
        }

        if (ctx.widget && ctx.widget.loop) {
            ctx.widget.loop(0.5, renderWidget);
        }

        log.info('retro_watches started');
    }
});
