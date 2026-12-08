// 감정엔진 v12 회귀 테스트: node --test tests/*.test.cjs
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { load, recommend, grid, makeNnfx2, parseBio, rrSeries } = require('./harness.cjs');

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const ctx = load();
test.after(() => ctx.w.close());

test('페이지 스크립트가 오류 없이 실행된다', () => {
  assert.deepStrictEqual(ctx.errors, []);
});

test('v15: 추천 대상은 13향 전체 (제인·뉴리프·아리랑 포함)', () => {
  const codes = ctx.w.eval('SCENTS.map(s=>s.code)');
  assert.strictEqual(codes.length, 13);
  for (const c of ['Secret Garden', 'Violet Hill', 'Sunlit Window', 'Urban Forest', 'Jane', 'New Leaf', 'Arirang']) assert.ok(codes.includes(c), c);
});

test('상품 링크: 상품 번호가 없는 향은 제인·뉴리프·아리랑뿐이고 상품 목록으로 연결된다', () => {
  const missing = ctx.w.eval('SCENTS.filter(s=>!LINKS[s.code]).map(s=>s.code).join()');
  assert.strictEqual(missing, 'Jane,New Leaf,Arirang');
  assert.ok(ctx.w.eval('typeof SHOP_LIST==="string" && SHOP_LIST.startsWith("https://")'));
});

test('v15: 바라는 순간마다 그 순간을 담은 향이 1순위로 나온다 (중간 상태)', () => {
  const r = ctx.w.eval(`(()=>{const exp={settle:'AnnE',clarity:'Foggy Study',sustain:'The Great',endure:'Red Tara',release:'말괄량이'};const out={};
    for(const [need,code] of Object.entries(exp)){S.survey={tension:3,fatigue:3,focus:3,mood:3,social:3,sensitivity:3,need,useTime:'morning',scentFamilies:['citrus','woody'],scentAvoid:['none'],scentCharacter:'fresh_clean',scentIntensity:'medium'};S.bio=null;computeFinal();out[need]=S.primary.code===code?'ok':S.primary.code;}
    return JSON.stringify(out);})()`);
  assert.strictEqual(r, JSON.stringify({settle:'ok',clarity:'ok',sustain:'ok',endure:'ok',release:'ok'}));
});

test('노트는 공식몰과 같다 (AnnE: Lemon·Yuzu·Grapefruit / Lavender·Jasmine / Cedarwood·Musk)', () => {
  const a = ctx.w.eval("SCENTS.find(s=>s.code==='AnnE')");
  assert.deepStrictEqual([a.top, a.middle, a.base].map(x => [...x]), [['Lemon', 'Yuzu', 'Grapefruit'], ['Lavender', 'Jasmine'], ['Cedarwood', 'Musk']]);
});

test('모든 노트가 향 계열 사전에 있다', () => {
  const unknown = ctx.w.eval('SCENTS.flatMap(s=>[...s.top,...s.middle,...s.base]).filter(n=>!NOTE_FAMILY[n]).join()');
  assert.strictEqual(unknown, '');
});

test('무작위 설문에서 10향이 모두 1위가 될 수 있고, 한 향이 40%를 넘지 않는다', () => {
  const fams = ['citrus', 'green', 'floral', 'woody', 'musk', 'powdery', 'amber_spice', 'fruity'];
  const chars = ['fresh_clean', 'soft_comfort', 'elegant_floral', 'deep_woody'];
  let seed = 11; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const win = {};
  for (let i = 0; i < 1500; i++) {
    const sel = [...new Set([fams[Math.floor(rnd() * 8)], fams[Math.floor(rnd() * 8)]])];
    const r = recommend(ctx, { tension: 1 + Math.floor(rnd() * 5), fatigue: 1 + Math.floor(rnd() * 5), focus: 1 + Math.floor(rnd() * 5), mood: 1 + Math.floor(rnd() * 5), social: 1 + Math.floor(rnd() * 5), sensitivity: 1 + Math.floor(rnd() * 5),
      intention: rnd() < .5 ? 'change' : 'keep', scentFamilies: sel, scentAvoid: ['none'], scentCharacter: chars[Math.floor(rnd() * 4)], scentIntensity: 'medium' });
    win[r.primary] = (win[r.primary] || 0) + 1;
  }
  // Who am I는 명시적 선택용(자동 추천 억제)이라 제외
  for (const c of ['AnnE', 'Foggy Study', 'Red Tara', 'The Great', '말괄량이', 'Secret Garden', 'Violet Hill', 'Sunlit Window', 'Urban Forest']) assert.ok(win[c] > 0, `${c} 1위 0회`);
  Object.entries(win).forEach(([k, v]) => assert.ok(v / 1500 < 0.40, `${k} ${(v / 15).toFixed(1)}%`));
});

test('비선호 계열을 고르면 그 계열이 주인 향은 1위가 되지 않는다', () => {
  for (const a of grid().slice(0, 30)) {
    const r = recommend(ctx, { ...a, scentFamilies: ['citrus'], scentAvoid: ['woody'] });
    assert.notStrictEqual(r.primary, 'Urban Forest');
  }
});

test('추천 문구에 취향과 겹치는 실제 노트가 들어간다', () => {
  recommend(ctx, { tension: 2, fatigue: 2, focus: 4, mood: 2, social: 4, sensitivity: 2, intention: 'change', scentFamilies: ['citrus'], scentAvoid: ['none'], scentCharacter: 'fresh_clean', scentIntensity: 'medium' });
  const nm = ctx.S.engine.noteMatch;
  assert.ok(nm.notes.length > 0);
  assert.match(ctx.S.copy, /겹치는 실제 노트/);
});

test('RR은 RR 열에서만 읽는다 (v11: LF/HF 1.4가 1400ms로 섞여 RMSSD 162ms)', async () => {
  const b = await parseBio(ctx, makeNnfx2({ rr: rrSeries() }));
  assert.ok(b.raw.rmssd > 5 && b.raw.rmssd < 30, `RMSSD ${b.raw.rmssd}`);
  assert.strictEqual(b.rr.total, 120);
});

test('첫 박동이 이상값이어도 정상 박동을 버리지 않는다', async () => {
  const rr = rrSeries(120).map((v, i) => (i % 6 === 0 ? Math.round(v * 1.6) : v));
  const b = await parseBio(ctx, makeNnfx2({ rr }));
  assert.strictEqual(b.rr.removed, 20);
  assert.ok(b.raw.rmssd != null);
  assert.ok(b.warnings.some(w => w.includes('이상 박동')));
});

test('RR이 1분보다 짧으면 RR 기반 HRV를 계산하지 않고 품질을 낮춘다', async () => {
  const b = await parseBio(ctx, makeNnfx2({ rr: rrSeries(40) }));
  assert.strictEqual(b.raw.rmssd, null);
  assert.ok(b.quality < 0.9);
});

test('뇌파: FAA·참여지수(EI)를 계산하고, 집중 축은 EI 방향으로 움직인다', async () => {
  const lo = await parseBio(ctx, makeNnfx2({ rr: rrSeries(), eeg: { betaL: 3, betaR: 3, alphaL: 7, alphaR: 7, thetaL: 7, thetaR: 7, conc: 5 } }));
  const hi = await parseBio(ctx, makeNnfx2({ rr: rrSeries(), eeg: { betaL: 8, betaR: 8, alphaL: 3, alphaR: 3, thetaL: 3, thetaR: 3, conc: 5 } }));
  assert.ok(hi.raw.ei > lo.raw.ei && hi.focus > lo.focus);
  const pos = await parseBio(ctx, makeNnfx2({ rr: rrSeries(), eeg: { alphaL: 4, alphaR: 6 } }));
  const neg = await parseBio(ctx, makeNnfx2({ rr: rrSeries(), eeg: { alphaL: 6, alphaR: 4 } }));
  assert.ok(pos.raw.faa > 0 && neg.raw.faa < 0 && pos.mood > neg.mood);
});

test('업로드 파일명(측정 ID·성별·나이)을 남기지 않는다', async () => {
  const b = await parseBio(ctx, makeNnfx2({ rr: rrSeries() }), '127016_omnifit001_M_60_x.xls');
  assert.ok(!JSON.stringify(b).includes('127016'));
});

test('화면 문구에 "진단"·효능 단정 표현이 없다', () => {
  const visible = html.replaceAll('의학적 진단·치료를 위한 것이 아니며', '');
  for (const w of ['진단', '즉각 상승 효과', '이완 효과', '긴장 완화를 위해', '촉진됩니다', '호흡 속도를 낮춥니다']) assert.ok(!visible.includes(w), w);
});

test('생체신호 업로드 전에 동의를 받는다', () => {
  assert.match(html, /id="bioConsent"/);
  ctx.w.document.getElementById('bioConsent').checked = false;
  let clicked = false;
  ctx.w.document.getElementById('bioFile').click = () => { clicked = true; };
  ctx.w.eval('bioPick()');
  assert.strictEqual(clicked, false);
  ctx.w.document.getElementById('bioConsent').checked = true;
  ctx.w.eval('bioPick()');
  assert.strictEqual(clicked, true);
});

test('기록에 생체 수치를 남기지 않는다', async () => {
  const b = await parseBio(ctx, makeNnfx2({ rr: rrSeries() }));
  recommend(ctx, grid()[3], b);
  ctx.w.eval('window.saveHist()');
  const list = JSON.parse(ctx.w.localStorage.getItem('shifti_v5bio'));
  assert.ok(list.length > 0 && !('rmssd' in list[0]));
});

/* v15.2 휴대폰 카메라 맥파: 알려진 RR로 만든 손끝 밝기 신호(30fps·흔들리는 프레임 간격·잡음·느린 흔들림)에서 RR을 되찾는다 */
function synthPPG(rr, { fps = 30, jitter = 4, noise = 0.6, seed = 7 } = {}) {
  let s = seed; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const beats = []; let t = 0.5; for (const v of rr) { beats.push(t); t += v / 1000; }
  const pts = []; const end = t;
  for (let f = 0, tm = 0; tm < end; f++) {
    tm = f / fps + (rnd() - 0.5) * jitter / 1000;
    let v = 180 + 6 * Math.sin(2 * Math.PI * tm / 7);
    for (const b of beats) { const d = tm - b; if (d > -0.3 && d < 1) v -= 8 * Math.exp(-(((d - 0.12) / 0.07) ** 2)) + 3 * Math.exp(-(((d - 0.4) / 0.09) ** 2)); }
    v += (rnd() - 0.5) * 2 * noise;
    pts.push({ t: tm * 1000, r: v, g: v * 0.15 + 20 });
  }
  return pts;
}
test('카메라 맥파: 1분 신호에서 심박·RMSSD를 되찾는다', () => {
  const rr = Array.from({ length: 80 }, (_, i) => Math.round(820 + 35 * Math.sin(i / 2.2) + ((i * 7919) % 13) - 6));
  const truth = ctx.w.eval(`hrvTimeDomain(${JSON.stringify(rr)})`);
  const res = ctx.w.eval(`(()=>{const r=ppgAnalyze([${JSON.stringify(synthPPG(rr))}]);return JSON.stringify(r)})()`);
  const r = JSON.parse(res);
  const td = ctx.w.eval(`hrvTimeDomain(cleanRR(${JSON.stringify(r.rr)}).clean)`);
  assert.ok(Math.abs(r.rr.length - (rr.length - 1)) <= 2, `RR ${r.rr.length}개`);
  assert.ok(Math.abs(td.hr - truth.hr) < 1.5, `HR ${td.hr} vs ${truth.hr}`);
  assert.ok(Math.abs(td.rmssd - truth.rmssd) < 8, `RMSSD ${td.rmssd} vs ${truth.rmssd}`);
});
test('카메라 맥파 30초: 약 36박이면 RMSSD까지 계산한다', () => {
  const rr = Array.from({ length: 38 }, (_, i) => Math.round(820 + 35 * Math.sin(i / 2.2)));
  const r = JSON.parse(ctx.w.eval(`(()=>{const res=ppgAnalyze([${JSON.stringify(synthPPG(rr))}]);const b=bioFromRR(res.rr,{seconds:res.seconds});return JSON.stringify({sec:res.seconds,rmssd:b.raw.rmssd,hr:b.raw.hr});})()`));
  assert.ok(r.rmssd != null && Math.abs(r.hr - 73.2) < 2, JSON.stringify(r));
});
test('카메라 맥파: 잡음뿐이면 맥박을 만들어내지 않는다', () => {
  let s = 3; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const pts = Array.from({ length: 1800 }, (_, i) => ({ t: i * 33.3, r: 150 + (rnd() - 0.5) * 4, g: 30 }));
  const n = ctx.w.eval(`ppgAnalyze([${JSON.stringify(pts)}]).rr.length`);
  assert.ok(n < 20, `잡음에서 RR ${n}개`);
  assert.throws(() => ctx.w.eval('bioFromRR([800,810])'));
});
test('카메라 맥파 bio: 설문 축(집중·기분)은 설문 값을 쓰고 엔진에 연결된다', () => {
  const r = ctx.w.eval(`(()=>{S.survey={tension:4,fatigue:2,focus:2,mood:4,social:3,sensitivity:3,need:'settle',useTime:'evening',scentFamilies:['woody'],scentAvoid:['none'],scentCharacter:'soft_comfort',scentIntensity:'medium'};
    updateScores();const sv={...S.scores};const rr=${JSON.stringify(Array.from({ length: 70 }, (_, i) => 760 + 30 * Math.sin(i / 2)))};
    const b=bioFromRR(rr,{seconds:60});S.bio=b;computeFinal();
    return JSON.stringify({cam:b.camera,focus:b.focus===sv.focus,mood:b.mood===sv.mood,rmssd:b.raw.rmssd,q:b.quality,primary:!!S.primary});})()`);
  const o = JSON.parse(r);
  assert.ok(o.cam && o.focus && o.mood && o.rmssd > 0 && o.q <= 0.7 && o.primary, r);
  ctx.w.eval('S.bio=null');
});

/* v15.3 표정: blendshape 수치 → 기분·긴장·에너지, 맥박 결과와 합치기 */
const faceFrames = (bs, n = 120) => Array.from({ length: n }, (_, i) => ({ t: i * 66, bs: i % 10 === 9 ? null : { ...bs, eyeBlinkLeft: i % 30 < 3 ? 0.8 : 0.05, eyeBlinkRight: i % 30 < 3 ? 0.8 : 0.05 } }));
test('표정: 미소는 기분을 올리고, 미간 찌푸림은 긴장을 올린다', () => {
  const r = JSON.parse(ctx.w.eval(`(()=>{const smile=faceAxes(faceSummarize(${JSON.stringify(faceFrames({ mouthSmileLeft: .6, mouthSmileRight: .6 }))}));
    const brow=faceAxes(faceSummarize(${JSON.stringify(faceFrames({ browDownLeft: .5, browDownRight: .5, eyeSquintLeft: .3, eyeSquintRight: .3 }))}));
    const neu=faceSummarize(${JSON.stringify(faceFrames({}))});return JSON.stringify({smile,brow,neu:faceAxes(neu),rate:neu.blinkRate,n:neu.n,ratio:neu.ratio});})()`));
  assert.ok(r.smile.mood > r.neu.mood + 20 && r.brow.stress > r.neu.stress + 30, JSON.stringify(r));
  assert.ok(r.n === 108 && r.ratio === 0.9 && r.rate > 10 && r.rate < 40, JSON.stringify(r));
});
test('표정: 맥박 결과에 합치면 기분은 표정, 맥박 값은 유지하고 영상 관련 원본은 남기지 않는다', () => {
  const r = JSON.parse(ctx.w.eval(`(()=>{S.survey={tension:3,fatigue:3,focus:3,mood:2,social:3,sensitivity:3,need:'release',useTime:'morning',scentFamilies:['citrus'],scentAvoid:['none'],scentCharacter:'fresh_clean',scentIntensity:'medium'};
    S.bio=bioFromRR(${JSON.stringify(Array.from({ length: 70 }, (_, i) => 760 + 30 * Math.sin(i / 2)))},{seconds:60});const hr=S.bio.raw.hr;
    const sum=faceSummarize(${JSON.stringify(faceFrames({ mouthSmileLeft: .7, mouthSmileRight: .7 }))});const ax=faceAxes(sum);
    const b=bioMergeFace(sum,ax);S.bio=b;computeFinal();window.saveHist();const hist=localStorage.getItem('shifti_v5bio');
    const solo=(S.bio=null,bioMergeFace(sum,ax));
    return JSON.stringify({mood:b.mood===ax.mood,hr:b.raw.hr===hr,face:!!b.face,dev:b.device,primary:!!S.primary,histFace:/smile|blink|browDown/.test(hist),solo:solo.valid&&solo.mood===ax.mood&&solo.raw.hr===null,frames:'frames' in b.face});})()`));
  assert.ok(r.mood && r.hr && r.face && r.primary && r.solo && !r.histFace && !r.frames, JSON.stringify(r));
  assert.match(r.dev, /\+ 표정$/);
  ctx.w.eval('S.bio=null');
});

test('엑셀 라이브러리는 취약점이 고쳐진 SheetJS 0.20.3을 먼저 불러온다', () => {
  assert.match(html, /cdn\.sheetjs\.com\/xlsx-0\.20\.3/);
});
