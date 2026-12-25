// progress-lightning.js —— 电弧进度条（Canvas 2D 等离子电弧，默认红色，可自定义颜色）
// 适配插件底部细进度条：底层沿用 DOM 胶囊轨道/填充，Canvas 只叠加电弧、热流纹理、端头电光与火花；
// 仅当进度条处于 animate 状态时运行动画，停止时清空 Canvas，静态进度条仍由 DOM 样式呈现。
(function (root) {
    'use strict';

    function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
    function lerp(a, b, t) { return a + (b - a) * t; }

    function hash2(ix, iy) {
        let h = (Math.imul(ix, 374761393) + Math.imul(iy, 668265263)) | 0;
        h = Math.imul(h ^ (h >>> 13), 1274126177);
        h ^= h >>> 16;
        return (h >>> 0) / 4294967296;
    }
    function vnoise(x, y) {
        const ix = Math.floor(x), iy = Math.floor(y);
        const fx = x - ix, fy = y - iy;
        const u = fx * fx * (3 - 2 * fx);
        const v = fy * fy * (3 - 2 * fy);
        const a = hash2(ix, iy), b = hash2(ix + 1, iy);
        const c = hash2(ix, iy + 1), d = hash2(ix + 1, iy + 1);
        return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
    }

    const RED_DEFAULT_COLOR = '#ff232b';
    // 默认红色电能色带：深暗色 → 主色 → 高亮 → 浅白高光
    const RED_STOPS_DEFAULT = [
        [0.00,  36,   2,   8, 255],
        [0.14,  92,   4,  14, 255],
        [0.30, 168,   8,  22, 255],
        [0.48, 232,  16,  28, 255],
        [0.64, 255,  46,  42, 255],
        [0.80, 255, 112,  86, 255],
        [0.92, 255, 196, 176, 255],
        [1.00, 255, 244, 236, 255]
    ];
    function normalizeHex(v) {
        let s = String(v || '').trim().toLowerCase();
        if (!s) return '';
        if (s.charAt(0) !== '#') s = '#' + s;
        if (/^#[0-9a-f]{3}$/.test(s)) s = '#' + s[1] + s[1] + s[2] + s[2] + s[3] + s[3];
        return /^#[0-9a-f]{6}$/.test(s) ? s : '';
    }
    function hexToRgb(hex) {
        const n = parseInt(normalizeHex(hex).slice(1), 16);
        return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
    }
    function mixRgb(a, b, t) {
        return [
            Math.round(lerp(a[0], b[0], t)),
            Math.round(lerp(a[1], b[1], t)),
            Math.round(lerp(a[2], b[2], t))
        ];
    }
    function buildRedStops(base) {
        const c = hexToRgb(base), black = [0, 0, 0], white = [255, 255, 255];
        const mk = (t, toward) => mixRgb(c, toward, t);
        return [
            [0.00, ...mk(0.86, black), 255],
            [0.14, ...mk(0.64, black), 255],
            [0.30, ...mk(0.34, black), 255],
            [0.48, ...mk(0.09, black), 255],
            [0.64, ...mk(0.05, white), 255],
            [0.80, ...mk(0.30, white), 255],
            [0.92, ...mk(0.72, white), 255],
            [1.00, ...mk(0.95, white), 255]
        ];
    }
    function buildRedPalette(base) {
        const c = hexToRgb(base), black = [0, 0, 0], white = [255, 255, 255];
        const mk = (t, toward) => mixRgb(c, toward, t);
        return {
            bottomShadow: mk(0.78, black),
            innerStroke: mk(0.82, white),
            flashFill: mk(0.42, white),
            flashBolt: mk(0.55, white),
            tipHot: mk(0.45, white),
            tipMid: c,
            tipFade: mk(0.15, black),
            flareMid: mk(0.72, white),
            flareEnd: mk(0.28, white),
            boltEdge: mk(0.78, black),
            boltGlow: c,
            boltGlowStroke: mk(0.08, white),
            boltCore: mk(0.93, white),
            sparkCore: mk(0.88, white),
            sparkMid: mk(0.27, white),
            sparkOuter: c,
            sparkFade: mk(0.15, black)
        };
    }
    function buildLut(stops) {
        const lut = new Uint8ClampedArray(256 * 4);
        for (let i = 0; i < 256; i++) {
            const k = i / 255;
            let s = 0;
            while (s < stops.length - 2 && k > stops[s + 1][0]) s++;
            const A = stops[s], B = stops[s + 1];
            const f = clamp((k - A[0]) / (B[0] - A[0]), 0, 1);
            lut[i * 4]     = lerp(A[1], B[1], f);
            lut[i * 4 + 1] = lerp(A[2], B[2], f);
            lut[i * 4 + 2] = lerp(A[3], B[3], f);
            lut[i * 4 + 3] = lerp(A[4], B[4], f);
        }
        return lut;
    }
    const RED_LUT_DEFAULT = buildLut(RED_STOPS_DEFAULT);
    // 默认红色主题的发光、暗边、电光与火花颜色（RGB）
    const RED_PALETTE_DEFAULT = {
        bottomShadow: [60, 0, 0], innerStroke: [255, 210, 196],
        flashFill: [255, 120, 96], flashBolt: [255, 150, 130],
        tipHot: [255, 130, 108], tipMid: [255, 34, 38], tipFade: [220, 0, 20],
        flareMid: [255, 198, 178], flareEnd: [255, 90, 80],
        boltEdge: [60, 0, 6], boltGlow: [255, 40, 36], boltGlowStroke: [255, 54, 46],
        boltCore: [255, 248, 244],
        sparkCore: [255, 236, 220], sparkMid: [255, 96, 72], sparkOuter: [255, 28, 36], sparkFade: [220, 0, 20]
    };
    function rgba(c, a) {
        return 'rgba(' + c[0] + ', ' + c[1] + ', ' + c[2] + ', ' + a + ')';
    }

    function roundRectPath(ctx, x, y, w, h, r) {
        r = Math.max(0, Math.min(r, w / 2, h / 2));
        ctx.beginPath();
        ctx.moveTo(x + r, y);
        ctx.arcTo(x + w, y, x + w, y + h, r);
        ctx.arcTo(x + w, y + h, x, y + h, r);
        ctx.arcTo(x, y + h, x, y, r);
        ctx.arcTo(x, y, x + w, y, r);
        ctx.closePath();
    }

    function tracePath(ctx, pts) {
        ctx.beginPath();
        ctx.moveTo(pts[0][0], pts[0][1]);
        for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
    }

    class RedLightningBar {
        constructor(canvas, track, opts = {}) {
            this.canvas = canvas;
            this.track = track;
            this.ctx = canvas.getContext('2d');
            this.target = 0;
            this.display = 0;
            this.time = 0;
            this.res = opts.res || 0.85;
            this.active = false;
            this.color = normalizeHex(opts.color) || RED_DEFAULT_COLOR;
            this._applyColor(this.color);
            this.raf = null;
            this.lastTs = 0;
            this.cssW = 1;
            this.cssH = 1;
            this.dpr = 1;
            this.barX = 10;
            this.barY = 16;
            this.barW = 1;
            this.barH = 12;
            this.fillW = 0;
            this.bolts = [];
            this.sparks = [];
            this.nextBolt = 0.06;
            this.flash = 0;
            this.wasFull = false;
            this.lw = 0;
            this.lh = 0;
            this.img = null;

            this.oCanvas = document.createElement('canvas');
            this.octx = this.oCanvas.getContext('2d');
            this._frame = this.frame.bind(this);
            this._onResize = this.onResize.bind(this);

            if (window.ResizeObserver) {
                this.ro = new ResizeObserver(this._onResize);
                this.ro.observe(this.canvas);
                this.ro.observe(this.track);
            }
            window.addEventListener('resize', this._onResize);
        }

        setColor(color) {
            const v = normalizeHex(color) || RED_DEFAULT_COLOR;
            if (v === this.color) return;
            this.color = v;
            this._applyColor(v);
            if (this.active) this.draw();
        }

        _applyColor(color) {
            if (color === RED_DEFAULT_COLOR) {
                this.lut = RED_LUT_DEFAULT;
                this.pal = RED_PALETTE_DEFAULT;
            } else {
                this.lut = buildLut(buildRedStops(color));
                this.pal = buildRedPalette(color);
            }
        }

        onResize() {
            if (!this.active) return;
            this.resize();
        }

        resize() {
            const rect = this.canvas.getBoundingClientRect();
            const w = Math.max(1, Math.round(rect.width));
            const h = Math.max(1, Math.round(rect.height));
            if (w < 2 || h < 2) return;
            const dpr = Math.min(window.devicePixelRatio || 1, 2);
            this.cssW = w;
            this.cssH = h;
            this.dpr = dpr;
            if (this.canvas.width !== Math.round(w * dpr)) this.canvas.width = Math.round(w * dpr);
            if (this.canvas.height !== Math.round(h * dpr)) this.canvas.height = Math.round(h * dpr);

            const tRect = this.track.getBoundingClientRect();
            this.barX = tRect.left - rect.left + this.track.clientLeft;
            this.barY = tRect.top - rect.top + this.track.clientTop;
            this.barW = Math.max(1, this.track.clientWidth);
            this.barH = Math.max(1, this.track.clientHeight);

            const lw = Math.max(64, Math.round(this.barW * this.res));
            const lh = clamp(Math.round(this.barH * 1.6), 12, 36);
            if (lw !== this.lw || lh !== this.lh) {
                this.lw = lw;
                this.lh = lh;
                this.oCanvas.width = lw;
                this.oCanvas.height = lh;
                this.img = this.octx.createImageData(lw, lh);
            }
            if (this.active) this.draw();
            else this.clear();
        }

        setProgress(p, immediate) {
            this.target = clamp(+p || 0, 0, 100);
            if (immediate || !this.active) this.display = this.target;
        }

        setActive(on) {
            if (on) {
                if (this.active) return;
                this.active = true;
                this.lastTs = performance.now();
                this.resize();
                this.raf = requestAnimationFrame(this._frame);
            } else {
                if (this.raf != null) {
                    cancelAnimationFrame(this.raf);
                    this.raf = null;
                }
                this.active = false;
                this.bolts = [];
                this.sparks = [];
                this.nextBolt = 0.06;
                this.flash = 0;
                this.wasFull = false;
                this.clear();
            }
        }

        clear() {
            const ctx = this.ctx;
            if (!ctx) return;
            ctx.setTransform(1, 0, 0, 1, 0, 0);
            ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
        }

        frame(ts) {
            if (!this.active) return;
            let dt = (ts - this.lastTs) / 1000;
            this.lastTs = ts;
            if (!(dt > 0)) dt = 1 / 60;
            dt = Math.min(dt, 0.05);
            this.step(dt);
            this.raf = requestAnimationFrame(this._frame);
        }

        step(dt) {
            this.time += dt;
            this.display += (this.target - this.display) * (1 - Math.exp(-dt * 11));
            if (Math.abs(this.target - this.display) < 0.03) this.display = this.target;
            const fillW = this.barW * clamp(this.display / 100, 0, 1);
            this.updateLightning(dt, fillW);
            this.draw();
        }

        updateLightning(dt, fillW) {
            const yMid = this.barY + this.barH / 2;
            const barH = this.barH;

            for (let i = this.bolts.length - 1; i >= 0; i--) {
                const b = this.bolts[i];
                b.age += dt;
                if (b.age >= b.life) this.bolts.splice(i, 1);
            }
            for (let i = this.sparks.length - 1; i >= 0; i--) {
                const s = this.sparks[i];
                s.age += dt;
                if (s.age >= s.life) { this.sparks.splice(i, 1); continue; }
                s.x += s.vx * dt;
                s.y += s.vy * dt;
                s.vy += 75 * dt;
                s.vx *= 1 - 1.2 * dt;
            }
            this.flash = Math.max(0, this.flash - dt * 6.5);

            if (fillW >= this.barW * 0.995 && !this.wasFull && this.display >= 99.5) {
                this.wasFull = true;
                this.flash = 1;
                const tipX = this.barX + fillW;
                for (let i = 0; i < 26; i++) {
                    const ang = Math.PI + Math.random() * Math.PI;
                    const sp = 40 + Math.random() * 120;
                    this.sparks.push({
                        x: tipX + (Math.random() - 0.5) * 4,
                        y: yMid + (Math.random() - 0.5) * barH * 0.6,
                        vx: Math.cos(ang) * sp,
                        vy: Math.sin(ang) * sp * 0.55,
                        age: 0,
                        life: 0.2 + Math.random() * 0.28,
                        size: 0.6 + Math.random() * 1.1
                    });
                }
            } else if (this.display < 94) {
                this.wasFull = false;
            }

            if (fillW < 24) { this.nextBolt = 0.04; return; }
            this.nextBolt -= dt;
            if (this.nextBolt > 0) return;

            this.nextBolt = 0.045 + Math.random() * 0.105;
            const small = Math.min(fillW - 10, 48);
            const big = Math.min(fillW - 8, 230);
            const len = small + Math.random() * Math.max(0, big - small);
            const x0 = this.barX + 5 + Math.random() * Math.max(1, fillW - len - 10);
            const x1 = Math.min(this.barX + fillW - 5, x0 + len);
            const isBig = Math.random() < 0.28;

            const bolt = {
                x0, x1,
                y0: yMid + (Math.random() - 0.5) * barH * 0.32,
                y1: yMid + (Math.random() - 0.5) * barH * 0.32,
                amp: (isBig ? barH * 0.56 : barH * 0.36) + Math.random() * (isBig ? barH * 0.22 : barH * 0.18),
                width: isBig ? 2.0 : 1.3,
                age: 0,
                life: isBig ? 0.14 + Math.random() * 0.14 : 0.07 + Math.random() * 0.10,
                seed: Math.random() * 1000,
                branches: []
            };
            const nb = Math.random() < 0.62 ? (Math.random() < 0.36 ? 2 : 1) : 0;
            for (let i = 0; i < nb; i++) {
                bolt.branches.push({
                    at: 0.22 + Math.random() * 0.56,
                    len: (isBig ? 12 : 7) + Math.random() * 9,
                    dir: Math.random() < 0.5 ? -1 : 1,
                    tilt: (Math.random() - 0.5) * 1.3
                });
            }
            this.bolts.push(bolt);
            if (isBig) this.flash = Math.min(1, this.flash + 0.75);

            const ns = isBig ? 8 : 4;
            for (let i = 0; i < ns; i++) {
                const px = lerp(x0, x1, Math.random());
                this.sparks.push({
                    x: px,
                    y: yMid + (Math.random() - 0.5) * barH * 0.7,
                    vx: (Math.random() - 0.5) * 160,
                    vy: -18 - Math.random() * 72,
                    age: 0,
                    life: 0.18 + Math.random() * 0.24,
                    size: 0.6 + Math.random() * 1.0
                });
            }
        }

        buildField() {
            const lw = this.lw, lh = this.lh, img = this.img, t = this.time;
            const data = img.data;
            let q = 0;
            for (let y = 0; y < lh; y++) {
                const vv = (y + 0.5) / lh;
                for (let x = 0; x < lw; x++, q += 4) {
                    const u = (x + 0.5) / lw;
                    // 横向拉伸的多层快速噪声：条身内翻滚的红色等离子热流
                    const n1 = vnoise(u * 4.8 - t * 0.85 + 2.3, vv * 1.8 + t * 1.25 + 7.1);
                    const n2 = vnoise(u * 11.5 - t * 1.80 + 6.7, vv * 3.4 - t * 1.90 + 3.4);
                    const n3 = vnoise(u * 26.0 - t * 3.20 + 1.4, vv * 6.2 + t * 2.80 + 9.2);
                    const n4 = vnoise(u * 52.0 - t * 5.00 + 8.1, vv * 10.5 - t * 4.00 + 5.6);
                    let n = n1 * 0.42 + n2 * 0.27 + n3 * 0.19 + n4 * 0.12;
                    n = clamp((n - 0.5) * 2.7 + 0.5, 0, 1);

                    // 左端深红 → 右端亮红，叠加湍流与高亮丝
                    let k = 0.20 + u * 0.42 + (n - 0.5) * 0.78;
                    const hi = Math.pow(clamp((n - 0.56) / 0.44, 0, 1), 1.5);
                    k += hi * 0.34;
                    if (k < 0) k = 0; else if (k > 1) k = 1;

                    const qi = ((k * 255) | 0) << 2;
                    data[q]     = this.lut[qi];
                    data[q + 1] = this.lut[qi + 1];
                    data[q + 2] = this.lut[qi + 2];
                    data[q + 3] = 255;
                }
            }
            this.octx.putImageData(img, 0, 0);
        }

        draw() {
            if (!this.active || !this.img) return;
            this.buildField();

            const ctx = this.ctx;
            const W = this.canvas.width, H = this.canvas.height, dpr = this.dpr;
            ctx.setTransform(1, 0, 0, 1, 0, 0);
            ctx.globalCompositeOperation = 'source-over';
            ctx.globalAlpha = 1;
            ctx.clearRect(0, 0, W, H);
            ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
            ctx.imageSmoothingEnabled = true;
            ctx.imageSmoothingQuality = 'high';

            const x = this.barX, y = this.barY, w = this.barW, h = this.barH, r = h / 2;
            const p = clamp(this.display / 100, 0, 1);
            const fillW = w * p;
            this.fillW = fillW;

            if (fillW > 0.5) {
                ctx.save();
                roundRectPath(ctx, x, y, fillW, h, r);
                ctx.clip();

                // 红色热流纹理
                ctx.drawImage(this.oCanvas, x, y, w, h);

                // 顶部玻璃高光 + 底部内阴影
                const hg = ctx.createLinearGradient(0, y, 0, y + h);
                hg.addColorStop(0.00, 'rgba(255, 255, 255, 0.30)');
                hg.addColorStop(0.32, 'rgba(255, 255, 255, 0.08)');
                hg.addColorStop(0.58, 'rgba(255, 255, 255, 0)');
                hg.addColorStop(0.86, rgba(this.pal.bottomShadow, 0));
                hg.addColorStop(1.00, rgba(this.pal.bottomShadow, 0.42));
                ctx.fillStyle = hg;
                ctx.fillRect(x, y, fillW, h);

                // 大闪电瞬时曝光
                if (this.flash > 0.02) {
                    ctx.globalCompositeOperation = 'lighter';
                    ctx.fillStyle = rgba(this.pal.flashFill, (this.flash * 0.16).toFixed(3));
                    ctx.fillRect(x, y, fillW, h);
                    ctx.globalCompositeOperation = 'source-over';
                }

                // 电弧（裁剪在填充胶囊内）
                this.drawBolts(ctx);

                // 填充胶囊内描边
                roundRectPath(ctx, x, y, fillW, h, r);
                ctx.lineWidth = 1;
                ctx.strokeStyle = rgba(this.pal.innerStroke, 0.34);
                ctx.stroke();
                ctx.restore();

                // 前端电光：白热核心 + 红色光晕 + 竖向小光束
                const tipX = x + fillW;
                const midY = y + h / 2;
                const tipR = Math.max(10, h * 2.1);
                ctx.save();
                ctx.globalCompositeOperation = 'lighter';
                const g = ctx.createRadialGradient(tipX, midY, 0, tipX, midY, tipR);
                g.addColorStop(0.00, 'rgba(255, 255, 250, 0.82)');
                g.addColorStop(0.22, rgba(this.pal.tipHot, 0.70));
                g.addColorStop(0.52, rgba(this.pal.tipMid, 0.32));
                g.addColorStop(1.00, rgba(this.pal.tipFade, 0));
                ctx.fillStyle = g;
                ctx.beginPath();
                ctx.arc(tipX, midY, tipR, 0, Math.PI * 2);
                ctx.fill();

                ctx.globalAlpha = 0.55;
                const fg = ctx.createLinearGradient(tipX, midY - tipR * 0.9, tipX, midY + tipR * 0.9);
                fg.addColorStop(0.00, rgba(this.pal.flareEnd, 0));
                fg.addColorStop(0.50, rgba(this.pal.flareMid, 0.88));
                fg.addColorStop(1.00, rgba(this.pal.flareEnd, 0));
                ctx.fillStyle = fg;
                ctx.fillRect(tipX - 0.8, midY - tipR * 0.9, 1.6, tipR * 1.8);
                ctx.restore();
            }

            this.drawSparks(ctx);
            ctx.globalCompositeOperation = 'source-over';
            ctx.globalAlpha = 1;
        }

        drawBolts(ctx) {
            if (!this.bolts.length) return;
            const fillW = this.fillW;
            ctx.save();
            ctx.lineCap = 'round';
            ctx.lineJoin = 'round';

            if (this.flash > 0.02 && fillW > 0.5) {
                ctx.globalCompositeOperation = 'lighter';
                ctx.fillStyle = rgba(this.pal.flashBolt, (this.flash * 0.14).toFixed(3));
                ctx.fillRect(this.barX, this.barY, fillW, this.barH);
                ctx.globalCompositeOperation = 'source-over';
            }

            for (const b of this.bolts) {
                const k = b.age / b.life;
                let a = k < 0.12 ? k / 0.12 : Math.pow(1 - (k - 0.12) / 0.88, 1.4);
                a *= 0.62 + 0.38 * Math.abs(Math.sin(b.seed + b.age * 90));
                if (a < 0.05) continue;
                this.strokeBolt(ctx, b, a);
            }
            ctx.restore();
        }

        strokeBolt(ctx, b, alpha) {
            const stepN = Math.floor(b.age * 60);
            let s = (Math.floor(b.seed) * 9301 + stepN * 49297 + 233) % 233280;
            const rnd = () => { s = (s * 9301 + 49297) % 233280; return s / 233280; };

            const n = Math.max(6, Math.round((b.x1 - b.x0) / 7));
            const pts = new Array(n + 1);
            for (let i = 0; i <= n; i++) {
                const t = i / n;
                const env = Math.pow(Math.sin(Math.PI * t), 0.55);
                let dy = (rnd() - 0.5) * 2 * b.amp * env;
                if (rnd() < 0.18) dy *= 1.8;
                pts[i] = [lerp(b.x0, b.x1, t), lerp(b.y0, b.y1, t) + dy];
            }

            const paths = [pts];
            for (const br of b.branches) {
                const idx = Math.max(1, Math.min(n - 1, Math.round(br.at * n)));
                const bx = pts[idx][0], by = pts[idx][1];
                const ex = bx + br.dir * br.len;
                const ey = by + br.tilt * br.len * 0.45 + (rnd() - 0.5) * 8;
                const bp = [[bx, by]];
                const bn = 4;
                for (let i = 1; i <= bn; i++) {
                    const t = i / bn;
                    bp.push([lerp(bx, ex, t) + (rnd() - 0.5) * 3, lerp(by, ey, t) + (rnd() - 0.5) * 7]);
                }
                paths.push(bp);
            }

            ctx.save();
            // ① 深色暗边：让电弧在亮色底上仍有清晰轮廓
            for (const path of paths) {
                ctx.strokeStyle = rgba(this.pal.boltEdge, (alpha * 0.62).toFixed(3));
                ctx.lineWidth = b.width * 2.8;
                tracePath(ctx, path);
                ctx.stroke();
            }
            // ② 主题色光晕（叠加提亮）
            ctx.save();
            ctx.globalCompositeOperation = 'lighter';
            ctx.shadowColor = rgba(this.pal.boltGlow, (alpha * 0.95).toFixed(3));
            ctx.shadowBlur = 9;
            for (const path of paths) {
                ctx.strokeStyle = rgba(this.pal.boltGlowStroke, (alpha * 0.52).toFixed(3));
                ctx.lineWidth = b.width * 4.0;
                tracePath(ctx, path);
                ctx.stroke();
            }
            ctx.restore();

            // ③ 白热亮芯
            for (const path of paths) {
                ctx.strokeStyle = rgba(this.pal.boltCore, (alpha * 0.98).toFixed(3));
                ctx.lineWidth = b.width;
                tracePath(ctx, path);
                ctx.stroke();
                ctx.strokeStyle = 'rgba(255, 255, 255, ' + (alpha * 0.95).toFixed(3) + ')';
                ctx.lineWidth = Math.max(0.55, b.width * 0.42);
                tracePath(ctx, path);
                ctx.stroke();
            }
            ctx.restore();
        }

        drawSparks(ctx) {
            if (!this.sparks.length) return;
            ctx.save();
            for (const sp of this.sparks) {
                const k = sp.age / sp.life;
                const a = Math.pow(1 - k, 1.5);
                const r = sp.size * 5.2;
                const g = ctx.createRadialGradient(sp.x, sp.y, 0, sp.x, sp.y, r);
                g.addColorStop(0.00, rgba(this.pal.sparkCore, (a * 0.95).toFixed(3)));
                g.addColorStop(0.30, rgba(this.pal.sparkMid, (a * 0.92).toFixed(3)));
                g.addColorStop(0.62, rgba(this.pal.sparkOuter, (a * 0.48).toFixed(3)));
                g.addColorStop(1.00, rgba(this.pal.sparkFade, 0));
                ctx.fillStyle = g;
                ctx.beginPath();
                ctx.arc(sp.x, sp.y, r, 0, Math.PI * 2);
                ctx.fill();
            }
            ctx.restore();
        }
    }

    root.RedLightningBar = RedLightningBar;
})(typeof window !== 'undefined' ? window : this);