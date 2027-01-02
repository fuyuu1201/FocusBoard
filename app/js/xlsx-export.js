window.WorkApp = window.WorkApp || {};

(() => {
    const encoder = new TextEncoder();

    const CRC_TABLE = (() => {
        const table = new Uint32Array(256);
        for (let i = 0; i < 256; i++) {
            let c = i;
            for (let k = 0; k < 8; k++) {
                c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
            }
            table[i] = c >>> 0;
        }
        return table;
    })();

    const crc32 = (bytes) => {
        let crc = 0xFFFFFFFF;
        for (let i = 0; i < bytes.length; i++) {
            crc = CRC_TABLE[(crc ^ bytes[i]) & 0xFF] ^ (crc >>> 8);
        }
        return (crc ^ 0xFFFFFFFF) >>> 0;
    };

    // Minimal standards-compliant STORE (method 0) ZIP builder
    const buildZip = (entries) => {
        const localParts = [];
        const centralParts = [];
        let offset = 0;

        for (const entry of entries) {
            const nameBytes = encoder.encode(entry.name);
            const dataBytes = typeof entry.data === 'string' ? encoder.encode(entry.data) : entry.data;
            const crc = crc32(dataBytes);
            const len = dataBytes.byteLength;

            const localHeader = new ArrayBuffer(30);
            const lv = new DataView(localHeader);
            lv.setUint32(0, 0x04034B50, true); // Local file header signature
            lv.setUint16(4, 20, true);         // Version needed (2.0)
            lv.setUint16(6, 0x0800, true);     // UTF-8 filename flag
            lv.setUint16(8, 0, true);          // Method: STORE
            lv.setUint16(10, 0, true);         // Mod time
            lv.setUint16(12, 0x21, true);      // Mod date (1980-01-01)
            lv.setUint32(14, crc, true);
            lv.setUint32(18, len, true);
            lv.setUint32(22, len, true);
            lv.setUint16(26, nameBytes.byteLength, true);
            lv.setUint16(28, 0, true);

            localParts.push(new Uint8Array(localHeader), nameBytes, dataBytes);

            const centralHeader = new ArrayBuffer(46);
            const cv = new DataView(centralHeader);
            cv.setUint32(0, 0x02014B50, true); // Central directory header signature
            cv.setUint16(4, 20, true);         // Version made by
            cv.setUint16(6, 20, true);         // Version needed
            cv.setUint16(8, 0x0800, true);     // UTF-8 filename flag
            cv.setUint16(10, 0, true);         // Method: STORE
            cv.setUint16(12, 0, true);         // Mod time
            cv.setUint16(14, 0x21, true);      // Mod date
            cv.setUint32(16, crc, true);
            cv.setUint32(20, len, true);
            cv.setUint32(24, len, true);
            cv.setUint16(28, nameBytes.byteLength, true);
            cv.setUint16(30, 0, true);
            cv.setUint16(32, 0, true);
            cv.setUint16(34, 0, true);
            cv.setUint16(36, 0, true);
            cv.setUint32(38, 0, true);
            cv.setUint32(42, offset, true);

            centralParts.push(new Uint8Array(centralHeader), nameBytes);
            offset += 30 + nameBytes.byteLength + len;
        }

        const centralStart = offset;
        let centralSize = 0;
        for (const p of centralParts) centralSize += p.byteLength;

        const eocd = new ArrayBuffer(22);
        const ev = new DataView(eocd);
        ev.setUint32(0, 0x06054B50, true);
        ev.setUint16(4, 0, true);
        ev.setUint16(6, 0, true);
        ev.setUint16(8, entries.length, true);
        ev.setUint16(10, entries.length, true);
        ev.setUint32(12, centralSize, true);
        ev.setUint32(16, centralStart, true);
        ev.setUint16(20, 0, true);

        const totalSize = centralStart + centralSize + 22;
        const out = new Uint8Array(totalSize);
        let pos = 0;
        for (const p of localParts) { out.set(p, pos); pos += p.byteLength; }
        for (const p of centralParts) { out.set(p, pos); pos += p.byteLength; }
        out.set(new Uint8Array(eocd), pos);
        return out;
    };

    const ILLEGAL_XML_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g;

    const escapeXml = (val) => String(val ?? '')
        .replace(ILLEGAL_XML_RE, '')
        .replaceAll('&', '&amp;')
        .replaceAll('<', '&lt;')
        .replaceAll('>', '&gt;')
        .replaceAll('"', '&quot;')
        .replaceAll("'", '&apos;');

    const sanitizeSheetName = (raw, fallback = 'Sheet') => {
        const cleaned = String(raw || fallback).replace(ILLEGAL_XML_RE, '').replace(/[:\\/?*\[\]]/g, ' ').trim().slice(0, 31);
        return cleaned || fallback;
    };

    const sanitizeSpreadsheetText = (val) => {
        const str = String(val ?? '').replace(ILLEGAL_XML_RE, '');
        const trimmedStart = str.trimStart();
        if (trimmedStart.length > 0 && /^[=+\-@\t\r]/.test(trimmedStart)) {
            return `'${str}`;
        }
        if (str.length > 0 && /^[\t\r]/.test(str)) {
            return `'${str}`;
        }
        return str;
    };

    const colLetter = (idx) => {
        let n = idx + 1;
        let out = '';
        while (n > 0) {
            const rem = (n - 1) % 26;
            out = String.fromCharCode(65 + rem) + out;
            n = Math.floor((n - 1) / 26);
        }
        return out;
    };

    const HEX_RE = /^#([0-9a-fA-F]{6})$/;

    const normalizeHex = (hex, fallback = '#6B655E') => {
        const match = typeof hex === 'string' ? HEX_RE.exec(hex.trim()) : null;
        return match ? match[1].toUpperCase() : fallback.replace('#', '').toUpperCase();
    };

    const contrastTextArgb = (hex6) => {
        const r = parseInt(hex6.slice(0, 2), 16) / 255;
        const g = parseInt(hex6.slice(2, 4), 16) / 255;
        const b = parseInt(hex6.slice(4, 6), 16) / 255;
        const lin = (c) => (c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
        const lum = 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
        return lum > 0.44 ? 'FF1C1612' : 'FFFFFFFF';
    };

    // Named base style indices matching buildStylesXml
    const BASE_STYLES = {
        text: 0,
        int: 1,
        dec: 2,
        pct: 3,
        header: 4,
        section: 5,
        totalLabel: 6,
        totalInt: 7,
        totalDec: 8,
        totalPct: 9,
        avgLabel: 10,
        avgInt: 11,
        avgDec: 12,
        avgPct: 13,
        keyLabel: 14,
        textCenter: 15
    };

    const createStyleRegistry = () => {
        const extraFonts = [];
        const extraFills = [];
        const extraXfs = [];
        const headerColorMap = new Map();
        const labelColorMap = new Map();

        const ensureColorStyles = (hex) => {
            const h6 = normalizeHex(hex);
            if (headerColorMap.has(h6)) {
                return { header: headerColorMap.get(h6), label: labelColorMap.get(h6) };
            }
            const argbFill = `FF${h6}`;
            const argbText = contrastTextArgb(h6);

            // Base fonts count = 7 (0..6), base fills count = 6 (0..5), base xfs count = 16 (0..15)
            const fontId = 7 + extraFonts.length;
            extraFonts.push(`<font><b/><sz val="11"/><color rgb="${argbText}"/><name val="Calibri"/></font>`);

            const fillId = 6 + extraFills.length;
            extraFills.push(`<fill><patternFill patternType="solid"><fgColor rgb="${argbFill}"/><bgColor indexed="64"/></patternFill></fill>`);

            const headerStyleId = 16 + extraXfs.length;
            extraXfs.push(`<xf numFmtId="0" fontId="${fontId}" fillId="${fillId}" borderId="2" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>`);

            const labelStyleId = 16 + extraXfs.length;
            extraXfs.push(`<xf numFmtId="0" fontId="${fontId}" fillId="${fillId}" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center"/></xf>`);

            headerColorMap.set(h6, headerStyleId);
            labelColorMap.set(h6, labelStyleId);
            return { header: headerStyleId, label: labelStyleId };
        };

        const toXml = () => {
            const fonts = [
                '<font><sz val="11"/><color rgb="FF1C1612"/><name val="Calibri"/></font>',          // 0: body
                '<font><b/><sz val="11"/><color rgb="FFF7F2E8"/><name val="Calibri"/></font>',      // 1: dark header
                '<font><b/><sz val="11"/><color rgb="FF2C241E"/><name val="Calibri"/></font>',      // 2: section / total
                '<font><b/><i/><sz val="11"/><color rgb="FF3B3129"/><name val="Calibri"/></font>',  // 3: avg
                '<font><b/><sz val="11"/><color rgb="FF2C241E"/><name val="Calibri"/></font>',      // 4: key label
                '<font><sz val="11"/><color rgb="FF1C1612"/><name val="Calibri"/></font>',          // 5: reserved
                '<font><sz val="11"/><color rgb="FF1C1612"/><name val="Calibri"/></font>',          // 6: reserved
                ...extraFonts
            ];

            const fills = [
                '<fill><patternFill patternType="none"/></fill>',                                                     // 0: required none
                '<fill><patternFill patternType="gray125"/></fill>',                                                  // 1: required gray125
                '<fill><patternFill patternType="solid"><fgColor rgb="FF2C241E"/><bgColor indexed="64"/></patternFill></fill>', // 2: dark header
                '<fill><patternFill patternType="solid"><fgColor rgb="FFEFE7D9"/><bgColor indexed="64"/></patternFill></fill>', // 3: section / key
                '<fill><patternFill patternType="solid"><fgColor rgb="FFEAE1D2"/><bgColor indexed="64"/></patternFill></fill>', // 4: total footer
                '<fill><patternFill patternType="solid"><fgColor rgb="FFF4EFE6"/><bgColor indexed="64"/></patternFill></fill>', // 5: avg footer
                ...extraFills
            ];

            const borders = [
                '<border><left/><right/><top/><bottom/><diagonal/></border>', // 0: none
                '<border><left style="thin"><color rgb="FFE2D9CB"/></left><right style="thin"><color rgb="FFE2D9CB"/></right><top style="thin"><color rgb="FFE2D9CB"/></top><bottom style="thin"><color rgb="FFE2D9CB"/></bottom><diagonal/></border>', // 1: subtle cell
                '<border><left style="thin"><color rgb="FF8C7E6A"/></left><right style="thin"><color rgb="FF8C7E6A"/></right><top style="thin"><color rgb="FF8C7E6A"/></top><bottom style="medium"><color rgb="FF2C241E"/></bottom><diagonal/></border>', // 2: header
                '<border><left/><right/><top/><bottom style="medium"><color rgb="FFB7A994"/></bottom><diagonal/></border>', // 3: section underline
                '<border><left style="thin"><color rgb="FFD4C8B6"/></left><right style="thin"><color rgb="FFD4C8B6"/></right><top style="thin"><color rgb="FF8C7E6A"/></top><bottom style="double"><color rgb="FF8C7E6A"/></bottom><diagonal/></border>' // 4: total
            ];

            const xfs = [
                // 0: text
                '<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center"/></xf>',
                // 1: int (0)
                '<xf numFmtId="1" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>',
                // 2: dec (0.00)
                '<xf numFmtId="2" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>',
                // 3: pct (0"%") -> custom numFmtId 164
                '<xf numFmtId="164" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>',
                // 4: dark header
                '<xf numFmtId="0" fontId="1" fillId="2" borderId="2" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>',
                // 5: section banner
                '<xf numFmtId="0" fontId="2" fillId="3" borderId="3" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center"/></xf>',
                // 6: total label
                '<xf numFmtId="0" fontId="2" fillId="4" borderId="4" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center"/></xf>',
                // 7: total int
                '<xf numFmtId="1" fontId="2" fillId="4" borderId="4" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>',
                // 8: total dec
                '<xf numFmtId="2" fontId="2" fillId="4" borderId="4" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>',
                // 9: total pct
                '<xf numFmtId="164" fontId="2" fillId="4" borderId="4" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>',
                // 10: avg label
                '<xf numFmtId="0" fontId="3" fillId="5" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center"/></xf>',
                // 11: avg int
                '<xf numFmtId="1" fontId="3" fillId="5" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>',
                // 12: avg dec
                '<xf numFmtId="2" fontId="3" fillId="5" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>',
                // 13: avg pct
                '<xf numFmtId="164" fontId="3" fillId="5" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>',
                // 14: key label
                '<xf numFmtId="0" fontId="4" fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center"/></xf>',
                // 15: centered text
                '<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>',
                ...extraXfs
            ];

            return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>`
                + `<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">`
                + `<numFmts count="1"><numFmt numFmtId="164" formatCode="0&quot;%&quot;"/></numFmts>`
                + `<fonts count="${fonts.length}">${fonts.join('')}</fonts>`
                + `<fills count="${fills.length}">${fills.join('')}</fills>`
                + `<borders count="${borders.length}">${borders.join('')}</borders>`
                + `<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>`
                + `<cellXfs count="${xfs.length}">${xfs.join('')}</cellXfs>`
                + `<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>`
                + `</styleSheet>`;
        };

        return { ensureColorStyles, toXml };
    };

    const resolveStyleId = (cell, registry) => {
        if (cell.colorHex) {
            const pair = registry.ensureColorStyles(cell.colorHex);
            return cell.style === 'header' ? pair.header : pair.label;
        }
        if (typeof cell.style === 'number') return cell.style;
        return Object.prototype.hasOwnProperty.call(BASE_STYLES, cell.style)
            ? BASE_STYLES[cell.style]
            : BASE_STYLES.text;
    };

    const estimateCellWidth = (cell) => {
        if (!cell) return 0;
        if (cell.formula && Number.isFinite(cell.cached)) return Math.max(String(Math.round(cell.cached * 100) / 100).length + 3, 10);
        if (cell.type === 'number' && Number.isFinite(cell.value)) return Math.max(String(Math.round(cell.value * 100) / 100).length + 3, 9);
        const raw = String(cell.value ?? '');
        return raw.length + 3;
    };

    const buildSheetXml = (sheetDef, registry) => {
        const rows = Array.isArray(sheetDef.rows) ? sheetDef.rows : [];
        const colWidths = [];
        let maxCols = 1;

        rows.forEach((row) => {
            if (!Array.isArray(row)) return;
            maxCols = Math.max(maxCols, row.length);
            row.forEach((cell, cIdx) => {
                if (!cell) return;
                const w = estimateCellWidth(cell);
                colWidths[cIdx] = Math.max(colWidths[cIdx] || 10, w);
            });
        });

        const colsXml = [];
        for (let i = 0; i < maxCols; i++) {
            const explicit = sheetDef.colWidths?.[i];
            const width = Math.min(44, Math.max(10, explicit ?? colWidths[i] ?? 12));
            colsXml.push(`<col min="${i + 1}" max="${i + 1}" width="${width}" customWidth="1"/>`);
        }

        const rowXmlParts = [];
        rows.forEach((row, rIdx) => {
            const rNum = rIdx + 1;
            if (!Array.isArray(row) || row.length === 0) {
                rowXmlParts.push(`<row r="${rNum}" ht="12" customHeight="1"/>`);
                return;
            }
            const isTallHeader = row.some((c) => c && c.style === 'header');
            const isSection = row.some((c) => c && c.style === 'section');
            const rowAttr = isTallHeader ? ` ht="26" customHeight="1"` : isSection ? ` ht="22" customHeight="1"` : ` ht="19" customHeight="1"`;
            const cellsXml = [];

            row.forEach((cell, cIdx) => {
                if (!cell) return;
                const ref = `${colLetter(cIdx)}${rNum}`;
                const sId = resolveStyleId(cell, registry);

                if (cell.formula) {
                    const cachedXml = Number.isFinite(cell.cached) ? `<v>${cell.cached}</v>` : '';
                    cellsXml.push(`<c r="${ref}" s="${sId}"><f>${escapeXml(cell.formula)}</f>${cachedXml}</c>`);
                } else if (cell.type === 'number' && Number.isFinite(cell.value)) {
                    cellsXml.push(`<c r="${ref}" s="${sId}"><v>${cell.value}</v></c>`);
                } else {
                    const safeText = cell.raw === true ? String(cell.value ?? '') : sanitizeSpreadsheetText(cell.value);
                    cellsXml.push(`<c r="${ref}" s="${sId}" t="inlineStr"><is><t xml:space="preserve">${escapeXml(safeText)}</t></is></c>`);
                }
            });

            rowXmlParts.push(`<row r="${rNum}"${rowAttr}>${cellsXml.join('')}</row>`);
        });

        const freezeXml = sheetDef.freezeHeader
            ? `<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>`
            : `<sheetViews><sheetView workbookViewId="0"/></sheetViews>`;

        return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>`
            + `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">`
            + freezeXml
            + `<sheetFormatPr defaultRowHeight="18"/>`
            + `<cols>${colsXml.join('')}</cols>`
            + `<sheetData>${rowXmlParts.join('')}</sheetData>`
            + `</worksheet>`;
    };

    const buildWorkbookBytes = (sheets) => {
        const list = Array.isArray(sheets) && sheets.length > 0 ? sheets : [{ name: 'Sheet1', rows: [] }];
        const registry = createStyleRegistry();
        const usedNames = new Set();

        const sheetEntries = list.map((sheet, idx) => {
            let name = sanitizeSheetName(sheet.name, `Sheet${idx + 1}`);
            if (usedNames.has(name)) {
                const suffix = ` ${idx + 1}`;
                name = `${name.slice(0, 31 - suffix.length)}${suffix}`;
            }
            usedNames.add(name);
            return {
                id: idx + 1,
                rId: `rId${idx + 1}`,
                name,
                path: `xl/worksheets/sheet${idx + 1}.xml`,
                xml: buildSheetXml(sheet, registry)
            };
        });

        const contentOverrides = sheetEntries
            .map((s) => `<Override PartName="/${s.path}" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`)
            .join('');

        const contentTypesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>`
            + `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">`
            + `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>`
            + `<Default Extension="xml" ContentType="application/xml"/>`
            + `<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>`
            + `<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>`
            + contentOverrides
            + `</Types>`;

        const rootRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>`
            + `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">`
            + `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>`
            + `</Relationships>`;

        const workbookSheetsXml = sheetEntries
            .map((s) => `<sheet name="${escapeXml(s.name)}" sheetId="${s.id}" r:id="${s.rId}"/>`)
            .join('');

        const workbookXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>`
            + `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">`
            + `<sheets>${workbookSheetsXml}</sheets>`
            + `</workbook>`;

        const styleRId = `rId${sheetEntries.length + 1}`;
        const workbookRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>`
            + `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">`
            + sheetEntries.map((s) => `<Relationship Id="${s.rId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${s.id}.xml"/>`).join('')
            + `<Relationship Id="${styleRId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>`
            + `</Relationships>`;

        const entries = [
            { name: '[Content_Types].xml', data: contentTypesXml },
            { name: '_rels/.rels', data: rootRelsXml },
            { name: 'xl/workbook.xml', data: workbookXml },
            { name: 'xl/_rels/workbook.xml.rels', data: workbookRelsXml },
            { name: 'xl/styles.xml', data: registry.toXml() },
            ...sheetEntries.map((s) => ({ name: s.path, data: s.xml }))
        ];

        return buildZip(entries);
    };

    const buildWorkbookBlob = (sheets) => {
        const bytes = buildWorkbookBytes(sheets);
        return new Blob([bytes], {
            type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
        });
    };

    WorkApp.xlsxExport = {
        colLetter,
        normalizeHex,
        contrastTextArgb,
        sanitizeSpreadsheetText,
        buildZip,
        buildWorkbookBytes,
        buildWorkbookBlob,
        BASE_STYLES
    };
})();
