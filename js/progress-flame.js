// progress-flame.js —— 火焰进度条（Canvas 2D 火箭喷射尾焰，默认蓝色，可自定义颜色）
// 从独立示例移植，适配插件底部细进度条：仅当进度条处于 animate 状态时运行动画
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

    const DEFAULT_COLOR = '#2a7dff';
    // 默认冷焰色带：亮度 → RGBA 的 256 级查找表
    const DEFAULT_STOPS = [
        [0.00,   2,   8,  40,   0],
        [0.14,  10,  42, 168, 120],
        [0.34,  24,  98, 255, 235],
        [0.56,  42, 164, 255, 255],
        [0.78,  92, 208, 255, 255],
        [1.00, 226, 246, 255, 255]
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
    function rgba(c, a) {
        return 'rgba(' + c[0] + ', ' + c[1] + ', ' + c[2] + ', ' + a + ')';
    }
    function buildStops(color) {
        if (color === DEFAULT_COLOR) return DEFAULT_STOPS;
        const c = hexToRgb(color), black = [0, 0, 0], white = [255, 255, 255];
        return [
            [0.00, mixRgb(c, black, 0.92)[0], mixRgb(c, black, 0.92)[1], mixRgb(c, black, 0.92)[2], 0],
            [0.14, mixRgb(c, black, 0.58)[0], mixRgb(c, black, 0.58)[1], mixRgb(c, black, 0.58)[2], 120],
            [0.34, mixRgb(c, black, 0.18)[0], mixRgb(c, black, 0.18)[1], mixRgb(c, black, 0.18)[2], 235],
            [0.56, mixRgb(c, white, 0.12)[0], mixRgb(c, white, 0.12)[1], mixRgb(c, white, 0.12)[2], 255],
            [0.78, mixRgb(c, white, 0.48)[0], mixRgb(c, white, 0.48)[1], mixRgb(c, white, 0.48)[2], 255],
            [1.00, mixRgb(c, white, 0.88)[0], mixRgb(c, white, 0.88)[1], mixRgb(c, white, 0.88)[2], 255]
        ];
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

    class RocketFlameBar {
        constructor(canvas, track, opts = {}) {
            this.canvas = canvas;
            this.track = track;
            this.ctx = canvas.getContext('2d');
            this.target = 0;
            this.display = 0;
            this.time = 0;
            this.res = opts.res || 0.72;
            this.color = normalizeHex(opts.color) || DEFAULT_COLOR;
            this.stops = buildStops(this.color);
            this.lut = buildLut(this.stops);
            this.parts = [];
            this.emitAcc = 0;
            this.wasFull = false;
            this.active = false;
            this.raf = null;
            this.lastTs = 0;
            this.cssW = 1;
            this.cssH = 1;
            this.dpr = 1;
            this.trackLeft = 64;
            this.trackW = 1;
            this.trackH = 14;
            this.Rmax = 14.7;
            this.lw = 0;
            this.lh = 0;
            this.img = null;

            this.oCanvas = document.createElement('canvas');
            this.octx = this.oCanvas.getContext('2d');
            this.bCanvas = document.createElement('canvas');
            this.bctx = this.bCanvas.getContext('2d');
            this.sprite = this.makeSprite();
            this._frame = this.frame.bind(this);
            this._onResize = this.onResize.bind(this);

            if (window.ResizeObserver) {
                this.ro = new ResizeObserver(this._onResize);
                this.ro.observe(this.canvas);
                this.ro.observe(this.track);
            }
            window.addEventListener('resize', this._onResize);
        }

        makeSprite() {
            const s = 64;
            const c = document.createElement('canvas');
            c.width = c.height = s;
            const g = c.getContext('2d');
            const grad = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
            if (this.color === DEFAULT_COLOR) {
                grad.addColorStop(0.00, 'rgba(255,255,255,1)');
                grad.addColorStop(0.22, 'rgba(170,235,255,0.95)');
                grad.addColorStop(0.50, 'rgba(50,140,255,0.45)');
                grad.addColorStop(1.00, 'rgba(20,60,200,0)');
            } else {
                const base = hexToRgb(this.color);
                const hot = mixRgb(base, [255, 255, 255], 0.55);
                const outer = mixRgb(base, [0, 0, 0], 0.45);
                grad.addColorStop(0.00, 'rgba(255,255,255,1)');
                grad.addColorStop(0.22, rgba(hot, 0.95));
                grad.addColorStop(0.50, rgba(base, 0.45));
                grad.addColorStop(1.00, rgba(outer, 0));
            }
            g.fillStyle = grad;
            g.fillRect(0, 0, s, s);
            return c;
        }

        setColor(color) {
            const v = normalizeHex(color) || DEFAULT_COLOR;
            if (v === this.color) return;
            this.color = v;
            this.stops = buildStops(v);
            this.lut = buildLut(this.stops);
            this.sprite = this.makeSprite();
            if (this.active) this.draw();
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
            this.trackLeft = Math.max(0, tRect.left - rect.left + this.track.clientLeft);
            this.trackW = this.track.clientWidth;
            this.trackH = this.track.clientHeight;
            this.Rmax = clamp(this.trackH * 1.05, 10, 19);

            const lw = Math.max(64, Math.round(w * this.res));
            const lh = Math.max(32, Math.round(h * this.res));
            if (lw !== this.lw || lh !== this.lh) {
                this.lw = lw;
                this.lh = lh;
                this.oCanvas.width = lw;
                this.oCanvas.height = lh;
                this.bCanvas.width = lw;
                this.bCanvas.height = lh;
                this.img = this.octx.createImageData(lw, lh);
            }
            this.draw();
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
                this.parts = [];
                this.emitAcc = 0;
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

        get nx() { return this.trackLeft + (this.display / 100) * this.trackW; }
        get ny() { return this.cssH / 2; }
        get jetLen() { return Math.max(24, this.trackLeft - 4); }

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
            this.emitSparks(dt);
            this.stepSparks(dt);
            this.draw();
        }

        spawn(x, y, o = {}) {
            if (this.parts.length > 260) return;
            this.parts.push({
                x, y,
                vx: o.vx != null ? o.vx : 160,
                vy: o.vy != null ? o.vy : 0,
                life: 0,
                max: o.max != null ? o.max : 0.5,
                size: o.size != null ? o.size : 1.2,
                seed: Math.random() * 100
            });
        }

        emitSparks(dt) {
            const prog = this.display;
            if (prog < 0.4) return;
            const nx = this.nx, ny = this.ny, R = this.Rmax;
            const L = this.jetLen * 0.9;

            this.emitAcc += dt * (50 + 70 * (prog / 100));
            if (this.emitAcc > 14) this.emitAcc = 14;
            while (this.emitAcc >= 1) {
                this.emitAcc -= 1;
                const along = Math.pow(Math.random(), 0.8) * L * 0.75;
                const sy = ny + (Math.random() - 0.5) * R * 1.1 * (0.35 + Math.random() * 0.65);
                this.spawn(nx - 3 - along, sy, {
                    vx: -(100 + Math.random() * 190),
                    vy: (Math.random() - 0.5) * 60 + (Math.random() < 0.3 ? -30 : 0),
                    max: 0.28 + Math.random() * 0.5,
                    size: 0.55 + Math.random() * 1.3
                });
            }

            if (prog >= 99.6 && !this.wasFull) {
                this.wasFull = true;
                for (let i = 0; i < 80; i++) {
                    this.spawn(nx - 2, ny + (Math.random() - 0.5) * R * 1.2, {
                        vx: -(140 + Math.random() * 300),
                        vy: (Math.random() - 0.5) * 120,
                        max: 0.4 + Math.random() * 0.65,
                        size: 0.7 + Math.random() * 1.7
                    });
                }
            } else if (prog < 94) {
                this.wasFull = false;
            }
        }

        stepSparks(dt) {
            const parts = this.parts;
            for (let i = parts.length - 1; i >= 0; i--) {
                const p = parts[i];
                p.life += dt;
                if (p.life >= p.max || p.x < 1 || p.x > this.cssW - 1) { parts.splice(i, 1); continue; }
                p.vx *= 1 - 2.2 * dt;
                p.vy += Math.sin(p.seed + p.life * 16) * 90 * dt;
                p.x += p.vx * dt;
                p.y += p.vy * dt;
            }
        }

        draw() {
            if (!this.active || !this.img) return;
            const lw = this.lw, lh = this.lh, img = this.img, res = this.res, t = this.time;
            const cssW = this.cssW, cssH = this.cssH;
            const data = img.data;
            data.fill(0);

            const prog = this.display;
            const nx = this.trackLeft + (prog / 100) * this.trackW;
            const ny = cssH / 2;
            const Lmax = this.jetLen;
            const Rmax = this.Rmax;

            if (prog > 0.2) {
                const L = Lmax * (0.84 + 0.10 * Math.sin(t * 12.3) + 0.06 * Math.sin(t * 27.7 + 1.3));
                const padY = Rmax * 1.9;
                const x0 = Math.max(0, Math.floor((nx - L - 8) * res));
                const x1 = Math.min(lw - 1, Math.ceil((nx + 3) * res));
                const y0 = Math.max(0, Math.floor((ny - padY) * res));
                const y1 = Math.min(lh - 1, Math.ceil((ny + padY) * res));

                for (let py = y0; py <= y1; py++) {
                    const dy = py / res - ny;
                    let q = (py * lw + x0) * 4;
                    for (let px = x0; px <= x1; px++, q += 4) {
                        const dx = nx - px / res;
                        if (dx < -3 || dx > L + 4) continue;
                        const s = clamp(dx / L, 0, 1);

                        const shape = 0.34 + 0.66 * Math.sin(Math.PI * Math.pow(s, 0.62));
                        const R = Rmax * shape;
                        const rn = Math.abs(dy) / R;
                        if (rn > 1.8) continue;

                        const n1 = vnoise(dx * 0.045 - t * 9.0 + 3.1, dy * 0.075 + 8.3);
                        const n2 = vnoise(dx * 0.100 - t * 17.0 + 9.7, dy * 0.16 + 2.4);
                        const n3 = vnoise(dx * 0.220 - t * 30.0 + 5.2, dy * 0.34 + 6.8);
                        const n = n1 * 0.52 + n2 * 0.31 + n3 * 0.17;

                        let field = n * 1.58 - rn * 0.95 - (0.05 + 0.50 * Math.pow(s, 1.35));
                        field += Math.exp(-s * 20) * 0.55;

                        const core = Math.exp(-rn * rn * 5.0) * Math.max(0, 0.55 + 0.45 * Math.cos(s * 30 - t * 4.0)) * (1 - s * 0.45);
                        field += core * 0.12 * (1 - Math.exp(-s * 40));

                        if (field <= 0) continue;

                        let k = field * 1.10;
                        if (k > 1) k = 1;
                        k = k * 0.82 + (k * k * (3 - 2 * k)) * 0.18;

                        const qi = ((k * 255) | 0) << 2;
                        data[q]     = this.lut[qi];
                        data[q + 1] = this.lut[qi + 1];
                        data[q + 2] = this.lut[qi + 2];
                        data[q + 3] = this.lut[qi + 3];
                    }
                }
            }
            this.octx.putImageData(img, 0, 0);

            const ctx = this.ctx;
            const W = this.canvas.width, H = this.canvas.height;
            const dpr = this.dpr;
            ctx.setTransform(1, 0, 0, 1, 0, 0);
            ctx.globalCompositeOperation = 'source-over';
            ctx.globalAlpha = 1;
            ctx.clearRect(0, 0, W, H);
            ctx.imageSmoothingEnabled = true;
            ctx.imageSmoothingQuality = 'high';

            ctx.drawImage(this.oCanvas, 0, 0, W, H);

            const bctx = this.bctx;
            bctx.setTransform(1, 0, 0, 1, 0, 0);
            bctx.clearRect(0, 0, lw, lh);
            bctx.filter = 'blur(2px)';
            bctx.drawImage(this.oCanvas, 0, 0);
            bctx.filter = 'none';
            ctx.globalCompositeOperation = 'lighter';
            ctx.globalAlpha = 0.46;
            ctx.drawImage(this.bCanvas, 0, 0, W, H);

            bctx.clearRect(0, 0, lw, lh);
            bctx.filter = 'blur(7px)';
            bctx.drawImage(this.oCanvas, 0, 0);
            bctx.filter = 'none';
            ctx.globalAlpha = 0.30;
            ctx.drawImage(this.bCanvas, 0, 0, W, H);

            ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
            ctx.globalCompositeOperation = 'lighter';
            ctx.globalAlpha = 1;

            if (prog > 0.2) {
                const glowR = Rmax * 1.25;
                const g = ctx.createRadialGradient(nx, ny, 0, nx, ny, glowR);
                if (this.color === DEFAULT_COLOR) {
                    g.addColorStop(0.00, 'rgba(255,255,255,0.70)');
                    g.addColorStop(0.20, 'rgba(140,230,255,0.55)');
                    g.addColorStop(0.50, 'rgba(46,136,255,0.28)');
                    g.addColorStop(1.00, 'rgba(20,60,200,0)');
                } else {
                    const base = hexToRgb(this.color);
                    const hot = mixRgb(base, [255, 255, 255], 0.55);
                    const outer = mixRgb(base, [0, 0, 0], 0.45);
                    g.addColorStop(0.00, 'rgba(255,255,255,0.70)');
                    g.addColorStop(0.20, rgba(hot, 0.55));
                    g.addColorStop(0.50, rgba(base, 0.28));
                    g.addColorStop(1.00, rgba(outer, 0));
                }
                ctx.fillStyle = g;
                ctx.beginPath();
                ctx.arc(nx, ny, glowR, 0, Math.PI * 2);
                ctx.fill();
            }

            for (const p of this.parts) {
                const age = p.life / p.max;
                let a = age < 0.08 ? age / 0.08 : Math.pow(1 - (age - 0.08) / 0.92, 1.5);
                a *= 0.86 + 0.14 * Math.sin(p.seed * 7 + p.life * 30);
                const r = p.size * (1 - age * 0.5) * 4.2;
                ctx.globalAlpha = clamp(a, 0, 1) * 0.92;
                ctx.drawImage(this.sprite, p.x - r, p.y - r, r * 2, r * 2);
            }
            ctx.globalAlpha = 1;
            ctx.globalCompositeOperation = 'source-over';
        }
    }

    root.RocketFlameBar = RocketFlameBar;
})(typeof window !== 'undefined' ? window : this);