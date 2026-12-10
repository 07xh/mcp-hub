import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ATTACHMENT_DISCOVERY_EXTENSIONS,
  ATTACHMENT_EXTENSION_PATTERN,
  ATTACHMENT_LIMIT_BYTES,
  DOCUMENT_PARSER_REGISTRY,
  OPTIONAL_PARSE_EXTENSIONS,
  PARSE_SUPPORTED_EXTENSIONS,
  getDocumentCapabilities,
} from './capabilities.mjs';

test('attachment discovery metadata matches every extension recognized by the filename pattern', () => {
  const expected = [
    'docx','pdf','doc','xlsx','xls','pptx','ppt','txt','zip','rar',
    'png','jpg','jpeg','csv','py',
  ];
  assert.deepEqual(ATTACHMENT_DISCOVERY_EXTENSIONS, expected);
  for (const extension of expected) {
    assert.equal(ATTACHMENT_EXTENSION_PATTERN.test('sample.' + extension), true, extension);
  }
  assert.equal(ATTACHMENT_EXTENSION_PATTERN.test('sample.exe'), false);
});

test('parser capability registry lists only implemented base parsers', () => {
  assert.deepEqual(PARSE_SUPPORTED_EXTENSIONS, ['docx','pdf','txt','csv','py','xlsx','pptx']);
  assert.deepEqual(Object.keys(DOCUMENT_PARSER_REGISTRY), PARSE_SUPPORTED_EXTENSIONS);
  assert.deepEqual(OPTIONAL_PARSE_EXTENSIONS, ['png','jpeg']);
  assert.equal(ATTACHMENT_DISCOVERY_EXTENSIONS.includes('xlsx'), true);
  assert.equal(PARSE_SUPPORTED_EXTENSIONS.includes('xlsx'), true);
  assert.equal(PARSE_SUPPORTED_EXTENSIONS.includes('png'), false);
});

test('document capabilities report the RC1 limits and legacy-only response contract', () => {
  const capabilities = getDocumentCapabilities({});
  assert.equal(capabilities.schema_version, '1.0');
  assert.deepEqual(capabilities.attachment_discovery_extensions, ATTACHMENT_DISCOVERY_EXTENSIONS);
  assert.deepEqual(capabilities.parse_supported_extensions, PARSE_SUPPORTED_EXTENSIONS);
  assert.deepEqual(capabilities.optional_parse_extensions, []);
  assert.equal(capabilities.max_size_bytes, 8 * 1024 * 1024);
  assert.equal(capabilities.max_size_bytes, ATTACHMENT_LIMIT_BYTES);
  assert.equal(capabilities.supports_ocr, false);
  assert.deepEqual(capabilities.supported_block_types, []);
  assert.deepEqual(capabilities.response_formats, ['legacy']);
  assert.deepEqual(capabilities.pagination, {
    modes: ['offset_limit'],
    default_limit: 5,
    max_limit: 5,
    offset_min: 0,
    offset_max: 10000,
  });
  assert.deepEqual(Object.keys(capabilities.parser_versions), PARSE_SUPPORTED_EXTENSIONS);
});

test('OCR capability is advertised only when a callable AI binding exists', () => {
  const unavailable = getDocumentCapabilities({AI:{}});
  const available = getDocumentCapabilities({AI:{run:async()=>({response:'ok'})}});
  assert.equal(unavailable.supports_ocr, false);
  assert.deepEqual(unavailable.optional_parse_extensions, []);
  assert.deepEqual(unavailable.optional_parser_versions, {});
  assert.equal(available.supports_ocr, true);
  assert.deepEqual(available.optional_parse_extensions, ['png','jpeg']);
  assert.deepEqual(Object.keys(available.optional_parser_versions), ['png','jpeg']);
  assert.equal(available.ocr.requires_explicit_request, true);
  assert.equal(available.ocr.max_calls_per_page, 1);
});

test('capability responses are fresh serializable values and cannot mutate the registry', () => {
  const first = getDocumentCapabilities({});
  const second = getDocumentCapabilities({});
  assert.notStrictEqual(first, second);
  assert.notStrictEqual(first.parse_supported_extensions, second.parse_supported_extensions);
  first.parse_supported_extensions.push('exe');
  first.parser_versions.exe = 'untrusted';
  assert.deepEqual(getDocumentCapabilities({}).parse_supported_extensions, ['docx','pdf','txt','csv','py','xlsx','pptx']);
  assert.equal(Object.hasOwn(getDocumentCapabilities({}).parser_versions, 'exe'), false);
});
