import test from "node:test";
import assert from "node:assert/strict";
import {
  buildDocxRenderPlan,
  detectFileType,
  detectSemanticRegions,
  mergeFillRegions,
  normalizeAttachment,
  parseCsv,
  summarizeDocument,
  validateContentBlocks,
} from "../src/index.mjs";

test("detects supported file types from extension and explicit type", () => {
  assert.equal(detectFileType("报告.DOCX"), "docx");
  assert.equal(detectFileType("data.csv"), "csv");
  assert.equal(detectFileType("file.bin", "py"), "py");
  assert.equal(detectFileType("file.bin"), "unknown");
});

test("CSV parser handles BOM, CRLF, commas and escaped quotes", () => {
  const parsed = parseCsv('\uFEFFname,note\r\nAlice,"a,b"\r\nBob,"said ""hi"""');
  assert.deepEqual(parsed.headers, ["name", "note"]);
  assert.deepEqual(parsed.rows, [["Alice", "a,b"], ["Bob", 'said "hi"']]);
  assert.equal(parsed.records[1].note, 'said "hi"');
  assert.equal(parsed.rowCount, 2);
});

test("CSV parser preserves embedded newlines in quoted cells", () => {
  const parsed = parseCsv('id,description\n1,"line one\nline two"');
  assert.equal(parsed.rows[0][1], "line one\nline two");
});

test("CSV parser handles tab delimiter and duplicate headers", () => {
  const parsed = parseCsv("name\tname\t\nA\tB\tC");
  assert.equal(parsed.delimiter, "\t");
  assert.deepEqual(parsed.headers, ["name", "name_2", "column_3"]);
  assert.deepEqual(parsed.rows[0], ["A", "B", "C"]);
});

test("empty CSV returns no phantom header row", () => {
  const parsed = parseCsv("\\uFEFF\\r\\n");
  assert.equal(parsed.rowCount, 0);
  assert.deepEqual(parsed.headers, []);
  assert.ok(parsed.warnings.includes("empty-csv"));
});

test("CSV parser reports inconsistent columns and unterminated quotes", () => {
  const parsed = parseCsv('a,b\n1\n2,"open');
  assert.ok(parsed.warnings.includes("inconsistent-column-count"));
  assert.ok(parsed.warnings.includes("unterminated-quoted-field"));
});

test("TXT normalization retains blank lines and line numbers", () => {
  const doc = normalizeAttachment({ fileName: "notes.txt", text: "first\r\n\r\nthird\r\n" });
  assert.equal(doc.structure, "line-aware");
  assert.deepEqual(doc.lines.map((line) => line.lineNumber), [1, 2, 3, 4]);
  assert.equal(doc.lines[1].content, "");
  assert.equal(doc.blocks[2].content, "third");
});

test("DOCX body preserves paragraph and table interleaving", () => {
  const doc = normalizeAttachment({
    fileName: "template.docx",
    body: [
      { type: "paragraph", text: "实验目的", style: "Heading 1" },
      { type: "table", rows: [["项目", "结果"], ["A", "通过"]] },
      { type: "paragraph", text: "实验总结" },
    ],
  });
  assert.equal(doc.structure, "ordered-body");
  assert.deepEqual(doc.blocks.map((block) => block.type), ["TEXT", "TABLE", "TEXT"]);
  assert.equal(doc.blocks[1].rows[1][1], "通过");
  assert.equal(doc.tables.length, 1);
});

test("DOCX fallback reports lost paragraph/table interleaving", () => {
  const doc = normalizeAttachment({ fileName: "x.docx", paragraphs: ["P1"], tables: [{ rows: [["A", "B"]] }] });
  assert.equal(doc.structure, "partial-structure");
  assert.ok(doc.warnings.some((warning) => warning.startsWith("body-order-not-preserved")));
});

test("PDF normalization preserves explicit page numbers", () => {
  const doc = normalizeAttachment({ fileName: "scan.pdf", pages: [{ pageNumber: 2, text: "second" }, { pageNumber: 4, text: "fourth" }] });
  assert.equal(doc.structure, "page-aware");
  assert.deepEqual(doc.blocks.map((block) => block.source.index), [2, 4]);
});

test("PDF without page data warns rather than inventing page boundaries", () => {
  const doc = normalizeAttachment({ fileName: "x.pdf", text: "flat text" });
  assert.equal(doc.structure, "text-only");
  assert.ok(doc.warnings[0].includes("page-boundaries-unavailable"));
});

test("Python files are represented as code and never executed", () => {
  const doc = normalizeAttachment({ fileName: "main.py", text: "print('hello')" });
  assert.equal(doc.execution, "never");
  assert.equal(doc.blocks[0].type, "CODE");
  assert.equal(doc.blocks[0].language, "python");
});

test("failed upstream parse is preserved as a failed document", () => {
  const doc = normalizeAttachment({ fileName: "x.pdf", parseSuccess: false, error: "encrypted" });
  assert.equal(doc.parseSuccess, false);
  assert.equal(doc.structure, "unavailable");
  assert.equal(doc.blocks.length, 0);
});

test("semantic detector finds code, screenshot, summary and question headings", () => {
  const regions = detectSemanticRegions(["实验代码", "", "运行截图", "", "实验总结", "", "思考题", ""]);
  assert.deepEqual(regions.map((region) => region.type), ["CODE", "IMAGE", "SUMMARY", "QUESTION_ANSWER"]);
  assert.deepEqual(regions.map((region) => region.targetIndex), [1, 3, 5, 7]);
});

test("inline filled heading text is not treated as a blank placeholder", () => {
  const regions = detectSemanticRegions(["实验总结：本次实验完成了文件读写", ""]);
  assert.deepEqual(regions, []);
});

test("teacher comments are marked ignored and never become fill regions", () => {
  const regions = detectSemanticRegions(["教师评语", "", "实验总结", ""]);
  assert.equal(regions[0].status, "ignored");
  assert.equal(mergeFillRegions([], regions).length, 1);
  assert.equal(mergeFillRegions([], regions)[0].type, "SUMMARY");
});

test("chapter headings and caution notes are not treated as fill targets", () => {
  const regions = detectSemanticRegions(["五、实验结果与分析", "（注意：按实际结果填写）", "实验总结", ""]);
  assert.equal(regions.length, 1);
  assert.equal(regions[0].type, "SUMMARY");
});

test("filled content is not overwritten as a blank target", () => {
  const regions = detectSemanticRegions(["实验总结", "本次实验完成了文件读写，结果符合预期。", ""]);
  assert.equal(regions[0].status, "review-required");
  assert.equal(regions[0].targetIndex, null);
});

test("semantic regions take priority over generic blank regions", () => {
  const merged = mergeFillRegions(
    [{ paragraphIndex: 2, key: "blank_2" }, { paragraphIndex: 5, key: "blank_5" }],
    [{ type: "CODE", targetIndex: 2, confidence: 0.94, status: "blank-target-found" }],
  );
  assert.equal(merged.length, 2);
  assert.equal(merged[0].type, "CODE");
  assert.equal(merged[0].origin, "semantic");
  assert.equal(merged[1].origin, "blank-detector");
});

test("semantic collision keeps the higher-confidence classification", () => {
  const merged = mergeFillRegions([], [
    { type: "CODE", targetIndex: 3, confidence: 0.8, status: "blank-target-found" },
    { type: "IMAGE", targetIndex: 3, confidence: 0.95, status: "blank-target-found" },
  ]);
  assert.equal(merged.length, 1);
  assert.equal(merged[0].type, "IMAGE");
});

test("content block validation accepts supported text, code and table blocks", () => {
  const result = validateContentBlocks([
    { type: "TEXT", content: "解释" },
    { type: "CODE", language: "python", content: "print(1)" },
    { type: "TABLE", headers: ["A"], rows: [["1"]] },
  ]);
  assert.equal(result.valid, true);
  assert.equal(result.errors.length, 0);
});

test("image blocks require an existing asset reference", () => {
  assert.equal(validateContentBlocks([{ type: "IMAGE", evidence: "verified" }]).valid, false);
  assert.equal(validateContentBlocks([{ type: "IMAGE", assetRef: "attachment://image-1", evidence: "verified" }]).valid, true);
});

test("illustrative and mock screenshots cannot silently count as evidence", () => {
  const result = validateContentBlocks([
    { type: "IMAGE", assetRef: "generated://diagram", evidence: "illustrative" },
    { type: "IMAGE", assetRef: "generated://terminal", sourceKind: "mock-terminal" },
  ]);
  assert.equal(result.valid, true);
  assert.ok(result.warnings.some((warning) => warning.includes("not-experimental-evidence")));
  assert.ok(result.warnings.some((warning) => warning.includes("simulated-screen")));
});

test("DOCX render plan preserves order for multiple blocks in one placeholder", () => {
  const plan = buildDocxRenderPlan(
    [{ placeholderId: "P1", paragraphIndex: 4 }],
    { P1: [{ type: "TEXT", content: "说明" }, { type: "CODE", language: "python", content: "print(1)" }, { type: "IMAGE", assetRef: "attachment://run.png", evidence: "verified" }] },
  );
  assert.equal(plan.valid, true);
  assert.deepEqual(plan.operations.map((op) => op.operation), ["replace-paragraph", "insert-after-previous-block", "insert-after-previous-block"]);
  assert.deepEqual(plan.operations.map((op) => op.blockIndex), [0, 1, 2]);
  assert.deepEqual(plan.operations.map((op) => op.afterBlockIndex), [null, 0, 1]);
});

test("DOCX render plan rejects two regions targeting the same paragraph", () => {
  const plan = buildDocxRenderPlan(
    [{ placeholderId: "A", paragraphIndex: 1 }, { placeholderId: "B", paragraphIndex: 1 }],
    { A: [{ type: "TEXT", content: "a" }], B: [{ type: "TEXT", content: "b" }] },
  );
  assert.equal(plan.valid, false);
  assert.ok(plan.errors.some((error) => error.includes("same-paragraph")));
});

test("render plan rejects unknown block types and malformed blocks", () => {
  const plan = buildDocxRenderPlan([{ placeholderId: "X", paragraphIndex: 0 }], { X: [{ type: "AUDIO", content: "x" }] });
  assert.equal(plan.valid, false);
});

test("document summary reports parse structure and block counts", () => {
  const doc = normalizeAttachment({ fileName: "x.py", text: "pass" });
  const summary = summarizeDocument(doc);
  assert.equal(summary.fileType, "py");
  assert.equal(summary.blockCounts.CODE, 1);
  assert.equal(summary.parseSuccess, true);
});
