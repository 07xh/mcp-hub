import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

const schemaUrl = new URL('./content-block.schema.json', import.meta.url);

test('ContentBlock schema is versioned and requires the complete document envelope', async () => {
  const schema = JSON.parse(await readFile(schemaUrl, 'utf8'));
  assert.equal(schema.$schema, 'https://json-schema.org/draft/2020-12/schema');
  assert.equal(schema.type, 'object');
  assert.deepEqual(schema.required, ['schema_version','doc_meta','blocks']);
  assert.equal(schema.properties.schema_version.const, '1.0');
  assert.equal(schema.properties.blocks.type, 'array');
});

test('document metadata declares parser status, page range, cursor, and warnings', async () => {
  const schema = JSON.parse(await readFile(schemaUrl, 'utf8'));
  const meta = schema.properties.doc_meta;
  for (const key of [
    'file_name','detected_type','parse_status','parser_version','total_blocks',
    'returned_range','next_cursor','truncated_reason','warnings',
  ]) assert.ok(meta.required.includes(key), key);
  assert.deepEqual(meta.properties.parse_status.enum, [
    'SUCCESS','SCANNED_NO_TEXT','LOW_CONFIDENCE_TEXT',
    'UNSUPPORTED_ENCODING','PARTIAL','FAILED',
  ]);
  assert.ok(meta.properties.returned_range.required.includes('start_block_index'));
  assert.ok(meta.properties.returned_range.required.includes('end_block_index_exclusive'));
});

test('ContentBlock MVP pins the five block types and their required fields', async () => {
  const schema = JSON.parse(await readFile(schemaUrl, 'utf8'));
  const variants = schema.properties.blocks.items.oneOf;
  const byType = Object.fromEntries(variants.map(variant => [variant.properties.type.const, variant]));
  assert.deepEqual(Object.keys(byType).sort(), ['code','heading','list','paragraph','table']);
  for (const [type, variant] of Object.entries(byType)) {
    for (const common of ['id','index','type']) assert.ok(variant.required.includes(common), type + '.' + common);
  }
  for (const [type, field] of Object.entries({
    heading:'level', paragraph:'text', table:'rows', list:'items', code:'text',
  })) assert.ok(byType[type].required.includes(field), type + '.' + field);
});
