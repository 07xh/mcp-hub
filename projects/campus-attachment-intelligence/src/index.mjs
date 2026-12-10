const FILE_TYPES = new Set(["docx", "doc", "pdf", "xlsx", "pptx", "csv", "txt", "py"]);

export const CONTENT_BLOCK_TYPES = Object.freeze(["TEXT", "CODE", "IMAGE", "TABLE", "FORMULA"]);
export const REGION_TYPES = Object.freeze([
  "CODE", "IMAGE", "SUMMARY", "QUESTION_ANSWER", "RESULT_ANALYSIS", "TEACHER_COMMENT",
]);

const normalizeNewlines = (value) => String(value ?? "").replace(/\r\n?/g, "\n");
const asText = (value) => typeof value === "string" ? value : String(value ?? "");

export function detectFileType(fileName = "", explicitType = "") {
  const type = asText(explicitType).toLowerCase().replace(/^\./, "");
  if (FILE_TYPES.has(type)) return type;
  const match = asText(fileName).toLowerCase().match(/\.([a-z0-9]+)$/);
  const extension = match?.[1] ?? "unknown";
  return FILE_TYPES.has(extension) ? extension : "unknown";
}

function sourceRef(kind, index, extra = {}) {
  return { kind, index, ...extra };
}

function makeTextBlock(content, source, extra = {}) {
  return { type: "TEXT", content: asText(content), source, ...extra };
}

function normalizeParagraph(item, index) {
  if (typeof item === "string") {
    return { text: item, style: "", source: sourceRef("paragraph", index) };
  }
  return {
    text: asText(item?.text ?? item?.content),
    style: asText(item?.style),
    source: item?.source ?? sourceRef("paragraph", item?.index ?? index),
  };
}

function normalizeTable(table, tableIndex) {
  const rows = Array.isArray(table) ? table : (table?.rows ?? []);
  return {
    type: "TABLE",
    rows: rows.map((row) => {
      const cells = Array.isArray(row) ? row : (row?.cells ?? []);
      return cells.map((cell) => asText(typeof cell === "object" ? (cell?.text ?? cell?.content) : cell));
    }),
    source: sourceRef("table", tableIndex),
  };
}

function parseCsvRows(input, delimiter) {
  const text = normalizeNewlines(input).replace(/^\uFEFF/, "");
  const rows = [];
  let row = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        cell += '"';
        i += 1;
      } else if (ch === '"') {
        quoted = false;
      } else {
        cell += ch;
      }
      continue;
    }
    if (ch === '"' && cell.length === 0) {
      quoted = true;
    } else if (ch === delimiter) {
      row.push(cell);
      cell = "";
    } else if (ch === "\n") {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else {
      cell += ch;
    }
  }
  row.push(cell);
  if (row.length > 1 || row[0] !== "" || rows.length === 0) rows.push(row);
  return { rows, unterminatedQuote: quoted };
}

function detectDelimiter(text) {
  const sample = normalizeNewlines(text).split("\n").slice(0, 5).join("\n");
  const candidates = [",", "\t", ";", "|"];
  const counts = candidates.map((delimiter) => {
    let quoted = false;
    let count = 0;
    for (let i = 0; i < sample.length; i += 1) {
      const ch = sample[i];
      if (ch === '"') {
        if (quoted && sample[i + 1] === '"') i += 1;
        else quoted = !quoted;
      } else if (!quoted && ch === delimiter) count += 1;
    }
    return { delimiter, count };
  });
  counts.sort((a, b) => b.count - a.count);
  return counts[0].count > 0 ? counts[0].delimiter : ",";
}

function uniqueHeaders(headers) {
  const seen = new Map();
  return headers.map((raw, index) => {
    const base = raw.trim() || `column_${index + 1}`;
    const count = (seen.get(base) ?? 0) + 1;
    seen.set(base, count);
    return count === 1 ? base : `${base}_${count}`;
  });
}

export function parseCsv(text, options = {}) {
  const normalizedInput = normalizeNewlines(text).replace(/^\uFEFF/, "");
  if (!normalizedInput.trim()) return { delimiter: options.delimiter ?? ",", headers: [], rows: [], records: [], rowCount: 0, columnCount: 0, warnings: ["empty-csv"] };
  const delimiter = options.delimiter ?? detectDelimiter(text);
  const parsed = parseCsvRows(text, delimiter);
  const warnings = [];
  if (parsed.unterminatedQuote) warnings.push("unterminated-quoted-field");
  const rawRows = parsed.rows;
  const headers = options.hasHeader === false ? [] : uniqueHeaders(rawRows.shift() ?? []);
  const columnCount = Math.max(headers.length, ...rawRows.map((row) => row.length), 0);
  const records = headers.length ? rawRows.map((row) => Object.fromEntries(
    headers.map((header, index) => [header, row[index] ?? ""]),
  )) : [];
  if (headers.length && rawRows.some((row) => row.length !== headers.length)) warnings.push("inconsistent-column-count");
  return {
    delimiter,
    headers,
    rows: rawRows,
    records,
    rowCount: rawRows.length,
    columnCount,
    warnings,
  };
}

function normalizeDocx(input, base) {
  const parsedItems = Array.isArray(input.items) ? input.items : null;
  const body = Array.isArray(input.body) ? input.body : null;
  const paragraphs = (input.paragraphs ?? []).map(normalizeParagraph);
  const tables = (input.tables ?? []).map(normalizeTable);
  const bodyTables = body ? body.filter((item) => item?.type === "table" || item?.rows).map((item, index) => normalizeTable(item, item?.index ?? index)) : [];
  const warnings = [];
  let blocks;
  if (parsedItems) {
    blocks = parsedItems.map((item, index) => {
      if (item?.kind === "table_row" || Array.isArray(item?.cells)) {
        const cells = (item.cells ?? []).map(asText);
        return {
          type: "TABLE",
          rows: [cells],
          source: sourceRef("table-row", item?.number ?? index + 1, { table: item?.table ?? null, row: item?.row ?? null }),
          ...(item?.truncated ? { truncated: true } : {}),
        };
      }
      const paragraph = normalizeParagraph({
        text: item?.text ?? item?.content,
        source: item?.source ?? sourceRef("paragraph", item?.number ?? index + 1),
      }, index);
      return makeTextBlock(paragraph.text, paragraph.source, item?.truncated ? { truncated: true } : {});
    });
  } else if (body) {
    blocks = body.map((item, index) => {
      if (item?.type === "table" || item?.rows) return normalizeTable(item, item?.index ?? index);
      const paragraph = normalizeParagraph(item, item?.index ?? index);
      return makeTextBlock(paragraph.text, paragraph.source, { style: paragraph.style });
    });
  } else {
    blocks = paragraphs.map((paragraph) => makeTextBlock(paragraph.text, paragraph.source, { style: paragraph.style }));
    tables.forEach((table) => blocks.push(table));
    if (paragraphs.length && tables.length) warnings.push("body-order-not-preserved: provide body[] to retain paragraph/table interleaving");
    if (!paragraphs.length && tables.length) warnings.push("table-only-structure");
  }
  return {
    ...base,
    structure: parsedItems ? "parsed-blocks" : body ? "ordered-body" : (paragraphs.length || tables.length ? "partial-structure" : "text-only"),
    paragraphs: parsedItems
      ? blocks.filter((block) => block.type === "TEXT").map((block, index) => ({ text: block.content, style: block.style ?? "", source: block.source ?? sourceRef("paragraph", index) }))
      : paragraphs.length ? paragraphs : blocks.filter((block) => block.type === "TEXT").map((block, index) => ({ text: block.content, style: block.style ?? "", source: block.source ?? sourceRef("paragraph", index) })),
    tables: parsedItems ? blocks.filter((block) => block.type === "TABLE") : tables.length ? tables : bodyTables,
    blocks,
    warnings,
  };
}

export function normalizeAttachment(input = {}) {
  const fileName = asText(input.fileName ?? input.filename ?? "attachment");
  const fileType = detectFileType(fileName, input.fileType ?? input.file_type);
  const base = {
    fileName,
    fileType,
    parseSuccess: input.parseSuccess ?? input.parse_success ?? true,
    encoding: input.encoding ?? null,
    warnings: [],
    metadata: { parser: input.parser ?? "external-adapter", parserVersion: input.parserVersion ?? null },
  };
  if (base.parseSuccess === false) {
    return { ...base, structure: "unavailable", blocks: [], warnings: [input.error ?? "upstream-parse-failed"], error: input.error ?? "upstream-parse-failed" };
  }

  const text = normalizeNewlines(input.text ?? input.rawText ?? input.raw_text ?? "");
  if (fileType === "csv") {
    const csv = parseCsv(text, input.csvOptions ?? {});
    const blocks = [{ type: "TABLE", headers: csv.headers, rows: csv.rows, source: sourceRef("csv", 0) }];
    return { ...base, structure: "tabular", text, blocks, csv, warnings: csv.warnings };
  }
  if (fileType === "docx" || fileType === "doc") {
    const normalized = normalizeDocx(input, base);
    return { ...normalized, text, warnings: [...normalized.warnings] };
  }
  if (fileType === "xlsx") {
    const items = Array.isArray(input.items) ? input.items : Array.isArray(input.rows) ? input.rows : [];
    const blocks = items.map((item, index) => {
      const cells = Array.isArray(item?.cells) ? item.cells.map((cell) => {
        const object = cell !== null && typeof cell === "object";
        const ref = object ? asText(cell.ref) : "";
        const value = asText(object ? (cell.value ?? cell.text ?? cell.content) : cell);
        const formula = object ? asText(cell.formula) : "";
        return `${ref ? `${ref}=` : ""}${value}${formula ? ` (${formula})` : ""}`;
      }) : [asText(item?.text)];
      return {
        type: "TABLE",
        rows: [cells],
        source: sourceRef("sheet-row", item?.row ?? item?.number ?? index + 1, { sheet: asText(item?.sheet) }),
      };
    });
    return { ...base, structure: "tabular", rows: items, blocks, warnings: items.length ? [] : ["no-rows-in-current-page"] };
  }
  if (fileType === "pptx") {
    const slides = Array.isArray(input.items) ? input.items : Array.isArray(input.slides) ? input.slides : [];
    const blocks = slides.map((slide, index) => makeTextBlock(
      slide?.text ?? "",
      sourceRef("slide", slide?.number ?? index + 1),
      {
        imageCount: Number.isInteger(slide?.image_count) ? slide.image_count : 0,
        tableCount: Number.isInteger(slide?.table_count) ? slide.table_count : 0,
        truncated: Boolean(slide?.truncated),
      },
    ));
    return {
      ...base,
      structure: "slide-aware",
      slides,
      text: slides.map((slide) => asText(slide?.text)).join("\n\n"),
      blocks,
      warnings: slides.length ? [] : ["no-slides-in-current-page"],
    };
  }
  if (fileType === "pdf") {
    const pages = Array.isArray(input.pages) ? input.pages : [];
    const blocks = pages.map((page, index) => makeTextBlock(page?.text ?? page, sourceRef("page", page?.pageNumber ?? page?.page_number ?? index + 1)));
    if (!pages.length && text) blocks.push(makeTextBlock(text, sourceRef("document", 0)));
    return {
      ...base,
      structure: pages.length ? "page-aware" : "text-only",
      text: text || pages.map((page) => asText(page?.text ?? page)).join("\n\n"),
      pages: pages.map((page, index) => ({ pageNumber: page?.pageNumber ?? page?.page_number ?? index + 1, text: asText(page?.text ?? page) })),
      blocks,
      warnings: pages.length ? [] : ["page-boundaries-unavailable: upstream parser supplied no pages[]"],
    };
  }
  if (fileType === "txt") {
    const lines = text.split("\n");
    return {
      ...base,
      structure: "line-aware",
      text,
      lines: lines.map((content, index) => ({ lineNumber: index + 1, content })),
      blocks: lines.map((content, index) => makeTextBlock(content, sourceRef("line", index + 1))),
      warnings: [],
    };
  }
  if (fileType === "py") {
    return {
      ...base,
      structure: "code-source",
      text,
      execution: "never",
      blocks: [{ type: "CODE", language: "python", content: text, source: sourceRef("file", 0) }],
      warnings: ["source-code-is-read-only-and-is-never-executed"],
    };
  }
  return {
    ...base,
    structure: "text-only",
    text,
    blocks: text ? [makeTextBlock(text, sourceRef("document", 0))] : [],
    warnings: fileType === "unknown" ? ["unknown-file-type-treated-as-text"] : [],
  };
}

const RULES = [
  { type: "TEACHER_COMMENT", confidence: 0.99, pattern: /教师评语|老师评语|指导教师意见|导师评语/ },
  { type: "CODE", confidence: 0.94, pattern: /实验代码|实现源码|程序代码|代码实现|编写代码|核心代码|源码|代码截图/ },
  { type: "IMAGE", confidence: 0.92, pattern: /页面效果截图|运行截图|结果截图|界面截图|效果截图|页面截图|程序截图|截图/ },
  { type: "SUMMARY", confidence: 0.91, pattern: /实验总结|心得体会|实验心得|学习心得|实验小结|结论与体会/ },
  { type: "QUESTION_ANSWER", confidence: 0.89, pattern: /思考题|简答题|问答题|请回答|回答[：:]|答[：:]/ },
  { type: "RESULT_ANALYSIS", confidence: 0.87, pattern: /结果与分析|分析结果|实验结果|运行分析/ },
];

function paragraphValue(item) {
  if (typeof item === "string") return { text: item, style: "" };
  return { text: asText(item?.text ?? item?.content), style: asText(item?.style) };
}

function isChapterHeading(text) {
  return /^[一二三四五六七八九十]+[、.．]/.test(text.trim());
}

function isHeadingLike(text, style) {
  const value = text.trim();
  const colonIndex = value.search(/[：:]/);
  if (colonIndex >= 0 && value.slice(colonIndex + 1).trim()) return false;
  if (!value || isChapterHeading(value)) return true;
  if (/heading|标题/i.test(style)) return true;
  return value.length <= 42 && !/[。！？!?；;].{8,}/.test(value);
}

function isQuestionPromptLine(text) {
  const value = text.trim();
  return /^(?:答|回答|答案|请回答)[：:]?$/.test(value)
    || /^(?:第)?[0-9一二三四五六七八九十]+[、.．)）].+/.test(value);
}

function findNextBlank(paragraphs, start) {
  for (let i = start + 1; i < Math.min(start + 5, paragraphs.length); i += 1) {
    const { text } = paragraphValue(paragraphs[i]);
    if (!text.trim()) return i;
    if (isChapterHeading(text) || !isQuestionPromptLine(text)) return null;
  }
  return null;
}

export function detectSemanticRegions(paragraphs = []) {
  const normalized = paragraphs.map(paragraphValue);
  const regions = [];
  for (let index = 0; index < normalized.length; index += 1) {
    const { text, style } = normalized[index];
    const value = text.trim();
    if (!value || isChapterHeading(value) || /^(（注意|\(注意|（提示|\(提示)/.test(value)) continue;
    const rule = RULES.find((candidate) => candidate.pattern.test(value));
    if (!rule || !isHeadingLike(value, style)) continue;
    if (rule.type === "TEACHER_COMMENT") {
      regions.push({ type: rule.type, triggerIndex: index, targetIndex: null, confidence: rule.confidence, status: "ignored", triggerText: value, source: sourceRef("paragraph", index) });
      continue;
    }
    const targetIndex = findNextBlank(normalized, index);
    const status = targetIndex === null ? "review-required" : "blank-target-found";
    regions.push({ type: rule.type, triggerIndex: index, targetIndex, confidence: rule.confidence, status, triggerText: value, source: sourceRef("paragraph", index) });
  }
  return regions;
}

export function mergeFillRegions(blankRegions = [], semanticRegions = []) {
  const byIndex = new Map();
  for (const region of semanticRegions) {
    if (region.type === "TEACHER_COMMENT" || region.status === "ignored") continue;
    if (Number.isInteger(region.targetIndex)) {
      const existing = byIndex.get(region.targetIndex);
      if (!existing || (region.confidence ?? 0) > (existing.confidence ?? 0)) {
        byIndex.set(region.targetIndex, { ...region, paragraphIndex: region.targetIndex, placeholderId: region.placeholderId ?? `${region.type.toLowerCase()}_${region.targetIndex}`, origin: "semantic" });
      }
    }
  }
  for (const blank of blankRegions) {
    const index = blank.paragraphIndex ?? blank.paragraph_index;
    if (!Number.isInteger(index) || byIndex.has(index)) continue;
    byIndex.set(index, {
      type: "TEXT",
      paragraphIndex: index,
      targetIndex: index,
      placeholderId: blank.key ?? blank.placeholderId ?? `blank_${index}`,
      confidence: 0.6,
      status: "blank-target-found",
      origin: "blank-detector",
    });
  }
  return [...byIndex.values()].sort((a, b) => a.paragraphIndex - b.paragraphIndex);
}

export function validateContentBlocks(blocks = []) {
  const errors = [];
  const warnings = [];
  if (!Array.isArray(blocks)) return { valid: false, errors: ["blocks-must-be-an-array"], warnings };
  blocks.forEach((block, index) => {
    const loc = `blocks[${index}]`;
    if (!block || !CONTENT_BLOCK_TYPES.includes(block.type)) {
      errors.push(`${loc}:unsupported-block-type`);
      return;
    }
    if (block.type === "TEXT" || block.type === "CODE") {
      if (typeof block.content !== "string") errors.push(`${loc}:content-must-be-string`);
      if (block.type === "CODE" && !block.language) warnings.push(`${loc}:code-language-unspecified`);
    }
    if (block.type === "IMAGE") {
      if (!block.assetRef && !block.url) errors.push(`${loc}:image-requires-existing-asset-reference`);
      if (block.evidence === "illustrative") warnings.push(`${loc}:illustrative-image-is-not-experimental-evidence`);
      if (block.sourceKind === "mock-terminal" || block.sourceKind === "mock-editor") warnings.push(`${loc}:simulated-screen-must-not-be-presented-as-real-execution`);
    }
    if (block.type === "TABLE") {
      if (!Array.isArray(block.rows)) errors.push(`${loc}:rows-must-be-an-array`);
      if (block.headers !== undefined && !Array.isArray(block.headers)) errors.push(`${loc}:headers-must-be-an-array`);
    }
    if (block.type === "FORMULA" && typeof block.latex !== "string") errors.push(`${loc}:latex-must-be-string`);
  });
  return { valid: errors.length === 0, errors, warnings };
}

export function buildDocxRenderPlan(regions = [], fills = {}) {
  const operations = [];
  const errors = [];
  const occupied = new Set();
  for (const region of regions) {
    const key = region.placeholderId ?? region.placeholder_id ?? region.key;
    const index = region.paragraphIndex ?? region.paragraph_index ?? region.targetIndex;
    if (!key || !Number.isInteger(index)) {
      errors.push("region-missing-placeholder-key-or-paragraph-index");
      continue;
    }
    const blocks = fills[key];
    if (!Array.isArray(blocks) || blocks.length === 0) continue;
    if (occupied.has(index)) {
      errors.push(`multiple-regions-target-same-paragraph:${index}`);
      continue;
    }
    const validation = validateContentBlocks(blocks);
    errors.push(...validation.errors.map((error) => `${key}:${error}`));
    if (!validation.valid) continue;
    occupied.add(index);
    blocks.forEach((block, blockIndex) => {
      operations.push({
        operation: blockIndex === 0 ? "replace-paragraph" : "insert-after-previous-block",
        paragraphIndex: index,
        blockIndex,
        afterBlockIndex: blockIndex === 0 ? null : blockIndex - 1,
        placeholderId: key,
        block,
      });
    });
  }
  return { valid: errors.length === 0, operations, errors };
}

export function summarizeDocument(document) {
  const blocks = document?.blocks ?? [];
  const counts = Object.fromEntries(CONTENT_BLOCK_TYPES.map((type) => [type, blocks.filter((block) => block.type === type).length]));
  return {
    fileName: document?.fileName ?? "",
    fileType: document?.fileType ?? "unknown",
    structure: document?.structure ?? "unknown",
    blockCount: blocks.length,
    blockCounts: counts,
    warningCount: (document?.warnings ?? []).length,
    parseSuccess: document?.parseSuccess !== false,
  };
}

export { createOfficeZip, decodeOfficeXml, decodeXml, xmlAttributes, xmlTagText, parseDocx, parsePptx, parseXlsx } from "./office.mjs";
