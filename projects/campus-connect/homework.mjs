// Parse inert HTML into a small tree. Only explicit record checks need input fields.
const voidTags = new Set(['area','base','br','col','embed','hr','img','input','link','meta','param','source','track','wbr']);
export function homeworkTree(html, includeRecordFields = false) {
  const root = {tag:'#root', attrs:{}, children:[]};
  const stack = [root];
  const sanitized = html.replace(/<!--[\s\S]*?-->|<(script|style|template|noscript)\b[^>]*>[\s\S]*?<\/\1\s*>/gi,'');
  const tokens = /<\/?[a-zA-Z][\w:-]*(?:[^<>"']|"[^"]*"|'[^']*')*>|[^<]+|</g;
  const textareaEnd = /<\/textarea\s*>/gi;
  for (let match; (match = tokens.exec(sanitized));) {
    const token = match[0];
    const opening = token.match(/^<(\/?)([a-z][\w:-]*)/i);
    if (!opening) {
      stack.at(-1).children.push(token);
      continue;
    }
    const tag = opening[2].toLowerCase();
    if (opening[1]) {
      const close = stack.findLastIndex(node => node.tag === tag);
      if (close > 0) stack.length = close;
      continue;
    }
    if (tag === 'input' && !includeRecordFields) continue;
    if (tag === 'li') {
      const list = stack.findLastIndex(node => node.tag==='ul' || node.tag==='ol' || node.tag==='menu');
      const previous = stack.findLastIndex(node => node.tag==='li');
      if (previous>list) stack.length = previous;
    }
    const attrs = Object.create(null);
    for (const attr of token.slice(opening[0].length,-1).matchAll(/([^\s=/<>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g)) {
      attrs[attr[1].toLowerCase()] = attr[2] ?? attr[3] ?? attr[4] ?? '';
    }
    if (tag==='input' && ![attrs.id,attrs.name].some(name=>name==='workId' || name==='workAnswerId')) continue;
    const node = {tag,attrs,children:[]};
    stack.at(-1).children.push(node);
    if (tag==='textarea') {
      textareaEnd.lastIndex = tokens.lastIndex;
      const closing = textareaEnd.exec(sanitized);
      if (closing) {
        node.children.push(sanitized.slice(tokens.lastIndex,closing.index));
        tokens.lastIndex = textareaEnd.lastIndex;
        continue;
      }
    }
    if (!voidTags.has(tag) && !token.endsWith('/>') && stack.length < 100) stack.push(node);
  }
  return root;
}
const hasClass = (node, name) => (node.attrs.class ?? '').split(/\s+/).includes(name);
const isHomeworkHidden = node => Object.hasOwn(node.attrs,'hidden') || node.attrs['aria-hidden'] === 'true' ||
  /(?:^|;)\s*(?:opacity\s*:\s*(?:0(?:\.0+)?|\.0+)%?|content-visibility\s*:\s*hidden)\s*(?:!important\s*)?(?:;|$)/i.test(node.attrs.style ?? '') ||
  ['element-invisible-hidden','hidden','hide','displayNone'].some(name => hasClass(node,name)) ||
  /(?:^|;)\s*(?:display\s*:\s*none|visibility\s*:\s*hidden)\b/i.test(node.attrs.style ?? '');
export function* homeworkNodes(node, omit) {
  if (!node || typeof node === 'string' || isHomeworkHidden(node) || omit?.(node)) return;
  yield node;
  for (const child of node.children) yield* homeworkNodes(child,omit);
}
const homeworkFind = (node, predicate) => [...homeworkNodes(node)].find(predicate);
export function homeworkText(node, entityDecoder, omit = () => false, preserve = null) {
  if (!node) return '';
  if (typeof node === 'string') return entityDecoder(node);
  if (isHomeworkHidden(node) || omit(node)) return '';
  if (node.tag === 'br') return '\n';
  if (preserve && (node.tag === 'pre' ||
      /(?:^|;)\s*white-space\s*:\s*(?:pre|pre-wrap|break-spaces)\s*(?:!important\s*)?(?:;|$)/i.test(node.attrs.style ?? '') ||
      (node.tag === 'code' && /\n/.test(homeworkText(node,entityDecoder,omit))))) {
    return '\n'+preserve(homeworkText(node,entityDecoder,omit))+'\n';
  }
  const lines = ['p','div','li','tr','section'].includes(node.tag);
  const result = node.children.map(child => homeworkText(child,entityDecoder,omit,preserve)).join('');
  return lines ? '\n'+result+'\n' : result;
}
const cleanHomeworkText = value => value.replace(/[^\S\n]+/g,' ').replace(/ *\n */g,'\n').replace(/\n{3,}/g,'\n\n').trim();
// Normalize prose, but never collapse leading spaces or tabs in an explicitly
// preformatted block. Do not infer a code layout from flat upstream text.
function homeworkDisplayText(node,decode,omit) {
  const blocks=[];
  // Protect nonbreaking spaces before the shared decoder converts them to ASCII.
  const richDecode=value=>decode(value.replace(/&(?:nbsp|#0*160|#x0*a0);/gi,'\u00a0'));
  const rendered=homeworkText(node,richDecode,omit,value=>{
    const block=value.replace(/\r\n?/g,'\n').replaceAll('\u00a0',' ')
      .replace(/^(?:[ \t]*\n)+|(?:\n[ \t]*)+$/g,'');
    return '\u0000'+(blocks.push(block)-1)+'\u0000';
  });
  return cleanHomeworkText(rendered.replace(/\u00a0+/g,spaces=>'\u0000'+(blocks.push(' '.repeat(spaces.length))-1)+'\u0000')).replace(/\u0000(\d+)\u0000/g,(match,index)=>blocks[index]??match);
}
const homeworkImageOrigins = new Set(['https://p.ananas.chaoxing.com','https://img1.chaoxing.com','https://mooc1.chaoxing.com','https://mooc2-ans.chaoxing.com']);
function homeworkMedia(node, entityDecoder, omit) {
  const images = [];
  const formulas = [];
  for (const child of homeworkNodes(node,omit)) {
    if (child.tag === 'img') {
      const alt = entityDecoder(child.attrs.alt ?? '').slice(0,500);
      try {
        const url = new URL(entityDecoder(child.attrs['data-original'] ?? child.attrs.src ?? ''),'https://mooc1.chaoxing.com');
        if (homeworkImageOrigins.has(url.origin) && !url.username && !url.password && !url.search && !url.hash &&
            /^\/(?:star3\/|mooc-ans\/image\/|upload\/|images?\/)/.test(url.pathname)) {
          images.push({url:url.href,alt});
        } else if (alt) images.push({alt});
      } catch { if (alt) images.push({alt}); }
      if (/\\[a-zA-Z]+|^\$/.test(alt)) formulas.push({format:'latex',expression:alt});
    }
    if (child.tag === 'math' || hasClass(child,'math-tex')) {
      const text = cleanHomeworkText(homeworkText(child,entityDecoder,omit)).slice(0,1200);
      if (text) formulas.push({format:child.tag === 'math' ? 'mathml_text' : 'latex',expression:text});
    }
  }
  return {images,formulas};
}

const classNode = (node, name) => node && homeworkFind(node, candidate => hasClass(candidate,name));
const gradedStatus = status => /^(?:已完成|已批阅|已批改)$/.test(status);
export function renderedHomeworkHeading(node) {
  if (typeof node==='string' || node.tag!=='h3' || !hasClass(node,'mark_name') || !hasClass(node,'workTextWrap') ||
      node.attrs['aria-hidden']!=='true' || /(?:^|\s)(?:sr-only|sr_only|visually-hidden)(?:\s|$)/.test(node.attrs.class ?? '')) return null;
  const attrs = {...node.attrs};
  delete attrs['aria-hidden'];
  const heading = {...node,attrs};
  return isHomeworkHidden(heading) ? null : heading;
}
function numberIn(text, pattern) {
  const value = text.match(pattern)?.[1];
  return value == null ? null : Number(value);
}
function questionMarks(row, heading, score, text, singleQuestionGrade) {
  const scoreText = text(classNode(score ?? row,'totalScore'));
  const fraction = scoreText.match(/(?:得分\s*[:：]\s*)?(\d+(?:\.\d+)?)\s*(?:分\s*)?[\/／]\s*(\d+(?:\.\d+)?)/);
  const explicitPoints = numberIn(text(classNode(heading ?? row,'colorShallow')),/(\d+(?:\.\d+)?)\s*分/) ??
    numberIn(text(heading),/(?:满分|本题分值|分值)\s*[:：]\s*(\d+(?:\.\d+)?)/);
  const points = explicitPoints ?? (fraction ? Number(fraction[2]) : singleQuestionGrade?.full_score ?? null);
  const numericScore = fraction ? Number(fraction[1]) :
    numberIn(scoreText,/^(?:得分\s*[:：]?\s*)?(\d+(?:\.\d+)?)\s*分?$/) ?? singleQuestionGrade?.score ?? null;
  const marks = score ? [...homeworkNodes(score)] : [];
  const hasMark = (...names) => marks.some(node => names.some(name => hasClass(node,name)));
  let verdict = null;
  if (hasMark('marking_bandui','marking_banDui','marking_half')) verdict = 'partial';
  else if (hasMark('marking_cuo')) verdict = 'incorrect';
  else if (hasMark('marking_dui')) verdict = 'correct';
  if (points > 0 && numericScore != null && numericScore < points) {
    verdict = numericScore > 0 ? 'partial' : 'incorrect';
  } else if (!verdict && points > 0 && numericScore === points) {
    verdict = 'correct';
  }
  return {points,score:numericScore,verdict};
}
export function homeworkQuestions(html, entityDecoder, status, metadata) {
  const tree = homeworkTree(html);
  const markTable = classNode(tree,'mark_table');
  if (!markTable) return null;
  const text = node => cleanHomeworkText(homeworkText(node,entityDecoder));
  const questions = [];
  const visibleRows = [...homeworkNodes(markTable)].filter(n => hasClass(n,'questionLi')&&!isHomeworkHidden(n));
  const rowPosition=new Map(visibleRows.map((row,i)=>[row,i+1]));
  const emitted=new Set();
  const singleQuestionGrade = gradedStatus(status) && visibleRows.length === 1 && metadata?.question_count === 1 ?
    {full_score:metadata.full_score,score:metadata.score == null ? null : Number(metadata.score)} : null;
  for (const group of [...homeworkNodes(markTable)].filter(n => hasClass(n,'mark_item'))) {
    const groupText = text(classNode(group,'type_tit'));
    const type = groupText.match(/单选题|多选题|不定项选择题|判断题|填空题|简答题|论述题|计算题|编程题|程序题|名词解释|匹配题|阅读理解|复合题|其他题/)?.[0] ?? null;
    for (const row of [...homeworkNodes(group)].filter(n => hasClass(n,'questionLi'))) {
      const stem = classNode(row,'qtContent');
      if (!stem||!rowPosition.has(row)||emitted.has(row)) continue;
      emitted.add(row);
      const name = classNode(row,'mark_name');
      const score = classNode(row,'mark_score');
      const optionsNode = classNode(row,'qtDetail');
      const options = [];
      for (const option of optionsNode?.children ?? []) {
        if (typeof option === 'string' || isHomeworkHidden(option)) continue;
        const value = text(option);
        const m = value.match(/^([A-Z])(?:[.．、:：]|\s)\s*([\s\S]*)$/);
        const media = homeworkMedia(option,entityDecoder);
        if (value || media.images.length || media.formulas.length) options.push({label:m?.[1] ?? null,text:m?.[2] ?? value,...media});
      }
      const marks = questionMarks(row,name,score,text,singleQuestionGrade);
      const studentAnswer = classNode(row,'stuAnswerContent');
      const publicAnswer = classNode(row,'rightAnswerContent');
      const published = gradedStatus(status) && publicAnswer && [...homeworkNodes(row)].some(n =>
        (hasClass(n,'colorGreen') || hasClass(n,'fontWeight')) &&
        /^(?:正确答案|参考答案)\s*[:：]/.test(text(n)));
      const released = published ? {text:text(publicAnswer),...homeworkMedia(publicAnswer,entityDecoder)} : null;
      const feedback = [...homeworkNodes(row)].filter(n => hasClass(n,'pcon')).map(text).filter(Boolean);
      questions.push({
        number:rowPosition.get(row),type,stem:text(stem),
        points:marks.points,
        options,...homeworkMedia(stem,entityDecoder),
        student_answer:studentAnswer ? {text:text(studentAnswer),...homeworkMedia(studentAnswer,entityDecoder)} : null,
        published_answer:released && (released.text || released.images.length || released.formulas.length) ? released : null,
        grading:{verdict:marks.verdict,score:marks.score,feedback},
      });
    }
  }
  return questions;
}

function pendingSubmissionForm(tree,record) {
  if (!record) return null;
  const forms = [...homeworkNodes(tree)].filter(node=>node.tag==='form' &&
    (node.attrs.id==='submitForm' || node.attrs.name==='submitForm'));
  if (forms.length!==1) return null;
  const fields = [...homeworkNodes(tree)].filter(node=>node.tag==='input');
  const hasRecordField = (key,value)=>{
    const matches = fields.filter(node=>node.attrs.id===key || node.attrs.name===key);
    return matches.length===1 && matches[0].attrs.value===value;
  };
  return hasRecordField('workId',record.workId) && hasRecordField('workAnswerId',record.answerId) ? forms[0] : null;
}
export function pendingHomeworkContent(html,entityDecoder,record) {
  const tree = homeworkTree(html,Boolean(record));
  const submissionForm = pendingSubmissionForm(tree,record);
  const table = homeworkFind(tree,node=>hasClass(node,'mark_table') && hasClass(node,'ans-cc'));
  const questions = [];
  const submissions = [];
  if (!table) return {questions,submissions};
  const omit = node=>['stem_answer','stuAnswerContent','rightAnswerContent','teacherAnswerContent',
    'referenceAnswer','answerBg','answer','analysis','rightAnswer','correctAnswer','correct']
    .some(name=>hasClass(node,name));
  const omitReferences = node=>['rightAnswerContent','teacherAnswerContent','referenceAnswer','analysis','correctAnswer']
    .some(name=>hasClass(node,name));
  const answers = new Map();
  if (submissionForm) {
    for (const area of homeworkNodes(submissionForm,omitReferences)) {
      if (!hasClass(area,'stem_answer')) continue;
      const editors = [...homeworkNodes(area,omitReferences)].filter(node=>node.tag==='textarea' &&
        [node.attrs.id,node.attrs.name].some(name=>/^answer\d+$/i.test(name??'')));
      if (editors.length!==1) continue;
      const payload = entityDecoder(editors[0].children.join('')).trim();
      if (!payload) continue;
      const answer = homeworkTree(payload);
      answers.set(editors[0],answer);
      submissions.push(answer);
    }
  }
  const rows = [...homeworkNodes(table,omit)].filter(node=>hasClass(node,'questionLi'));
  for (const [position,row] of rows.entries()) {
    const matched = [...homeworkNodes(row,omitReferences)].filter(node=>answers.has(node));
    const answer = matched.length===1 ? answers.get(matched[0]) : null;
    const heading = row.children.map(renderedHomeworkHeading).find(Boolean) ??
      [...homeworkNodes(row,omit)].find(node=>node.tag==='h3' && hasClass(node,'mark_name'));
    if (!heading || omit(heading)) continue;
    const stem = cleanHomeworkText(homeworkText(heading,entityDecoder,omit));
    const media = homeworkMedia(heading,entityDecoder,omit);
    if (!stem && !media.images.length && !media.formulas.length) continue;
    const student_answer = answer ? {text:cleanHomeworkText(homeworkText(answer,entityDecoder)),...homeworkMedia(answer,entityDecoder)} : null;
    questions.push({number:position+1,type:null,stem,points:null,options:[],...media,student_answer,published_answer:null,
      grading:{verdict:null,score:null,feedback:[]}});
  }
  return {questions,submissions};
}

export function pendingHomeworkQuestions(html,entityDecoder) {
  return pendingHomeworkContent(html,entityDecoder).questions;
}


// In this exact assigned-page layout aria-hidden removes the label and body
// from the accessibility tree, not from the visual page. Never relax other
// visibility rules, descend into form controls, or unhide arbitrary nodes.
function assignedVisualChoices(group,decode,blocked) {
  const rows=group.children.filter(n=>typeof n!=='string' && !isHomeworkHidden(n) && !blocked(n) &&
    n.tag==='div' && hasClass(n,'answerBg') && hasClass(n,'workTextWrap'));
  if(rows.length<2 || rows.length>12)return [];
  const unhideFromAccessibility=node=>{
    const attrs={...node.attrs};
    delete attrs['aria-hidden'];
    const rendered={...node,attrs};
    return isHomeworkHidden(rendered) || blocked(rendered) ||
      /(?:^|\s)(?:sr-only|sr_only|visually-hidden)(?:\s|$)/.test(attrs.class ?? '') ? null : rendered;
  };
  const result=rows.map((row,i)=>{
    const parts=row.children.filter(n=>typeof n!=='string' && n.attrs['aria-hidden']==='true');
    if(parts.length!==2 || parts[0].tag!=='span' || parts[1].tag!=='div')return null;
    const labelNode=unhideFromAccessibility(parts[0]);
    const body=unhideFromAccessibility(parts[1]);
    const label=cleanHomeworkText(homeworkText(labelNode,decode,blocked));
    if(!body || label!==String.fromCharCode(65+i))return null;
    const text=homeworkText(body,decode,blocked).replace(/^[\t\r\n ]+|[\t\r\n ]+$/g,'').replaceAll('\u00a0',' ');
    const content=homeworkMedia(body,decode,blocked);
    return text.trim() || content.images.length || content.formulas.length ?
      {label,position:i+1,text,...content} : null;
  });
  return result.every(Boolean) ? result : [];
}

// Read only visible teacher material; never read an answer editor or answer key.
export function teacherHomeworkQuestions(html, decode) {
  const table = classNode(homeworkTree(html),'mark_table');
  if (!table) return [];
  const blocked = node => ['input','button','textarea','select','iframe'].includes(node.tag) ||
    ['stuAnswerContent','rightAnswerContent','teacherAnswerContent','referenceAnswer','analysis',
      'rightAnswer','correctAnswer','mark_score'].some(name=>hasClass(node,name)) ||
    (node.tag==='a' && /(?:javascript:|\/(?:start|save|submit)\b)/i.test(decode(node.attrs.href ?? '')));
  const omit = node=>blocked(node) || hasClass(node,'stem_answer');
  const text = node=>homeworkDisplayText(node,decode,omit);
  const optionText = node=>homeworkDisplayText(node,decode,blocked);
  const find = (node,name)=>[...homeworkNodes(node,omit)].find(n=>hasClass(n,name));
  const rows = [...homeworkNodes(table,omit)].filter(n=>hasClass(n,'questionLi'));
  const groups = [...homeworkNodes(table,omit)].filter(n=>hasClass(n,'mark_item'));
  const kind = /不定项选择题|单选题|多选题|判断题|填空题|简答题|论述题|计算题|编程题|程序题|名词解释|匹配题|阅读理解|复合题|其他题/;
  const items = [];
  for (const [index,row] of rows.entries()) {
    const title = find(row,'mark_name') ?? row.children.map(renderedHomeworkHeading).find(Boolean);
    const prompt = find(row,'qtContent') ?? title;
    if (!prompt) continue;
    const stem = text(prompt);
    const media = homeworkMedia(prompt,decode,omit);
    if (!stem && !media.images.length && !media.formulas.length) continue;
    const group = groups.find(g=>[...homeworkNodes(g,omit)].includes(row));
    const type = (text(find(group,'type_tit'))+' '+text(title)).match(kind)?.[0] ?? null;
    const points = numberIn(text(find(title,'colorShallow')),/(\d+(?:\.\d+)?)\s*分/) ??
      numberIn(text(title),/(?:满分|本题分值|分值)\s*[:：]\s*(\d+(?:\.\d+)?)/);
    // Some assigned pages render their official choice list inside stem_answer.
    // Permit only positively identified groups of visible A/B/... options there;
    // textareas, field values and answer-key subtrees remain excluded.
    const optionNodes = [...homeworkNodes(row,blocked)].filter(n=>n!==row && n!==prompt && n!==title);
    const known = n=>['qtDetail','mark_letter','option-list','option_list','choice-list'].some(k=>hasClass(n,k));
    const optionGroups = [...optionNodes.filter(known),...optionNodes.filter(n=>
      !known(n) && (n.tag==='ul' || n.tag==='ol' || n.attrs.role==='list' ||
        n.children.filter(child=>typeof child!=='string' && child.tag==='label').length>=2))];
    let options = optionNodes.filter(n=>n.tag==='div' && hasClass(n,'qtDetail') && hasClass(n,'stem_answer'))
      .map(n=>assignedVisualChoices(n,decode,blocked)).find(result=>result.length) ?? [];
    for (const optionGroup of options.length ? [] : optionGroups) {
      const groupOptions = [];
      for (const option of optionGroup.children) {
        if (typeof option==='string' || isHomeworkHidden(option) || blocked(option)) continue;
        const displayed = optionText(option);
        const inline = displayed.match(/^\[?([A-Z])(?:[.．、:：)\]）]|\s|$)\s*([\s\S]*)$/);
        let label=inline?.[1], body=inline?.[2];
        if (!label) {
          const labelNode = [...homeworkNodes(option,blocked)].find(n=>n!==option &&
            ['span','em','i','b','strong','div'].includes(n.tag) &&
            /^[A-Z][.．、:：)）]?$/.test(optionText(n)));
          const visibleLabel = labelNode && optionText(labelNode);
          if (visibleLabel && displayed.startsWith(visibleLabel)) {
            label=visibleLabel[0];
            body=homeworkDisplayText(option,decode,n=>n===labelNode||blocked(n));
          }
        }
        const optMedia = homeworkMedia(option,decode,blocked);
        if (!label || (!body && !optMedia.images.length && !optMedia.formulas.length)) {
          groupOptions.length=0;
          break;
        }
        groupOptions.push({label,text:body ?? '',...optMedia});
      }
      if(groupOptions.length>=2 && groupOptions.length<=12 &&
         groupOptions.every((option,i)=>option.label===String.fromCharCode(65+i))) {options=groupOptions;break;}
    }
    if(!options.length) {
      for(const container of optionNodes.filter(n=>hasClass(n,'qtDetail') || hasClass(n,'stem_answer'))) {
        const children=container.children.filter(n=>typeof n!=='string'&&!isHomeworkHidden(n)&&!blocked(n));
        const visibleRows=[...homeworkNodes(container,blocked)].filter(n=>hasClass(n,'answerBg'));
        if(visibleRows.length<2 || visibleRows.length>12)continue;
        const rendered=visibleRows.map((option,i)=>{
          const childIndex=children.indexOf(option);
          const sibling=childIndex>=0 ? children[childIndex+1] : null;
          const node=[...homeworkNodes(option,blocked)].find(n=>hasClass(n,'workTextWrap')) ??
            (sibling && hasClass(sibling,'workTextWrap') && !hasClass(sibling,'answerBg') ? sibling : null);
          if(!node)return null;
          const value=optionText(node);
          const content=homeworkMedia(node,decode,blocked);
          if(!value&&!content.images.length&&!content.formulas.length)return null;
          return {position:i+1,label:null,text:value,...content};
        });
        if(rendered.every(Boolean)){options=rendered;break;}
      }
    }
    const optionAccess = options.length ? 'visible' : type && /选择|单选|多选/.test(type) ? 'not_exposed' : 'unknown';
    const printed=text(title).match(/^(?:第\s*([1-9]\d{0,4})\s*题|([1-9]\d{0,4})\s*[.．、](?!\d))/);
    const number=printed?Number(printed[1]??printed[2]):index+1;
    items.push({number,number_source:printed?'heading':'position',type,stem,points,options,option_access:optionAccess,...media});
  }
  return items;
}

export function homeworkPage(items, offset = 0, limit = 10) {
  return {total:items.length,offset,items:items.slice(offset,offset+limit),
    next_offset:offset+limit<items.length ? offset+limit : null};
}

export function hasHomeworkPeerPage(html) {
  const tree = homeworkTree(html);
  return Boolean(classNode(tree,'taskTitle') && classNode(tree,'dataBody') && classNode(tree,'dataHead'));
}
