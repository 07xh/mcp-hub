export const ATTACHMENT_LIMIT_BYTES = 8 * 1024 * 1024;

export const ATTACHMENT_DISCOVERY_EXTENSIONS = Object.freeze([
  'docx','pdf','doc','xlsx','xls','pptx','ppt','txt','zip','rar',
  'png','jpg','jpeg','csv','py',
]);

export const ATTACHMENT_EXTENSION_PATTERN = new RegExp(
  '\\.(' + ATTACHMENT_DISCOVERY_EXTENSIONS.join('|') + ')$',
  'i',
);

export const DOCUMENT_PARSER_REGISTRY = Object.freeze({
  docx: 'rc1-ooxml-docx-v1',
  pdf: 'unpdf@3.0.0+cmap',
  txt: 'text-lines-v1',
  csv: 'csv-records-v1',
  py: 'text-lines-v1',
  xlsx: 'rc1-ooxml-xlsx-v1',
  pptx: 'rc1-ooxml-pptx-v1',
});

export const OPTIONAL_PARSER_REGISTRY = Object.freeze({
  png: 'workers-ai-vision-ocr-v1',
  jpeg: 'workers-ai-vision-ocr-v1',
});

export const PARSE_SUPPORTED_EXTENSIONS = Object.freeze(Object.keys(DOCUMENT_PARSER_REGISTRY));
export const OPTIONAL_PARSE_EXTENSIONS = Object.freeze(Object.keys(OPTIONAL_PARSER_REGISTRY));
export const TEXT_LINE_EXTENSIONS = Object.freeze(['txt','csv','py']);
export const OFFICE_PARSER_EXTENSIONS = Object.freeze(['docx','xlsx','pptx']);

export function getDocumentCapabilities(env = {}) {
  const supportsOcr = typeof env?.AI?.run === 'function';
  return {
    schema_version: '1.0',
    attachment_discovery_extensions: [...ATTACHMENT_DISCOVERY_EXTENSIONS],
    parse_supported_extensions: [...PARSE_SUPPORTED_EXTENSIONS],
    optional_parse_extensions: supportsOcr ? [...OPTIONAL_PARSE_EXTENSIONS] : [],
    max_size_bytes: ATTACHMENT_LIMIT_BYTES,
    supports_ocr: supportsOcr,
    supported_block_types: [],
    response_formats: ['legacy'],
    pagination: {
      modes: ['offset_limit'],
      default_limit: 5,
      max_limit: 5,
      offset_min: 0,
      offset_max: 10000,
    },
    parser_versions: {...DOCUMENT_PARSER_REGISTRY},
    optional_parser_versions: supportsOcr ? {...OPTIONAL_PARSER_REGISTRY} : {},
    ocr: {
      available: supportsOcr,
      requires_explicit_request: true,
      max_calls_per_page: 1,
    },
  };
}
