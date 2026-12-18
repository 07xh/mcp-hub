import {decode as realDecode} from './shared.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {homeworkQuestions, homeworkPage, hasHomeworkPeerPage, teacherHomeworkQuestions,pendingHomeworkQuestions, pendingHomeworkContent} from './homework.mjs';

const decode = value => value.replaceAll('&lt;','<');
const completed = `
<div class="mark_table"><div class="mark_item">
  <h2 class="type_tit">单选题</h2>
  <div class="questionLi">
    <h3 class="mark_name"><span class="colorShallow">（4分）</span>
      <div class="qtContent">求值 &lt; 示例 <span class="math-tex">\\(x^2\\)</span>
        <img src="https://p.ananas.chaoxing.com/star3/origin/fixture.png" alt="几何图">
        <img src="https://p.ananas.chaoxing.com/star3/hidden.png?enc=mock-token" alt="未附链接">
        <img src="https://other.example/image.png">
      </div>
    </h3>
    <ul class="qtDetail"><li>A. 0</li><li>B. 1</li></ul>
    <div class="mark_answer"><div class="mark_key">
      <div class="stuAnswerContent">A</div>
      <div class="colorGreen"><span class="fontWeight">正确答案：</span><span class="rightAnswerContent">B</span></div>
    </div></div>
    <div class="mark_score"><span class="marking_cuo"></span><span class="totalScore">0 分</span></div>
  </div>
  <div class="questionLi">
    <div class="qtContent">隐藏答案测试</div>
    <div class="colorGreen" style="display: none"><span>正确答案：</span><span class="rightAnswerContent">SECRET</span></div>
    <script>const secret = 'not visible';</script>
  </div>
</div></div>`;

test('extracts stem, options, media, grading, and released answers separately', () => {
  const [q, hidden] = homeworkQuestions(completed,decode,'已完成');
  assert.equal(q.type,'单选题');
  assert.match(q.stem,/求值 < 示例/);
  assert.equal(q.points,4);
  assert.deepEqual(q.options.map(({label,text}) => [label,text]),[['A','0'],['B','1']]);
  assert.equal(q.images.length,2);
  assert.match(q.images[0].url,/fixture.png$/);
  assert.equal(q.images[1].url,undefined);
  assert.equal(q.formulas[0].expression,'\\(x^2\\)');
  assert.equal(q.student_answer.text,'A');
  assert.equal(q.published_answer.text,'B');
  assert.equal(q.grading.verdict,'incorrect');
  assert.equal(q.grading.score,0);
  assert.equal(hidden.published_answer,null);
  assert.equal(homeworkQuestions(completed,decode,'待批阅')[0].published_answer,null);
  assert.equal(homeworkQuestions('<div>login</div>',decode,'已完成'),null);
});

test('peer page checks fixed structural markers without extracting any student rows', () => {
  const html = '<h2 class="taskTitle">报告</h2><div class="dataHead"></div>' +
    '<div class="dataBody"><div class="dataBody_td">' +
    '<div class="dataBody_name">classmate</div><div class="dataBody_StudentID">student-id</div></div></div>';
  assert.equal(hasHomeworkPeerPage(html),true);
  assert.equal(hasHomeworkPeerPage('<div>login</div>'),false);
  assert.deepEqual(homeworkPage(['first','second'],1,1),{total:2,offset:1,items:['second'],next_offset:null});
});

test('uses score evidence for partial credit even when the icon says correct', () => {
  const fraction = completed.replace('（4分）','').replace('marking_cuo','marking_dui').replace('0 分','2.5 / 4');
  const [q] = homeworkQuestions(fraction,decode,'已完成');
  assert.equal(q.points,4);
  assert.equal(q.grading.score,2.5);
  assert.equal(q.grading.verdict,'partial');
});

test('uses verified assignment totals only for a single graded question', () => {
  const html = '<div class="mark_table"><div class="mark_item"><div class="questionLi">' +
    '<div class="qtContent">实验报告</div></div></div></div>';
  const metadata = {question_count:1,full_score:100,score:'98.4'};
  const [q] = homeworkQuestions(html,decode,'已完成',metadata);
  assert.deepEqual([q.points,q.grading.score,q.grading.verdict],[100,98.4,'partial']);
  assert.equal(homeworkQuestions(html,decode,'待批阅',metadata)[0].grading.verdict,null);
  assert.equal(homeworkQuestions(html,decode,'已完成',{...metadata,question_count:2})[0].points,null);
});

test('retains media-only released answers and infers a correct verdict from full credit',()=>{
  const html = completed.replace('>B</span>','><img src="https://p.ananas.chaoxing.com/star3/answer.png"></span>')
    .replace('<span class="marking_cuo"></span>','').replace('0 分','4 分');
  const [question] = homeworkQuestions(html,decode,'已完成');
  assert.equal(question.published_answer.text,'');
  assert.equal(question.published_answer.images.length,1);
  assert.equal(question.grading.verdict,'correct');
  assert.equal(homeworkQuestions(html,decode,'待批阅')[0].published_answer,null);
});

test('preserves pending question numbers when an unreadable row is skipped',()=>{
  const html = '<div class="mark_table ans-cc">'+
    '<div class="questionLi"><h3 class="mark_name">第一题</h3></div>'+
    '<div class="questionLi"><h3 class="mark_name"><span hidden>隐藏</span></h3></div>'+
    '<div class="questionLi"><h3 class="mark_name"><img src="https://p.ananas.chaoxing.com/star3/fixture.png"></h3></div></div>';
  const items = pendingHomeworkQuestions(html,decode);
  assert.deepEqual(items.map(q=>q.number),[1,3]);
  assert.equal(items[1].stem,'');
  assert.equal(items[1].images.length,1);
  assert.equal(homeworkPage(items,1,1).items[0].number,3);
});
test('reads the prefilled answer editor only for a matching submitted record',()=>{
  const html = '<form id="submitForm"><input name="workId" value="46"><input name="workAnswerId" value="123">'+
    '<div class="mark_table ans-cc"><div class="questionLi"><h3 class="mark_name">题目</h3>'+
    '<div class="stem_answer"><textarea name="answer70">&lt;p&gt;本人实验正文&lt;/p&gt;&lt;iframe class="attach-iframe"&gt;&lt;/iframe&gt;</textarea>'+
    '</div></div></div></form>';
  const read = answerId=>pendingHomeworkContent(html,value=>decode(value).replaceAll('&gt;','>'),{workId:'46',answerId});
  const result = read('123');
  assert.equal(result.submissions[0].children.at(-1).tag,'iframe');
  assert.equal(result.questions[0].student_answer.text,'本人实验正文');
  assert.equal(read('999').submissions.length,0);
  assert.equal(pendingHomeworkQuestions(html,decode)[0].student_answer,null);
});

test('reads official unlabeled option rows in visible display order without inventing letters',()=>{
  const html = '<div class="mark_table ans-cc"><div class="questionLi">'+
    '<h3 class="mark_name">例题（单选题）</h3>'+
    '<div class="stem_answer"><div class="qtDetail">'+
    '<div class="answerBg"><div class="workTextWrap">选项 7</div></div>'+
    '<div class="answerBg"><div class="workTextWrap">选项 9<span class="rightAnswerContent">private key</span></div></div>'+
    '</div><textarea>secret draft</textarea></div></div></div>';
  const result=teacherHomeworkQuestions(html,decode);
  assert.deepEqual(result[0].options.map(({position,label,text})=>[position,label,text]),[[1,null,'选项 7'],[2,null,'选项 9']]);
  assert.doesNotMatch(JSON.stringify(result),/private key|secret draft/);
});

test('reads option text from the official sibling choice group',()=>{
  const html='<div class="mark_table ans-cc"><div class="questionLi">'+
    '<h3 class="mark_name">例题（单选题）</h3><div class="qtDetail"></div>'+
    '<div class="stem_answer"><div class="answerBg"></div><div class="workTextWrap">第一个</div>'+
    '<div class="answerBg"></div><div class="workTextWrap">第二个</div>'+
    '<textarea>secret draft</textarea><div class="rightAnswerContent"><div class="workTextWrap">secret key</div></div>'+
    '</div></div></div>';
  const [result]=teacherHomeworkQuestions(html,decode);
  assert.deepEqual(result.options.map(({position,text})=>[position,text]),[[1,'第一个'],[2,'第二个']]);
  assert.doesNotMatch(JSON.stringify(result),/secret/);
});

test('reads assigned choice labels and bodies marked aria-hidden without reading hidden data',()=>{
  const html='<div class="mark_table"><div class="questionLi fontLabel">'+
    '<h3 class="mark_name workTextWrap" aria-hidden="true">1. <span class="colorShallow">(单选题, 10分)</span>可见题干</h3>'+
    '<div class="qtDetail stem_answer">'+
    '<div class="answerBg workTextWrap"><span aria-hidden="true">A</span><div aria-hidden="true"><p>|&nbsp;&nbsp;1|<span hidden>hidden</span></p></div></div>'+
    '<div class="answerBg workTextWrap"><span aria-hidden="true">B</span><div aria-hidden="true"><p>|1|</p><div class="rightAnswerContent">secret key</div><textarea>draft</textarea></div></div>'+
    '<div class="answerBg workTextWrap" hidden><span aria-hidden="true">C</span><div aria-hidden="true">secret option</div></div>'+
    '</div></div></div>';
  const [result]=teacherHomeworkQuestions(html,x=>x.replaceAll('&nbsp;','\u00a0'));
  assert.deepEqual(result.options.map(o=>[o.label,o.text]),[['A','|  1|'],['B','|1|']]);
});

test('does not extract official choice bodies additionally hidden with CSS',()=>{
  const html='<div class="mark_table"><div class="questionLi"><h3 class="mark_name">1. (单选题)题干</h3>'+
    '<div class="qtDetail stem_answer"><div class="answerBg workTextWrap"><span aria-hidden="true">A</span><div aria-hidden="true" style="display: none"><p>secret</p></div></div>'+
    '<div class="answerBg workTextWrap"><span aria-hidden="true">B</span><div aria-hidden="true"><p>visible</p></div></div></div></div></div>';
  const [result]=teacherHomeworkQuestions(html,decode);
  assert.deepEqual(result.options,[]);
});

test('teacher code retains original line breaks and indentation without exposing answer fields',()=>{
  const source='<div class="mark_table"><div class="questionLi"><h3 class="mark_name">（单选题，7分）输出？'+
    '<pre><code>for i in range(3):<br>    print("Before continue")<br>&#x20;&#x20;&#x20;&#x20;continue<br>'+
    '<span hidden>SECRET</span>print("Loop finished")</code></pre></h3>'+
    '<textarea>private answer</textarea></div></div>';
  const [q]=teacherHomeworkQuestions(source,s=>s.replaceAll('&#x20;',' '));
  assert.match(q.stem,/for i in range\(3\):\n    print\("Before continue"\)\n    continue\nprint\("Loop finished"\)$/);
  assert.equal(q.option_access,'not_exposed');
  assert.doesNotMatch(JSON.stringify(q),/SECRET|private answer/);
});
test('explicit white-space and numbered code options retain indentation',()=>{
  const source='<div class="mark_table"><div class="questionLi"><h3 class="mark_name">选择代码</h3>'+
    '<div style="white-space: pre-wrap" class="qtContent">if True:\n  print(1)\nprint(2)</div>'+
    '<ol class="qtDetail"><li>A. <pre>x = 0\n  x += 1</pre></li><li>B. ordinary   text</li></ol></div></div>';
  const [q]=teacherHomeworkQuestions(source,decode);
  assert.equal(q.stem,'if True:\n  print(1)\nprint(2)');
  assert.deepEqual(q.options.map(x=>x.text),['x = 0\n  x += 1','ordinary text']);
});

test('teacher numbers, rich text indentation and quoted spaces survive extraction',()=>{
 const html='<div class="mark_table"><div class="questionLi"><h3 class="mark_name">7. (编程题) 输出</h3>'+
  '<div class="qtContent">for x in a:<br>&nbsp;&nbsp;&#160;&#xa0;print("a&nbsp;&nbsp;b")<span style="opacity:0">noise</span></div></div></div>';
 const [q]=teacherHomeworkQuestions(html,realDecode);
 assert.equal(q.stem,'for x in a:\n    print("a  b")');
 assert.equal(q.number,7);
});
