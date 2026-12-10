import { supabase } from "./supabase";
import { removeWhiteBackgroundFromImageUrl } from "./imageProcessing";

export type PdfPerson = { name: string; subtitle?: string; age?: string; photoUrl?: string };
export type PdfSection = { title: string; rows?: [string, string][]; paragraphs?: string[]; table?: { headers: string[]; rows: (string | number)[][] }; people?: PdfPerson[] };

const escapeHtml = (value: string) => value.replace(/[&<>"']/g, character => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
})[character] ?? character);

export async function openClubPdf(title: string, subtitle: string, sections: PdfSection[], fileName: string) {
  let brandMark = '<span class="crest">N</span>';
  try {
    const { data: platformSettings, error } = await supabase
      .from("platform_settings")
      .select("club_emblem_path")
      .eq("singleton", true)
      .maybeSingle();
    const emblemPath = !error ? platformSettings?.club_emblem_path : null;
    if (!error && emblemPath) {
      const { data: emblemUrl } = supabase.storage.from("platform-branding").getPublicUrl(emblemPath);
      if (emblemUrl.publicUrl) brandMark = `<img class="crest-image" src="${escapeHtml(emblemUrl.publicUrl)}" alt="Emblema do Núcleo">`;
    }
  } catch { /* O relatório mantém o monograma se o emblema não estiver disponível. */ }
  const body = sections.map((section, index) => {
    const rows = section.rows?.length
      ? `<div class="facts">${section.rows.map(([label, value]) => `<div class="fact"><span>${escapeHtml(label)}</span><strong>${escapeHtml(value || "—")}</strong></div>`).join("")}</div>`
      : "";
    const paragraphs = section.paragraphs?.map(value => `<p>${escapeHtml(value)}</p>`).join("") ?? "";
    const table = section.table
      ? `<table><thead><tr>${section.table.headers.map(value => `<th>${escapeHtml(value)}</th>`).join("")}</tr></thead><tbody>${section.table.rows.map(row => `<tr>${row.map(value => `<td>${escapeHtml(String(value ?? "—"))}</td>`).join("")}</tr>`).join("")}</tbody></table>`
      : "";
    const people = section.people?.length ? `<div class="people-grid">${section.people.map(person => `<article class="person-card">${person.photoUrl ? `<img src="${escapeHtml(person.photoUrl)}" alt="">` : `<span class="person-placeholder">SCP</span>`}<div><strong>${escapeHtml(person.name)}</strong><small>${escapeHtml([person.subtitle, person.age].filter(Boolean).join(" · "))}</small></div></article>`).join("")}</div>` : "";
    return `<section class="report-section"><div class="section-kicker">SECÇÃO ${String(index + 1).padStart(2, "0")}</div><h2>${escapeHtml(section.title)}</h2>${rows}${paragraphs}${table}${people}</section>`;
  }).join("");
  const reportHtml = `<!doctype html><html lang="pt"><head><meta charset="utf-8"><title>${escapeHtml(fileName)}</title><style>
    @page{size:A4;margin:17mm 16mm 18mm}
    *{box-sizing:border-box}body{margin:0;color:#14251c;font:10pt/1.55 Arial,sans-serif;background:#fff}
    .cover{min-height:245mm;display:flex;flex-direction:column;justify-content:space-between;padding:18mm 15mm;background:linear-gradient(145deg,#071d13,#0d3b27 66%,#12613a);color:#fff;page-break-after:always;position:relative;overflow:hidden}
    .brand{display:flex;align-items:center;gap:12px;font-size:10pt;font-weight:700;letter-spacing:2px}.crest{width:42px;height:42px;border:1px solid #b7dfc5;border-radius:12px;display:grid;place-items:center;font-size:17pt;color:#fff}.crest-image{width:54px;height:54px;object-fit:contain;background:transparent}
    .cover-label{font-size:9pt;letter-spacing:3px;color:#b8dfc7;font-weight:700}.cover h1{font-size:34pt;line-height:1.08;letter-spacing:-1.3px;max-width:145mm;margin:10mm 0 5mm}.cover p{font-size:12pt;color:#d4eadb;max-width:125mm}.cover-foot{display:flex;justify-content:space-between;border-top:1px solid #ffffff44;padding-top:7mm;color:#c5e0ce;font-size:8pt;letter-spacing:1.2px}
    .report-top{display:flex;justify-content:space-between;align-items:center;border-bottom:3px solid #087443;padding-bottom:7mm;margin-bottom:12mm}.report-top strong{font-size:9pt;letter-spacing:1.5px;color:#0b5633}.report-top span{font-size:8pt;color:#718278}
    .report-section{margin:0 0 12mm;break-inside:avoid}.section-kicker{font-size:7pt;letter-spacing:2px;color:#14804d;font-weight:700}.report-section h2{font-size:17pt;line-height:1.2;margin:2mm 0 5mm;color:#0b2b1c;letter-spacing:-.4px}.facts{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:3mm}.fact{padding:4mm 4.5mm;border:1px solid #dce8df;border-radius:3mm;background:#f7faf8;min-height:17mm}.fact span{display:block;color:#718278;font-size:7.5pt;margin-bottom:1mm}.fact strong{font-size:9.5pt;color:#173c29;overflow-wrap:anywhere}
    p{margin:2mm 0;color:#42564a}.people-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:4mm}.person-card{display:flex;align-items:center;gap:4mm;padding:3mm;border:1px solid #dce8df;border-radius:3mm;background:#f7faf8;break-inside:avoid}.person-card img,.person-placeholder{width:20mm;height:20mm;border-radius:50%;object-fit:cover;flex:none}.person-placeholder{display:grid;place-items:center;background:#0b3b26;color:#fff;font-weight:800}.person-card strong,.person-card small{display:block}.person-card small{color:#718278;margin-top:1mm}table{width:100%;border-collapse:collapse;font-size:8.5pt;margin-top:3mm}th{background:#0b3b26;color:#fff;text-align:left;font-size:7.5pt;letter-spacing:.4px}th,td{padding:3mm 2.5mm;border-bottom:1px solid #dce8df;vertical-align:top}tbody tr:nth-child(even){background:#f5f8f6}
    .report-footer{position:fixed;bottom:-10mm;left:0;right:0;border-top:1px solid #dce8df;padding-top:3mm;display:flex;justify-content:space-between;color:#809087;font-size:7pt}
    @media print{body{-webkit-print-color-adjust:exact;print-color-adjust:exact}.cover{min-height:260mm}}
  </style></head><body><div class="cover"><div class="brand">${brandMark}<span>NÚCLEO SPORTING CP CASTELO BRANCO<br><small style="font-weight:400;letter-spacing:1px">SOMOS NÚCLEO · DESDE 1992</small></span></div><div><div class="cover-label">DOCUMENTO OFICIAL · PLATAFORMA DESPORTIVA</div><h1>${escapeHtml(title)}</h1><p>${escapeHtml(subtitle)}</p></div><div class="cover-foot"><span>NÚCLEO SPORTING CP CB</span><span>${new Date().toLocaleDateString("pt-PT")}</span></div></div><main><div class="report-top"><strong>NÚCLEO SPORTING CP CASTELO BRANCO</strong><span>${escapeHtml(title.toLocaleUpperCase("pt-PT"))}</span></div>${body}</main><div class="report-footer"><span>SOMOS NÚCLEO · DESDE 1992</span><span>Documento gerado pela plataforma · ${new Date().toLocaleDateString("pt-PT")}</span></div></body></html>`;
  const reportBlob = new Blob([reportHtml], { type: "text/html;charset=utf-8" });
  const reportUrl = URL.createObjectURL(reportBlob);
  const downloadLink = document.createElement("a");
  downloadLink.href = reportUrl;
  downloadLink.download = (fileName.replace(/\.pdf$/i, "").replace(/[^a-z0-9_-]+/gi, "-") || "relatorio") + ".html";
  document.body.appendChild(downloadLink);
  downloadLink.click();
  downloadLink.remove();
  window.setTimeout(() => URL.revokeObjectURL(reportUrl), 1000);
}


// Gera um PDF verdadeiro no browser, sem abrir pré-visualização nem criar ficheiros HTML.
export async function downloadClubPdf(title: string, subtitle: string, sections: PdfSection[], fileName: string) {
  const pageWidth = 595.28;
  const pageHeight = 841.89;
  const margin = 42;
  const contentWidth = pageWidth - margin * 2;
  const pages: string[][] = [];
  let commands: string[] = [];
  let y = pageHeight - 142;
  let logoRgbBytes: Uint8Array | null = null;
  let logoAlphaBytes: Uint8Array | null = null;
  let logoWidth = 0;
  let logoHeight = 0;

  const color = (hex: string) => {
    const value = hex.replace("#", "");
    return [0, 2, 4].map(index => (parseInt(value.slice(index, index + 2), 16) / 255).toFixed(3)).join(" ");
  };
  const encodedText = (value: string) => Array.from(value.normalize("NFC")).map(character => {
    const code = character.codePointAt(0) ?? 32;
    const replacements: Record<number, number> = {
      8364:128,8218:130,402:131,8222:132,8230:133,8224:134,8225:135,710:136,8240:137,
      352:138,8249:139,338:140,381:142,8216:145,8217:146,8220:147,8221:148,8226:149,
      8211:150,8212:151,732:152,8482:153,353:154,8250:155,339:156,382:158,376:159
    };
    return (replacements[code] ?? (code <= 255 ? code : 63)).toString(16).padStart(2, "0");
  }).join("").toUpperCase();
  const drawText = (value: string, x: number, top: number, size = 9, fill = "#173c29", bold = false) => {
    const baseline = pageHeight - top - size;
    commands.push("BT /" + (bold ? "F2" : "F1") + " " + size + " Tf " + color(fill) + " rg 1 0 0 1 " + x.toFixed(2) + " " + baseline.toFixed(2) + " Tm <" + encodedText(value) + "> Tj ET");
  };
  const drawRect = (x: number, top: number, width: number, height: number, fill: string, stroke?: string) => {
    const bottom = pageHeight - top - height;
    commands.push(color(fill) + " rg " + (stroke ? color(stroke) + " RG 0.7 w " : "") + x + " " + bottom + " " + width + " " + height + " re " + (stroke ? "B" : "f"));
  };
  const wrapText = (value: string, maxChars: number) => {
    const words = value.replace(/\s+/g, " ").trim().split(" ");
    const lines: string[] = [];
    let line = "";
    for (const word of words) {
      const candidate = line ? line + " " + word : word;
      if (candidate.length > maxChars && line) { lines.push(line); line = word; }
      else line = candidate;
    }
    if (line) lines.push(line);
    return lines.length ? lines : [""];
  };
  const footer = (pageNumber: number) => {
    commands.push("0.84 0.89 0.85 RG 0.7 w " + margin + " 35 m " + (pageWidth - margin) + " 35 l S");
    drawText("NÚCLEO SPORTING CP CASTELO BRANCO · DESDE 1992", margin, pageHeight - 27, 7, "#718278", true);
    drawText("PÁGINA " + pageNumber, pageWidth - margin - 48, pageHeight - 27, 7, "#718278");
  };
  const finishPage = () => { footer(pages.length + 1); pages.push(commands); };
  const beginPage = (continuation = false) => {
    commands = [];
    drawRect(0, 0, pageWidth, pageHeight, "#f5f8f6");
    drawRect(0, 0, pageWidth, 124, "#062f20");
    drawRect(0, 0, 8, 124, "#78bd8b");
    drawRect(0, 124, pageWidth, 4, "#78bd8b");
    if (logoRgbBytes) commands.push("q 72 0 0 72 40 " + (pageHeight - 93) + " cm /Logo Do Q");
    else drawText("NÚCLEO", 53, 50, 15, "#ffffff", true);
    drawText("NÚCLEO SPORTING CP CASTELO BRANCO", 134, 31, 11, "#ffffff", true);
    drawText("SOMOS NÚCLEO · DESDE 1992", 134, 52, 8, "#bfe0ca", true);
    drawText("RELATÓRIO DESPORTIVO · PLATAFORMA OFICIAL", 134, 72, 7, "#e0eee4");
    drawText(title.toLocaleUpperCase("pt-PT") + (continuation ? " · CONTINUAÇÃO" : ""), margin, 146, 16, "#0b5633", true);
    drawText(subtitle, margin, 171, 9, "#607568");
    y = 201;
  };
  const ensureSpace = (height: number) => {
    if (y + height > pageHeight - 58) {
      finishPage();
      beginPage(true);
    }
  };

  try {
    // Reutiliza exatamente a origem e o tratamento do emblema da barra lateral.
    const { data: emblemPath, error } = await supabase.rpc("get_platform_club_emblem_path");
    if (error) throw error;
    if (emblemPath) {
      // Descarrega o ficheiro pelo Storage autenticado e processa-o localmente.
      // Evita canvas contaminado por CORS quando se usa diretamente o URL público.
      const { data: emblemFile, error: downloadError } = await supabase.storage.from("platform-branding").download(emblemPath);
      if (downloadError) throw downloadError;
      if (!emblemFile) throw new Error("Ficheiro do emblema não encontrado");
      const localImageUrl = URL.createObjectURL(emblemFile);
      try {
        const image = new Image();
        image.src = localImageUrl;
        await new Promise<void>((resolve, reject) => {
          if (image.complete && image.naturalWidth) resolve();
          else { image.onload = () => resolve(); image.onerror = () => reject(new Error("Emblema indisponível")); }
        });
        const canvas = document.createElement("canvas");
        canvas.width = 240; canvas.height = 240;
        const context = canvas.getContext("2d", { willReadFrequently: true });
        if (context) {
          const scale = Math.min(216 / image.naturalWidth, 216 / image.naturalHeight);
          const width = image.naturalWidth * scale, height = image.naturalHeight * scale;
          context.drawImage(image, (240 - width) / 2, (240 - height) / 2, width, height);
          const pixels = context.getImageData(0, 0, 240, 240).data;
          const rgb = new Uint8Array(240 * 240 * 3);
          const alpha = new Uint8Array(240 * 240);
          // Remove apenas o fundo claro ligado às margens; preserva os brancos
          // que fazem parte do interior do emblema.
          const background = new Uint8Array(240 * 240);
          const queue = new Int32Array(240 * 240);
          let head = 0, tail = 0;
          const isBackground = (index: number) => {
            const offset = index * 4;
            return pixels[offset + 3] > 0 &&
              pixels[offset] >= 238 && pixels[offset + 1] >= 238 && pixels[offset + 2] >= 238;
          };
          const enqueue = (index: number) => {
            if (background[index] || !isBackground(index)) return;
            background[index] = 1;
            queue[tail++] = index;
          };
          for (let x = 0; x < 240; x++) {
            enqueue(x);
            enqueue(239 * 240 + x);
          }
          for (let row = 0; row < 240; row++) {
            enqueue(row * 240);
            enqueue(row * 240 + 239);
          }
          while (head < tail) {
            const index = queue[head++];
            const x = index % 240;
            if (x > 0) enqueue(index - 1);
            if (x < 239) enqueue(index + 1);
            if (index >= 240) enqueue(index - 240);
            if (index < 240 * 239) enqueue(index + 240);
          }
          for (let pixel = 0, target = 0; pixel < 240 * 240; pixel++) {
            const source = pixel * 4;
            rgb[target++] = pixels[source];
            rgb[target++] = pixels[source + 1];
            rgb[target++] = pixels[source + 2];
            alpha[pixel] = background[pixel] ? 0 : pixels[source + 3];
          }
          logoRgbBytes = rgb;
          logoAlphaBytes = alpha;
          logoWidth = 240; logoHeight = 240;
        }
      } finally {
        URL.revokeObjectURL(localImageUrl);
      }
    }
  } catch (error) {
    console.warn("Não foi possível carregar o logótipo para o PDF.", error);
  }

  beginPage();
  for (const section of sections) {
    const estimated = 42 + (section.rows?.length ?? 0) * 29 + (section.paragraphs?.length ?? 0) * 18;
    ensureSpace(Math.min(estimated, 150));
    drawText(section.title, margin, y, 12, "#0b5633", true);
    y += 22;
    if (section.rows?.length) {
      let rowIndex = 0;
      while (rowIndex < section.rows.length) {
        const [label, value] = section.rows[rowIndex];
        const fullWidth = label.toLocaleLowerCase("pt-PT").includes("pavilhão");
        const pair = fullWidth ? [[label, value] as [string, string]] : section.rows.slice(rowIndex, rowIndex + 2);
        const cardWidth = fullWidth ? contentWidth : contentWidth / 2 - 5;
        const wrapped = pair.map(([rowLabel, rowValue]) => ({
          rowLabel,
          lines: wrapText(rowValue || "—", fullWidth ? 88 : 37),
        }));
        const cardHeight = Math.max(30, ...wrapped.map(item => 20 + item.lines.length * 10));
        ensureSpace(cardHeight + 4);
        pair.forEach(([rowLabel], column) => {
          const x = fullWidth ? margin : margin + column * (contentWidth / 2);
          const item = wrapped[column];
          drawRect(x, y, cardWidth, cardHeight, rowIndex % 4 === 0 ? "#eaf2ec" : "#ffffff", "#dce8df");
          drawText(rowLabel, x + 8, y + 4, 7, "#718278");
          item.lines.slice(0, 4).forEach((line, lineIndex) => drawText(line, x + 8, y + 14 + lineIndex * 10, 8, "#173c29", true));
        });
        y += cardHeight + 4;
        rowIndex += pair.length;
      }
    }
    if (section.paragraphs?.length) {
      for (const paragraph of section.paragraphs) {
        const lines = wrapText(paragraph, 88);
        ensureSpace(lines.length * 13 + 8);
        lines.forEach((line, index) => drawText(line, margin + 2, y + index * 13, 8, "#42564a"));
        y += lines.length * 13 + 5;
      }
    }
    if (section.table) {
      const headers = section.table.headers;
      const columnWidths = headers.length === 4 ? [0.31, 0.2, 0.27, 0.22].map(value => value * contentWidth) : headers.map(() => contentWidth / headers.length);
      const rowLines = (row: (string | number)[]) => row.map((value, index) => wrapText(String(value ?? "—"), Math.max(9, Math.floor(columnWidths[index] / 4.2))));
      ensureSpace(25);
      drawRect(margin, y, contentWidth, 23, "#0b3b26");
      let headerX = margin;
      headers.forEach((header, index) => { drawText(header, headerX + 6, y + 7, 7, "#ffffff", true); headerX += columnWidths[index]; });
      y += 23;
      section.table.rows.forEach((row, rowIndex) => {
        const lines = rowLines(row);
        const rowHeight = Math.max(24, ...lines.map(value => value.length * 10 + 10));
        ensureSpace(rowHeight);
        drawRect(margin, y, contentWidth, rowHeight, rowIndex % 2 === 0 ? "#ffffff" : "#f0f5f1");
        let x = margin;
        lines.forEach((cellLines, index) => {
          cellLines.slice(0, 5).forEach((line, lineIndex) => drawText(line, x + 6, y + 6 + lineIndex * 10, 7, "#173c29"));
          x += columnWidths[index];
        });
        y += rowHeight;
      });
      y += 10;
    }
    if (section.people?.length) {
      for (const person of section.people) {
        ensureSpace(48);
        drawRect(margin, y, contentWidth, 42, "#ffffff", "#dce8df");
        drawText(person.name, margin + 12, y + 8, 9, "#173c29", true);
        drawText([person.subtitle, person.age].filter(Boolean).join(" · "), margin + 12, y + 23, 7, "#718278");
        y += 48;
      }
    }
    y += 10;
  }
  finishPage();

  const encoder = new TextEncoder();
  const ascii = (value: string) => encoder.encode(value);
  const concat = (parts: Uint8Array[]) => {
    const length = parts.reduce((sum, part) => sum + part.length, 0);
    const result = new Uint8Array(length);
    let offset = 0;
    parts.forEach(part => { result.set(part, offset); offset += part.length; });
    return result;
  };
  const objects: Uint8Array[] = [];
  const addObject = (value: Uint8Array | string) => { objects.push(typeof value === "string" ? ascii(value) : value); return objects.length; };
  const catalogId = addObject("<< /Type /Catalog /Pages 2 0 R >>");
  const pagesId = addObject("");
  const fontRegularId = addObject("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>");
  const fontBoldId = addObject("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>");
  let logoObjectId = 0;
  if (logoRgbBytes && logoAlphaBytes) {
    const alphaPrefix = ascii("<< /Type /XObject /Subtype /Image /Width " + logoWidth + " /Height " + logoHeight + " /ColorSpace /DeviceGray /BitsPerComponent 8 /Length " + logoAlphaBytes.length + " >>\\nstream\\n");
    const alphaObjectId = addObject(concat([alphaPrefix, logoAlphaBytes, ascii("\\nendstream")]));
    const rgbPrefix = ascii("<< /Type /XObject /Subtype /Image /Width " + logoWidth + " /Height " + logoHeight + " /ColorSpace /DeviceRGB /BitsPerComponent 8 /SMask " + alphaObjectId + " 0 R /Length " + logoRgbBytes.length + " >>\\nstream\\n");
    logoObjectId = addObject(concat([rgbPrefix, logoRgbBytes, ascii("\\nendstream")]));
  }
  const pageIds: number[] = [];
  pages.forEach(pageCommands => {
    const stream = ascii(pageCommands.join("\n"));
    const contentId = addObject(concat([ascii("<< /Length " + stream.length + " >>\nstream\n"), stream, ascii("\nendstream")]));
    const imageResource = logoObjectId ? " /XObject << /Logo " + logoObjectId + " 0 R >>" : "";
    pageIds.push(addObject("<< /Type /Page /Parent " + pagesId + " 0 R /MediaBox [0 0 " + pageWidth + " " + pageHeight + "] /Resources << /Font << /F1 " + fontRegularId + " 0 R /F2 " + fontBoldId + " 0 R >>" + imageResource + " >> /Contents " + contentId + " 0 R >>"));
  });
  objects[pagesId - 1] = ascii("<< /Type /Pages /Kids [" + pageIds.map(id => id + " 0 R").join(" ") + "] /Count " + pageIds.length + " >>");
  const parts: Uint8Array[] = [ascii("%PDF-1.4\n%âãÏÓ\n")];
  const offsets = [0];
  let byteLength = parts[0].length;
  objects.forEach((object, index) => {
    offsets.push(byteLength);
    const part = concat([ascii((index + 1) + " 0 obj\n"), object, ascii("\nendobj\n")]);
    parts.push(part); byteLength += part.length;
  });
  const xrefOffset = byteLength;
  let xref = "xref\n0 " + (objects.length + 1) + "\n0000000000 65535 f \n";
  offsets.slice(1).forEach(offset => { xref += String(offset).padStart(10, "0") + " 00000 n \n"; });
  xref += "trailer\n<< /Size " + (objects.length + 1) + " /Root " + catalogId + " 0 R >>\nstartxref\n" + xrefOffset + "\n%%EOF";
  parts.push(ascii(xref));
  const blob = new Blob([concat(parts)], { type: "application/pdf" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = (fileName.replace(/\.pdf$/i, "").replace(/[^a-z0-9_-]+/gi, "-") || "relatorio") + ".pdf";
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 2000);
}
