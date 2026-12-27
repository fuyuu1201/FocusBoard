const zlib = require('zlib');

function crc32(buf) {
    let c = 0xffffffff;
    for (let i = 0; i < buf.length; i++) {
        c ^= buf[i];
        for (let j = 0; j < 8; j++) {
            c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0);
        }
    }
    return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(tag, data) {
    const tagBuf = Buffer.from(tag, 'ascii');
    const lenBuf = Buffer.alloc(4);
    lenBuf.writeUInt32BE(data.length, 0);
    const crcBuf = Buffer.alloc(4);
    crcBuf.writeUInt32BE(crc32(Buffer.concat([tagBuf, data])), 0);
    return Buffer.concat([lenBuf, tagBuf, data, crcBuf]);
}

function createTestPng(width = 160, height = 110) {
    const raw = [];
    for (let y = 0; y < height; y++) {
        raw.push(0);
        for (let x = 0; x < width; x++) {
            const r = Math.min(255, Math.floor(110 + (110 * x) / width));
            const g = Math.min(255, Math.floor(95 + (75 * (height - y)) / height));
            const b = Math.min(255, Math.floor(72 + (60 * y) / height));
            raw.push(r, g, b);
        }
    }
    const ihdr = Buffer.alloc(13);
    ihdr.writeUInt32BE(width, 0);
    ihdr.writeUInt32BE(height, 4);
    ihdr[8] = 8; // bit depth
    ihdr[9] = 2; // RGB
    const idat = zlib.deflateSync(Buffer.from(raw));
    return Buffer.concat([
        Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
        pngChunk('IHDR', ihdr),
        pngChunk('IDAT', idat),
        pngChunk('IEND', Buffer.alloc(0))
    ]);
}

function lzwMin(indices, minCodeSize = 2) {
    const clear = 1 << minCodeSize;
    const eoi = clear + 1;
    const bits = [];
    const emit = (code, width) => {
        for (let i = 0; i < width; i++) bits.push((code >> i) & 1);
    };
    const width = minCodeSize + 1;
    emit(clear, width);
    for (const idx of indices) emit(idx, width);
    emit(eoi, width);
    const out = [];
    for (let i = 0; i < bits.length; i += 8) {
        let byte = 0;
        for (let b = 0; b < 8; b++) {
            if (i + b < bits.length && bits[i + b]) byte |= 1 << b;
        }
        out.push(byte);
    }
    const blocks = [minCodeSize];
    for (let i = 0; i < out.length; i += 255) {
        const sub = out.slice(i, i + 255);
        blocks.push(sub.length, ...sub);
    }
    blocks.push(0);
    return Buffer.from(blocks);
}

function createTestGif(width = 80, height = 56) {
    const parts = [Buffer.from('GIF89a', 'ascii')];
    const lsd = Buffer.alloc(7);
    lsd.writeUInt16LE(width, 0);
    lsd.writeUInt16LE(height, 2);
    lsd[4] = 0b10010001; // GCT flag + 4 colors
    parts.push(lsd);
    parts.push(Buffer.from([28, 24, 20, 218, 138, 72, 86, 122, 88, 240, 228, 204]));
    parts.push(Buffer.from([0x21, 0xff, 0x0b, ...Buffer.from('NETSCAPE2.0'), 0x03, 0x01, 0x00, 0x00, 0x00]));

    for (let f = 0; f < 2; f++) {
        const gce = Buffer.from([0x21, 0xf9, 0x04, 0x04, 50, 0, 0, 0]);
        const desc = Buffer.alloc(10);
        desc[0] = 0x2c;
        desc.writeUInt16LE(width, 5);
        desc.writeUInt16LE(height, 7);
        const pixels = [];
        for (let y = 0; y < height; y++) {
            for (let x = 0; x < width; x++) {
                if ((f === 0 && x < width / 2) || (f === 1 && x >= width / 2)) {
                    pixels.push(f === 0 ? 1 : 2);
                } else {
                    pixels.push(0);
                }
            }
        }
        parts.push(gce, desc, lzwMin(pixels, 2));
    }
    parts.push(Buffer.from([0x3b]));
    return Buffer.concat(parts);
}

function createTestWav(durationSec = 0.25, sampleRate = 8000) {
    const numSamples = Math.floor(durationSec * sampleRate);
    const dataSize = numSamples * 2;
    const buf = Buffer.alloc(44 + dataSize);
    buf.write('RIFF', 0);
    buf.writeUInt32LE(36 + dataSize, 4);
    buf.write('WAVE', 8);
    buf.write('fmt ', 12);
    buf.writeUInt32LE(16, 16);
    buf.writeUInt16LE(1, 20); // PCM
    buf.writeUInt16LE(1, 22); // mono
    buf.writeUInt32LE(sampleRate, 24);
    buf.writeUInt32LE(sampleRate * 2, 28);
    buf.writeUInt16LE(2, 32);
    buf.writeUInt16LE(16, 34);
    buf.write('data', 36);
    buf.writeUInt32LE(dataSize, 40);
    for (let i = 0; i < numSamples; i++) {
        buf.writeInt16LE(Math.round(Math.sin((2 * Math.PI * 440 * i) / sampleRate) * 4000), 44 + i * 2);
    }
    return buf;
}

function createMaliciousSvg() {
    return Buffer.from(
        `<svg xmlns="http://www.w3.org/2000/svg" onload="window.__xss=true;alert(1)"><script>alert(1)</script><rect width="100" height="100"/></svg>`,
        'utf-8'
    );
}

function attachStrictMonitors(page) {
    const consoleErrors = [];
    const pageErrors = [];
    const cspViolations = [];
    const dialogs = [];
    const failedRequests = [];

    page.on('console', (msg) => {
        if (msg.type() === 'error') {
            consoleErrors.push(msg.text());
        }
    });
    page.on('pageerror', (err) => {
        pageErrors.push(err.message);
    });
    page.on('dialog', async (dialog) => {
        dialogs.push(dialog.message());
        await dialog.dismiss();
    });
    page.on('requestfailed', (req) => {
        const url = req.url();
        // Allow external Google Fonts to fail only if offline in CI/local
        if (url.startsWith('http://127.0.0.1:4189')) {
            failedRequests.push(`${url}: ${req.failure()?.errorText}`);
        }
    });
    page.addInitScript(() => {
        window.__cspViolations = [];
        document.addEventListener('securitypolicyviolation', (e) => {
            window.__cspViolations.push(`${e.violatedDirective}: ${e.blockedURI}`);
        });
    });

    return {
        async assertClean() {
            const seenCsp = await page.evaluate(() => window.__cspViolations || []);
            cspViolations.push(...seenCsp);
            return { consoleErrors, pageErrors, cspViolations, dialogs, failedRequests };
        }
    };
}

module.exports = {
    createTestPng,
    createTestGif,
    createTestWav,
    createMaliciousSvg,
    attachStrictMonitors
};
