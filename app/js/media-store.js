window.WorkApp = window.WorkApp || {};

(() => {
    const DB_NAME = 'focusboard_media_v1';
    const STORE_NAME = 'blobs';
    const DB_VERSION = 1;
    const MAX_PHOTO_DIM = 1200;
    const MAX_BLOB_BYTES = 30 * 1024 * 1024; // 30 MB per image/GIF safety limit

    const ALLOWED_MIME = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif']);
    const BLOCKED_EXT_RE = /\.(svg|svgz|html?|xhtml|xml|js|mjs|cjs|css|php|exe|sh)$/i;
    const DATA_URL_RE = /^data:(image\/(?:png|jpeg|webp|gif));base64,([A-Za-z0-9+/=]+)$/;

    let dbPromise = null;

    const openDB = () => {
        if (dbPromise) return dbPromise;
        dbPromise = new Promise((resolve, reject) => {
            if (!window.indexedDB) {
                reject(new Error('IndexedDB unavailable'));
                return;
            }
            const req = indexedDB.open(DB_NAME, DB_VERSION);
            req.onupgradeneeded = () => {
                const db = req.result;
                if (!db.objectStoreNames.contains(STORE_NAME)) {
                    db.createObjectStore(STORE_NAME, { keyPath: 'id' });
                }
            };
            req.onsuccess = () => resolve(req.result);
            req.onerror = () => reject(req.error || new Error('IndexedDB open failed'));
        });
        return dbPromise;
    };

    const runTx = async (mode, fn) => {
        const db = await openDB();
        return new Promise((resolve, reject) => {
            const tx = db.transaction(STORE_NAME, mode);
            const store = tx.objectStore(STORE_NAME);
            const req = fn(store);
            tx.oncomplete = () => resolve(req?.result);
            tx.onerror = () => reject(tx.error || new Error('IndexedDB tx failed'));
            tx.onabort = () => reject(tx.error || new Error('IndexedDB tx aborted'));
        });
    };

    const putBlob = async (id, blob) => {
        if (!id || !(blob instanceof Blob)) return;
        const mime = String(blob.type || '').toLowerCase();
        if (!ALLOWED_MIME.has(mime)) return;
        const buffer = await blob.arrayBuffer();
        const data = new Uint8Array(buffer);
        await runTx('readwrite', (store) => store.put({ id, data, mime, updatedAt: Date.now() }));
    };

    const getBlob = async (id) => {
        if (!id) return null;
        try {
            const record = await runTx('readonly', (store) => store.get(id));
            if (!record) return null;
            if (record.data instanceof Uint8Array || record.data instanceof ArrayBuffer) {
                return new Blob([record.data], { type: record.mime || 'image/png' });
            }
            if (record.blob instanceof Blob) {
                return record.blob;
            }
            return null;
        } catch {
            return null;
        }
    };

    const deleteBlob = async (id) => {
        if (!id) return;
        try {
            await runTx('readwrite', (store) => store.delete(id));
        } catch {
            // ignore cleanup errors
        }
    };

    const getAllKeys = async () => {
        try {
            const db = await openDB();
            return new Promise((resolve) => {
                const tx = db.transaction(STORE_NAME, 'readonly');
                const req = tx.objectStore(STORE_NAME).getAllKeys();
                req.onsuccess = () => resolve(Array.isArray(req.result) ? req.result : []);
                req.onerror = () => resolve([]);
            });
        } catch {
            return [];
        }
    };

    const pruneOrphans = async (validIdsSet) => {
        try {
            const keys = await getAllKeys();
            const deletes = keys
                .filter((k) => !validIdsSet.has(k))
                .map((k) => deleteBlob(k));
            await Promise.all(deletes);
        } catch {
            // ignore
        }
    };

    const detectMagicMime = (bytes) => {
        if (!bytes || bytes.length < 12) return null;
        // PNG: 89 50 4E 47 0D 0A 1A 0A
        if (
            bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4E && bytes[3] === 0x47 &&
            bytes[4] === 0x0D && bytes[5] === 0x0A && bytes[6] === 0x1A && bytes[7] === 0x0A
        ) {
            return 'image/png';
        }
        // JPEG: FF D8 FF
        if (bytes[0] === 0xFF && bytes[1] === 0xD8 && bytes[2] === 0xFF) {
            return 'image/jpeg';
        }
        // GIF: GIF87a or GIF89a
        if (
            bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46 &&
            bytes[3] === 0x38 && (bytes[4] === 0x37 || bytes[4] === 0x39) && bytes[5] === 0x61
        ) {
            return 'image/gif';
        }
        // WebP: RIFF....WEBP
        if (
            bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 &&
            bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50
        ) {
            return 'image/webp';
        }
        return null;
    };

    const verifyImageMagicBytes = async (blob) => {
        if (!(blob instanceof Blob) || blob.size < 12) return null;
        try {
            const slice = blob.slice(0, 12);
            const buffer = await slice.arrayBuffer();
            return detectMagicMime(new Uint8Array(buffer));
        } catch {
            return null;
        }
    };

    const detectImageType = (file) => {
        if (!file) return null;
        const name = String(file.name || '').toLowerCase();
        if (name && BLOCKED_EXT_RE.test(name)) return null;
        const mime = String(file.type || '').toLowerCase();
        if (mime === 'image/svg+xml' || mime === 'text/html' || mime === 'application/xhtml+xml') return null;
        if (ALLOWED_MIME.has(mime)) return mime;
        if (name.endsWith('.gif')) return 'image/gif';
        if (name.endsWith('.png')) return 'image/png';
        if (name.endsWith('.webp')) return 'image/webp';
        if (name.endsWith('.jpg') || name.endsWith('.jpeg')) return 'image/jpeg';
        return null;
    };

    const loadImageFromBlob = (blob) => new Promise((resolve, reject) => {
        const url = URL.createObjectURL(blob);
        const img = new Image();
        img.onload = () => {
            URL.revokeObjectURL(url);
            resolve(img);
        };
        img.onerror = () => {
            URL.revokeObjectURL(url);
            reject(new Error('Image decode failed'));
        };
        img.src = url;
    });

    const canvasToBlob = (canvas, type, quality) => new Promise((resolve) => {
        canvas.toBlob((blob) => resolve(blob), type, quality);
    });

    const processImageFile = async (file) => {
        const declaredMime = detectImageType(file);
        if (!declaredMime) {
            return { ok: false, reason: 'invalidType' };
        }
        if (file.size > MAX_BLOB_BYTES) {
            return { ok: false, reason: 'tooLarge' };
        }

        const sniffedMime = await verifyImageMagicBytes(file);
        if (!sniffedMime || !ALLOWED_MIME.has(sniffedMime)) {
            return { ok: false, reason: 'invalidType' };
        }

        // Preserve animated GIF bytes completely untouched
        if (sniffedMime === 'image/gif') {
            return {
                ok: true,
                kind: 'gif',
                blob: file.type === 'image/gif' ? file : new Blob([file], { type: 'image/gif' })
            };
        }

        // Downscale oversized static photos smoothly to keep rendering fast
        try {
            const img = await loadImageFromBlob(file);
            const { naturalWidth: w, naturalHeight: h } = img;
            if (!w || !h) return { ok: false, reason: 'invalidType' };

            if (w <= MAX_PHOTO_DIM && h <= MAX_PHOTO_DIM && file.size <= 1.2 * 1024 * 1024) {
                return {
                    ok: true,
                    kind: 'photo',
                    blob: file.type === sniffedMime ? file : new Blob([file], { type: sniffedMime })
                };
            }

            const scale = Math.min(1, MAX_PHOTO_DIM / Math.max(w, h));
            const targetW = Math.max(1, Math.round(w * scale));
            const targetH = Math.max(1, Math.round(h * scale));

            const canvas = document.createElement('canvas');
            canvas.width = targetW;
            canvas.height = targetH;
            const ctx = canvas.getContext('2d');
            if (!ctx) return { ok: true, kind: 'photo', blob: new Blob([file], { type: sniffedMime }) };

            ctx.drawImage(img, 0, 0, targetW, targetH);
            const targetMime = sniffedMime === 'image/png' ? 'image/webp' : sniffedMime;
            let compressed = await canvasToBlob(canvas, targetMime, 0.86);
            if (!compressed || !ALLOWED_MIME.has(compressed.type)) {
                compressed = await canvasToBlob(canvas, 'image/jpeg', 0.86);
            }
            return {
                ok: true,
                kind: 'photo',
                blob: compressed || new Blob([file], { type: sniffedMime })
            };
        } catch {
            return { ok: false, reason: 'invalidType' };
        }
    };

    const blobToDataUrl = (blob) => new Promise((resolve) => {
        if (!(blob instanceof Blob) || blob.size > MAX_BLOB_BYTES) {
            resolve(null);
            return;
        }
        const reader = new FileReader();
        reader.onload = () => {
            const result = typeof reader.result === 'string' ? reader.result : '';
            resolve(DATA_URL_RE.test(result) ? result : null);
        };
        reader.onerror = () => resolve(null);
        reader.readAsDataURL(blob);
    });

    const dataUrlToBlob = (dataUrl) => {
        if (typeof dataUrl !== 'string') return null;
        const match = DATA_URL_RE.exec(dataUrl);
        if (!match) return null;
        const declaredMime = match[1];
        const b64 = match[2];
        // Approximate decoded byte length guard
        if ((b64.length * 3) / 4 > MAX_BLOB_BYTES) return null;
        try {
            const bin = atob(b64);
            const bytes = new Uint8Array(bin.length);
            for (let i = 0; i < bin.length; i++) {
                bytes[i] = bin.charCodeAt(i);
            }
            const sniffedMime = detectMagicMime(bytes);
            if (!sniffedMime || sniffedMime !== declaredMime) return null;
            return new Blob([bytes], { type: sniffedMime });
        } catch {
            return null;
        }
    };

    WorkApp.mediaStore = {
        MAX_BLOB_BYTES,
        putBlob,
        getBlob,
        deleteBlob,
        getAllKeys,
        pruneOrphans,
        detectImageType,
        verifyImageMagicBytes,
        processImageFile,
        blobToDataUrl,
        dataUrlToBlob
    };
})();
