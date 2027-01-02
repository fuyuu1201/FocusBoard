/* FocusBoard — Isolated & Cryptographically Verified Focus Guard AI Worker
 * Runs ONNX Runtime Web (RF-DETR Nano / YOLO26n) and MediaPipe Vision
 * (FaceLandmarker / EfficientDet fallback) off the main window so third-party
 * ML runtimes cannot access the DOM, E2EE passphrases, localStorage, or IndexedDB.
 * Every remote JS, WASM, and model weight binary is SHA-256 verified prior to use.
 */
'use strict';

const ASSETS = {
    ortMjs: {
        url: 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.21.0/dist/ort.min.mjs',
        sha256: 'f04e7c794f156c0e2b109497456c3abea148f4c8bd234230e94bc2f571716a92'
    },
    ortWasmMjs: {
        url: 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.21.0/dist/ort-wasm-simd-threaded.jsep.mjs',
        sha256: 'b69c8812bf2d8356dd248fef0abb35e22d1f05f9c593ca34d4b942f571716a92'
    },
    ortWasmBin: {
        url: 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.21.0/dist/ort-wasm-simd-threaded.jsep.wasm',
        sha256: '0663b902fb3937883a34375926bdfe3e1c86cd4c99cbc04c06a7cdf46c78bdde'
    },
    mpBundle: {
        url: 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.18/vision_bundle.mjs',
        sha256: '92ba6016fd0fc8bbce237086dec6212f72a03b06d0a5ecfdc71ddc724ccdbabb'
    },
    mpWasmJs: {
        url: 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.18/wasm/vision_wasm_internal.js',
        sha256: '2b120e1c7272905719f7893e5f09e033ead468b46b510e6b490d93e3d94ec69c'
    },
    mpWasmBin: {
        url: 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.18/wasm/vision_wasm_internal.wasm',
        sha256: '35d67ac01df034a04a38cb0533d6438595bcc65c485aed61dd47c86c6c3839cd'
    },
    mpNoSimdJs: {
        url: 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.18/wasm/vision_wasm_nosimd_internal.js',
        sha256: 'd206ba4e27c42a5863b4001c6d9366345f4507979cd6efd087a149ef7781ccd3'
    },
    mpNoSimdBin: {
        url: 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.18/wasm/vision_wasm_nosimd_internal.wasm',
        sha256: '17c2bff095305fcae98faa0817cbf72f13df9baf76f2067992a8624ef54d18cb'
    },
    // Pinned to immutable 40-character Hugging Face commit SHAs (never mutable main)
    rfdetrOnnx: {
        url: 'https://huggingface.co/onnx-community/rfdetr_nano-ONNX/resolve/eae21cee0687a91bcf9fa071605c48d7705d2d91/onnx/model_q4f16.onnx',
        sha256: '42d8072bc00975405531e4e7f20dda40a6cb5ed67e345ecd764f92748463a996'
    },
    yolo26nOnnx: {
        url: 'https://huggingface.co/onnx-community/yolo26n-ONNX/resolve/a8dc7e14743e1cea8ccd493bd99b4c2827de1acf/onnx/model.onnx',
        sha256: 'cda08d9440217e243e075ee839f40383c59b3f973e493f9f6c7452922a69436e'
    },
    modelObj: {
        url: 'https://storage.googleapis.com/mediapipe-models/object_detector/efficientdet_lite2/float16/1/efficientdet_lite2.tflite',
        sha256: '5d4ebec1029bc9907aeadb9e7b4ac9cb1da6a19d01ad375210a9ae18ba173302'
    },
    modelObjFallback: {
        url: 'https://storage.googleapis.com/mediapipe-models/object_detector/efficientdet_lite0/float16/1/efficientdet_lite0.tflite',
        sha256: '4b59100025bea1235a84c1038879a6cccc9f6c49f5e41144e91e74d99e780993'
    },
    modelFace: {
        url: 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task',
        sha256: '64184e229b263107bc2b804c6625db1341ff2bb731874b0bcc2fe6544e0bc9ff'
    }
};

const RFDETR_INPUT_SIZE = 384;
const YOLO_INPUT_SIZE = 640;
const IMAGENET_MEAN = [0.485, 0.456, 0.406];
const IMAGENET_STD = [0.229, 0.224, 0.225];
const SIMD_PROBE = new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11]);

const blobUrls = [];
let ortModule = null;
let onnxSession = null;
let onnxModelKind = null; // 'rfdetr' | 'yolo26n'
let onnxCanvas = null;
let onnxBuffer = null;
let onnxInFlight = false;
let lastOnnxRes = null;
let aiObjectDetector = null;
let aiFaceLandmarker = null;
let ready = false;

const bytesToHex = (bytes) => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');

const fetchVerifiedBytes = async (asset) => {
    const resp = await fetch(asset.url, { mode: 'cors', credentials: 'omit' });
    if (!resp.ok) {
        throw new Error(`Fetch failed (${resp.status}) for ${asset.url}`);
    }
    const buf = await resp.arrayBuffer();
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', buf));
    const actualHex = bytesToHex(digest);
    if (actualHex !== asset.sha256) {
        throw new Error(`Integrity check failed for ${asset.url}`);
    }
    return new Uint8Array(buf);
};

const createTrackedBlobUrl = (bytes, mime) => {
    const url = URL.createObjectURL(new Blob([bytes], { type: mime }));
    blobUrls.push(url);
    return url;
};

const supportsWasmSimd = async () => {
    try {
        await WebAssembly.instantiate(SIMD_PROBE);
        return true;
    } catch {
        return false;
    }
};

const loadOnnxDetector = async () => {
    try {
        const [ortMjsBytes, ortWasmMjsBytes, ortWasmBinBytes] = await Promise.all([
            fetchVerifiedBytes(ASSETS.ortMjs),
            fetchVerifiedBytes(ASSETS.ortWasmMjs),
            fetchVerifiedBytes(ASSETS.ortWasmBin)
        ]);
        const ortUrl = createTrackedBlobUrl(ortMjsBytes, 'application/javascript');
        const ortWasmMjsUrl = createTrackedBlobUrl(ortWasmMjsBytes, 'application/javascript');
        const ort = await import(ortUrl);
        ort.env.wasm.wasmPaths = { mjs: ortWasmMjsUrl };
        ort.env.wasm.wasmBinary = ortWasmBinBytes.buffer;
        ort.env.wasm.numThreads = 1;

        const createSession = async (buf) => {
            try {
                return await ort.InferenceSession.create(buf, { executionProviders: ['webgpu', 'wasm'] });
            } catch {
                return await ort.InferenceSession.create(buf, { executionProviders: ['wasm'] });
            }
        };

        const candidates = [
            { kind: 'rfdetr', asset: ASSETS.rfdetrOnnx },
            { kind: 'yolo26n', asset: ASSETS.yolo26nOnnx }
        ];
        for (const cand of candidates) {
            try {
                const buf = await fetchVerifiedBytes(cand.asset);
                const sess = await createSession(buf);
                ortModule = ort;
                onnxSession = sess;
                onnxModelKind = cand.kind;
                return true;
            } catch {
                // Try next verified candidate
            }
        }
        onnxSession = null;
        onnxModelKind = null;
        return false;
    } catch {
        onnxSession = null;
        onnxModelKind = null;
        return false;
    }
};

const loadAllAI = async () => {
    if (ready) return true;
    if (typeof OffscreenCanvas !== 'function') return false;

    const loadMediaPipe = async () => {
        const simd = await supportsWasmSimd();
        const [bundleBytes, wasmJsBytes, wasmBinBytes] = await Promise.all([
            fetchVerifiedBytes(ASSETS.mpBundle),
            fetchVerifiedBytes(simd ? ASSETS.mpWasmJs : ASSETS.mpNoSimdJs),
            fetchVerifiedBytes(simd ? ASSETS.mpWasmBin : ASSETS.mpNoSimdBin)
        ]);
        const bundleUrl = createTrackedBlobUrl(bundleBytes, 'application/javascript');
        const vision = await import(bundleUrl);
        const fileset = {
            wasmLoaderPath: createTrackedBlobUrl(wasmJsBytes, 'application/javascript'),
            wasmBinaryPath: createTrackedBlobUrl(wasmBinBytes, 'application/wasm')
        };
        return { vision, fileset };
    };

    const [{ vision, fileset }, onnxOk] = await Promise.all([
        loadMediaPipe(),
        loadOnnxDetector()
    ]);

    const createWithFallback = async (creator, baseOpts) => {
        try {
            return await creator(fileset, {
                ...baseOpts,
                baseOptions: { ...baseOpts.baseOptions, delegate: 'GPU' }
            });
        } catch {
            return await creator(fileset, {
                ...baseOpts,
                baseOptions: { ...baseOpts.baseOptions, delegate: 'CPU' }
            });
        }
    };

    const createObjectDetector = async () => {
        if (onnxOk) return null;
        try {
            const bytes = await fetchVerifiedBytes(ASSETS.modelObj);
            return await createWithFallback(vision.ObjectDetector.createFromOptions, {
                baseOptions: { modelAssetBuffer: bytes },
                runningMode: 'VIDEO',
                scoreThreshold: 0.20,
                maxResults: 6,
                categoryAllowlist: ['cell phone', 'remote', 'person']
            });
        } catch {
            const bytes = await fetchVerifiedBytes(ASSETS.modelObjFallback);
            return await createWithFallback(vision.ObjectDetector.createFromOptions, {
                baseOptions: { modelAssetBuffer: bytes },
                runningMode: 'VIDEO',
                scoreThreshold: 0.20,
                maxResults: 6,
                categoryAllowlist: ['cell phone', 'remote', 'person']
            });
        }
    };

    const createFaceLandmarker = async () => {
        const bytes = await fetchVerifiedBytes(ASSETS.modelFace);
        return createWithFallback(vision.FaceLandmarker.createFromOptions, {
            baseOptions: { modelAssetBuffer: bytes },
            runningMode: 'VIDEO',
            numFaces: 1,
            outputFaceBlendshapes: true,
            outputFacialTransformationMatrixes: true
        });
    };

    const [objDet, faceLm] = await Promise.all([
        createObjectDetector(),
        createFaceLandmarker()
    ]);

    aiObjectDetector = objDet;
    aiFaceLandmarker = faceLm;
    ready = Boolean((onnxSession || aiObjectDetector) && aiFaceLandmarker);
    return ready;
};

const runOnnxOnBitmap = (bitmap, vw, vh) => {
    if (!onnxSession || !ortModule || onnxInFlight || vw <= 0 || vh <= 0) return;
    onnxInFlight = true;
    try {
        const isRfdetr = onnxModelKind === 'rfdetr';
        const inputSize = isRfdetr ? RFDETR_INPUT_SIZE : YOLO_INPUT_SIZE;
        if (!onnxCanvas || onnxCanvas.width !== inputSize) {
            onnxCanvas = new OffscreenCanvas(inputSize, inputSize);
            onnxBuffer = new Float32Array(3 * inputSize * inputSize);
        }
        const ctx = onnxCanvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) {
            onnxInFlight = false;
            return;
        }
        const area = inputSize * inputSize;
        let scale = 1;
        let dx = 0;
        let dy = 0;

        if (isRfdetr) {
            ctx.drawImage(bitmap, 0, 0, vw, vh, 0, 0, inputSize, inputSize);
            const data = ctx.getImageData(0, 0, inputSize, inputSize).data;
            const m0 = IMAGENET_MEAN[0], m1 = IMAGENET_MEAN[1], m2 = IMAGENET_MEAN[2];
            const s0 = IMAGENET_STD[0], s1 = IMAGENET_STD[1], s2 = IMAGENET_STD[2];
            for (let i = 0; i < area; i++) {
                const p = i * 4;
                onnxBuffer[i] = (data[p] / 255 - m0) / s0;
                onnxBuffer[area + i] = (data[p + 1] / 255 - m1) / s1;
                onnxBuffer[2 * area + i] = (data[p + 2] / 255 - m2) / s2;
            }
        } else {
            scale = Math.min(inputSize / vw, inputSize / vh);
            const dw = Math.round(vw * scale);
            const dh = Math.round(vh * scale);
            dx = Math.floor((inputSize - dw) / 2);
            dy = Math.floor((inputSize - dh) / 2);
            ctx.fillStyle = '#727272';
            ctx.fillRect(0, 0, inputSize, inputSize);
            ctx.drawImage(bitmap, 0, 0, vw, vh, dx, dy, dw, dh);
            const data = ctx.getImageData(0, 0, inputSize, inputSize).data;
            for (let i = 0; i < area; i++) {
                const p = i * 4;
                onnxBuffer[i] = data[p] / 255;
                onnxBuffer[area + i] = data[p + 1] / 255;
                onnxBuffer[2 * area + i] = data[p + 2] / 255;
            }
        }

        const inputName = onnxSession.inputNames[0] || 'pixel_values';
        const tensor = new ortModule.Tensor('float32', onnxBuffer, [1, 3, inputSize, inputSize]);
        onnxSession.run({ [inputName]: tensor })
            .then((out) => {
                const logits = out.logits?.data;
                const boxes = out.pred_boxes?.data;
                if (!logits || !boxes) return;
                const numClasses = out.logits?.dims?.[2] || (isRfdetr ? 91 : 80);
                const personIdx = isRfdetr ? 1 : 0;
                const phoneIdx = isRfdetr ? 77 : 67;
                const remoteIdx = isRfdetr ? 75 : 65;

                let bestPhone = null;
                let bestRank = 0;
                let personPresent = false;
                const numQueries = Math.floor(boxes.length / 4);
                for (let q = 0; q < numQueries; q++) {
                    const base = q * numClasses;
                    const pScore = 1 / (1 + Math.exp(-logits[base + personIdx]));
                    if (pScore >= 0.35) personPresent = true;

                    const phScore = 1 / (1 + Math.exp(-logits[base + phoneIdx]));
                    const rmScore = 1 / (1 + Math.exp(-logits[base + remoteIdx]));
                    const passes = phScore >= 0.18 ||
                        rmScore >= 0.20 ||
                        (phScore >= 0.10 && rmScore >= 0.10 && (phScore + rmScore) >= 0.26);
                    if (!passes) continue;

                    const ncx = boxes[q * 4];
                    const ncy = boxes[q * 4 + 1];
                    const nbw = boxes[q * 4 + 2];
                    const nbh = boxes[q * 4 + 3];
                    if (nbw < 0.025 || nbh < 0.025 || (nbw * nbh) > 0.38) continue;

                    const rank = Math.max(phScore, rmScore, (phScore >= 0.10 && rmScore >= 0.10) ? Math.min(0.95, phScore + rmScore * 0.5) : 0);
                    if (rank > bestRank) {
                        bestRank = rank;
                        let ox, oy, ow, oh;
                        if (isRfdetr) {
                            ox = Math.max(0, (ncx - nbw / 2) * vw);
                            oy = Math.max(0, (ncy - nbh / 2) * vh);
                            ow = Math.max(4, Math.min(vw - ox, nbw * vw));
                            oh = Math.max(4, Math.min(vh - oy, nbh * vh));
                        } else {
                            const cx = ncx * inputSize;
                            const cy = ncy * inputSize;
                            const bw = nbw * inputSize;
                            const bh = nbh * inputSize;
                            ox = Math.max(0, (cx - bw / 2 - dx) / scale);
                            oy = Math.max(0, (cy - bh / 2 - dy) / scale);
                            ow = Math.max(4, Math.min(vw - ox, bw / scale));
                            oh = Math.max(4, Math.min(vh - oy, bh / scale));
                        }
                        bestPhone = {
                            categories: [{ categoryName: phScore >= rmScore ? 'cell phone' : 'remote', score: Math.max(phScore, rmScore) }],
                            boundingBox: { originX: ox, originY: oy, width: ow, height: oh }
                        };
                    }
                }
                lastOnnxRes = { phoneDet: bestPhone, personPresent, at: Date.now() };
            })
            .catch(() => {})
            .finally(() => {
                onnxInFlight = false;
            });
    } catch {
        onnxInFlight = false;
    }
};

const disposeAll = () => {
    try { aiObjectDetector?.close?.(); } catch {}
    try { aiFaceLandmarker?.close?.(); } catch {}
    try { onnxSession?.release?.(); } catch {}
    aiObjectDetector = null;
    aiFaceLandmarker = null;
    onnxSession = null;
    ready = false;
    while (blobUrls.length) {
        try { URL.revokeObjectURL(blobUrls.pop()); } catch {}
    }
};

self.onmessage = async (event) => {
    const msg = event.data;
    if (!msg || typeof msg !== 'object') return;

    if (msg.type === 'init') {
        try {
            const ok = await loadAllAI();
            self.postMessage({ type: 'init-done', ok });
        } catch (err) {
            self.postMessage({ type: 'init-done', ok: false, error: err?.message || 'AI init failed' });
        }
        return;
    }

    if (msg.type === 'reset') {
        lastOnnxRes = null;
        return;
    }

    if (msg.type === 'dispose') {
        disposeAll();
        return;
    }

    if (msg.type === 'frame') {
        const bitmap = msg.bitmap;
        try {
            if (!ready || !bitmap || !aiFaceLandmarker) {
                self.postMessage({ type: 'frame-result', ok: false });
                return;
            }
            const now = Date.now();
            const ts = Number(msg.ts) || performance.now();
            const vw = Number(msg.vw) || bitmap.width;
            const vh = Number(msg.vh) || bitmap.height;

            const faceRes = aiFaceLandmarker.detectForVideo(bitmap, ts);
            let phoneDet = null;
            let personPresent = false;
            if (onnxSession) {
                runOnnxOnBitmap(bitmap, vw, vh);
                const fresh = lastOnnxRes && (now - lastOnnxRes.at) < 3500;
                phoneDet = fresh ? (lastOnnxRes.phoneDet || null) : null;
                personPresent = fresh ? Boolean(lastOnnxRes.personPresent) : false;
            } else if (aiObjectDetector) {
                const objRes = aiObjectDetector.detectForVideo(bitmap, ts);
                const detections = objRes?.detections || [];
                phoneDet = detections.find((d) =>
                    d.categories?.some((c) => (c.categoryName === 'cell phone' || c.categoryName === 'remote') && c.score >= 0.20)
                ) || null;
                personPresent = detections.some((d) =>
                    d.categories?.some((c) => c.categoryName === 'person' && c.score >= 0.35)
                );
            }

            const hasFace = Boolean(faceRes?.faceLandmarks && faceRes.faceLandmarks.length > 0);
            const matrixData = hasFace && faceRes.facialTransformationMatrixes?.[0]?.data
                ? Array.from(faceRes.facialTransformationMatrixes[0].data)
                : null;
            const blendshapes = hasFace && faceRes.faceBlendshapes?.[0]?.categories
                ? faceRes.faceBlendshapes[0].categories.map((c) => ({ categoryName: c.categoryName, score: c.score }))
                : [];

            self.postMessage({
                type: 'frame-result',
                ok: true,
                phoneDet,
                personPresent,
                hasFace,
                matrixData,
                blendshapes
            });
        } catch {
            self.postMessage({ type: 'frame-result', ok: false });
        } finally {
            try { bitmap?.close?.(); } catch {}
        }
    }
};
