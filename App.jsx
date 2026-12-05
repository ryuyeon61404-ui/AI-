import React, { useState, useRef } from 'react';
import {
  Upload,
  FileText,
  Sparkles,
  CheckCircle2,
  XCircle,
  RotateCcw,
  BookOpen,
  Brain,
  ChevronRight,
  Loader2,
  Image as ImageIcon,
  Trash2,
  Lightbulb,
  AlertCircle
} from 'lucide-react';

const apiKey = import.meta.env.VITE_GEMINI_API_KEY || '';

function sanitizeSvgCode(rawSvg) {
  if (!rawSvg || typeof rawSvg !== 'string') return '';
  const trimmed = rawSvg.trim();
  if (!trimmed.toLowerCase().includes('<svg')) return '';

  try {
    const parser = new DOMParser();
    const doc = parser.parseFromString(trimmed, 'image/svg+xml');
    if (doc.querySelector('parsererror')) return '';
    const svg = doc.querySelector('svg');
    if (!svg) return '';

    svg.querySelectorAll('script').forEach((el) => el.remove());
    svg.querySelectorAll('*').forEach((el) => {
      [...el.attributes].forEach((attr) => {
        if (attr.name.toLowerCase().startsWith('on')) {
          el.removeAttribute(attr.name);
        }
      });
    });

    if (!svg.getAttribute('viewBox')) {
      svg.setAttribute('viewBox', '0 0 200 200');
    }
    return svg.outerHTML;
  } catch {
    return '';
  }
}

async function fetchWithRetry(url, options, maxRetries = 3) {
  let delay = 1000;
  for (let attempt = 0; attempt < maxRetries; attempt++) {
    const response = await fetch(url, options);
    if (response.ok) {
      return await response.json();
    }
    if (response.status === 429 || response.status >= 500) {
      if (attempt === maxRetries - 1) {
        throw new Error(`API 오류 (${response.status})`);
      }
      await new Promise((res) => setTimeout(res, delay));
      delay *= 2;
    } else {
      const errData = await response.json().catch(() => ({}));
      throw new Error(errData?.error?.message || `요청 실패 (${response.status})`);
    }
  }
}

export default function App() {
  const [subject, setSubject] = useState('과학');
  const [textInput, setTextInput] = useState('');
  const [images, setImages] = useState([]);
  const [questionCount, setQuestionCount] = useState(5);
  const [difficulty, setDifficulty] = useState('보통');

  const [quizzes, setQuizzes] = useState([]);
  const [currentIdx, setCurrentIdx] = useState(0);
  const [selectedAnswers, setSelectedAnswers] = useState({});
  const [isSubmitted, setIsSubmitted] = useState(false);

  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [diagnoses, setDiagnoses] = useState({});
  const [diagnosingIdx, setDiagnosingIdx] = useState(null);

  const fileInputRef = useRef(null);
  const subjects = ['국어', '영어 (YBM)', '수학', '사회', '역사', '과학', '기타'];

  const handleImageUpload = (e) => {
    const files = Array.from(e.target.files || []);
    files.forEach((file) => {
      if (!file.type.startsWith('image/')) return;
      const reader = new FileReader();
      reader.onload = () => {
        const result = reader.result;
        if (typeof result === 'string') {
          const base64Data = result.split(',')[1];
          setImages((prev) => [
            ...prev,
            {
              id: Date.now() + Math.random(),
              name: file.name,
              mimeType: file.type,
              data: base64Data,
              preview: result
            }
          ]);
        }
      };
      reader.readAsDataURL(file);
    });
    e.target.value = '';
  };

  const removeImage = (id) => {
    setImages((prev) => prev.filter((img) => img.id !== id));
  };

  const generateQuiz = async () => {
    if (!apiKey) {
      setErrorMsg('Vercel 환경변수(VITE_GEMINI_API_KEY)가 설정되지 않았습니다.');
      return;
    }
    if (!textInput.trim() && images.length === 0) {
      setErrorMsg('학습 내용 텍스트를 입력하거나 필기·프린트 사진을 올려주세요.');
      return;
    }

    setLoading(true);
    setErrorMsg('');
    setQuizzes([]);
    setSelectedAnswers({});
    setIsSubmitted(false);
    setCurrentIdx(0);
    setDiagnoses({});

    const promptText = `당신은 중학교 내신 대비 전문 출제 위원입니다.
과목: ${subject}
난이도: ${difficulty}
문항 수: ${questionCount}문제

제공된 학습 자료(텍스트 및 이미지)를 바탕으로 시험에 나올 만한 4지선다형 객관식 문제를 출제해 주세요.
도형·그래프·실험 장치 등 시각 자료가 꼭 필요한 문제에만 간단한 SVG 코드를 svg 필드에 넣고, 필요 없으면 빈 문자열("")로 두세요.

반드시 아래 JSON 형식으로만 응답하세요 (마크다운 코드블록 없이 순수 JSON만 출력):
{
  "questions": [
    {
      "question": "문제 내용",
      "svg": "",
      "options": ["보기1", "보기2", "보기3", "보기4"],
      "answerIndex": 0,
      "explanation": "정답 해설 및 핵심 개념 정리"
    }
  ]
}

학습 텍스트 자료:
${textInput || '(첨부된 이미지 참고)'}`;

    const parts = [{ text: promptText }];
    images.forEach((img) => {
      parts.push({
        inline_data: {
          mime_type: img.mimeType,
          data: img.data
        }
      });
    });

    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${apiKey}`;
      const data = await fetchWithRetry(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts }],
          generationConfig: {
            responseMimeType: 'application/json',
            temperature: 0.4
          }
        })
      });

      const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
      const cleanedJson = rawText.replace(/```json|```/g, '').trim();
      const parsed = JSON.parse(cleanedJson);

      if (!parsed.questions || !Array.isArray(parsed.questions) || parsed.questions.length === 0) {
        throw new Error('생성된 문제가 올바르지 않습니다. 다시 시도해 주세요.');
      }

      setQuizzes(parsed.questions);
    } catch (err) {
      setErrorMsg(err.message || '문제 생성 중 오류가 발생했습니다.');
    } finally {
      setLoading(false);
    }
  };

  const diagnoseError = async (idx) => {
    const q = quizzes[idx];
    const userChoice = selectedAnswers[idx];
    if (userChoice === undefined || userChoice === q.answerIndex) return;

    setDiagnosingIdx(idx);
    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${apiKey}`;
      const prompt = `중학생이 다음 문제에서 오답을 골랐습니다. 왜 이 오답을 골랐을지 사고 과정을 짚어주고, 헷갈리지 않는 암기·풀이 팁을 3줄 이내로 친절하게 설명해 주세요.

과목: ${subject}
문제: ${q.question}
학생이 고른 오답: ${q.options[userChoice]}
실제 정답: ${q.options[q.answerIndex]}
기본 해설: ${q.explanation}`;

      const data = await fetchWithRetry(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }]
        })
      });

      const reply = data?.candidates?.[0]?.content?.parts?.[0]?.text || '분석 결과를 불러오지 못했습니다.';
      setDiagnoses((prev) => ({ ...prev, [idx]: reply }));
    } catch {
      setDiagnoses((prev) => ({
        ...prev,
        [idx]: '오답 분석 중 일시적인 오류가 발생했습니다.'
      }));
    } finally {
      setDiagnosingIdx(null);
    }
  };

  const score = quizzes.reduce((acc, q, idx) => {
    return acc + (selectedAnswers[idx] === q.answerIndex ? 1 : 0);
  }, 0);

  const resetAll = () => {
    setQuizzes([]);
    setSelectedAnswers({});
    setIsSubmitted(false);
    setCurrentIdx(0);
    setDiagnoses({});
    setErrorMsg('');
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-indigo-50 via-purple-50 to-pink-50 text-slate-800 pb-16">
      <header className="bg-white/80 backdrop-blur-md border-b border-indigo-100 sticky top-0 z-10">
        <div className="max-w-3xl mx-auto px-4 py-4 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-indigo-600 text-white flex items-center justify-center shadow-sm">
              <Brain className="w-5 h-5" />
            </div>
            <div>
              <h1 className="font-bold text-lg text-slate-900 leading-tight">AI 스터디 퀴즈 메이커</h1>
              <p className="text-xs text-slate-500">내 필기·프린트로 만드는 맞춤형 시험 대비</p>
            </div>
          </div>
          {quizzes.length > 0 && (
            <button
              onClick={resetAll}
              className="text-xs font-medium text-slate-600 hover:text-indigo-600 flex items-center gap-1 px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-indigo-50 transition"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              새 자료 입력
            </button>
          )}
        </div>
      </header>

      <main className="max-w-3xl mx-auto px-4 pt-6">
        {errorMsg && (
          <div className="mb-5 p-4 rounded-2xl bg-red-50 border border-red-200 text-red-700 text-sm flex items-start gap-2.5">
            <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" />
            <span>{errorMsg}</span>
          </div>
        )}

        {quizzes.length === 0 ? (
          <div className="bg-white rounded-3xl shadow-sm border border-indigo-100/80 p-6 space-y-6">
            <div>
              <label className="block text-sm font-semibold text-slate-700 mb-2">과목 선택</label>
              <div className="flex flex-wrap gap-2">
                {subjects.map((item) => (
                  <button
                    key={item}
                    type="button"
                    onClick={() => setSubject(item)}
                    className={`px-3.5 py-1.5 rounded-full text-sm font-medium transition ${
                      subject === item
                        ? 'bg-indigo-600 text-white shadow-sm'
                        : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                    }`}
                  >
                    {item}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-semibold text-slate-700 mb-2">문항 수</label>
                <select
                  value={questionCount}
                  onChange={(e) => setQuestionCount(Number(e.target.value))}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm bg-slate-50 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                >
                  <option value={3}>3문제 (빠른 복습)</option>
                  <option value={5}>5문제 (표준)</option>
                  <option value={8}>8문제 (실전 대비)</option>
                  <option value={10}>10문제 (심화 점검)</option>
                </select>
              </div>
              <div>
                <label className="block text-sm font-semibold text-slate-700 mb-2">난이도</label>
                <select
                  value={difficulty}
                  onChange={(e) => setDifficulty(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm bg-slate-50 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                >
                  <option value="쉬움">쉬움 (개념 확인)</option>
                  <option value="보통">보통 (학교 내신 수준)</option>
                  <option value="어려움">어려움 (함정·응용 포함)</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-sm font-semibold text-slate-700 mb-2 flex items-center gap-1.5">
                <ImageIcon className="w-4 h-4 text-indigo-600" />
                교과서·프린트·노트 사진 업로드
              </label>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                multiple
                onChange={handleImageUpload}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="w-full border-2 border-dashed border-indigo-200 hover:border-indigo-400 rounded-2xl p-5 text-center transition bg-indigo-50/30 hover:bg-indigo-50/70"
              >
                <Upload className="w-6 h-6 text-indigo-600 mx-auto mb-1.5" />
                <p className="text-sm font-medium text-slate-700">갤러리에서 학습 자료 사진 선택</p>
                <p className="text-xs text-slate-400 mt-0.5">여러 장을 한 번에 올릴 수 있어요</p>
              </button>

              {images.length > 0 && (
                <div className="grid grid-cols-3 gap-2.5 mt-3">
                  {images.map((img) => (
                    <div key={img.id} className="relative group rounded-xl overflow-hidden border border-slate-200 aspect-square bg-slate-100">
                      <img src={img.preview} alt={img.name} className="w-full h-full object-cover" />
                      <button
                        type="button"
                        onClick={() => removeImage(img.id)}
                        className="absolute top-1.5 right-1.5 bg-black/65 text-white p-1 rounded-full hover:bg-red-600 transition"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div>
              <label className="block text-sm font-semibold text-slate-700 mb-2 flex items-center gap-1.5">
                <FileText className="w-4 h-4 text-indigo-600" />
                요약 노트·본문 텍스트 붙여넣기
              </label>
              <textarea
                rows={5}
                value={textInput}
                onChange={(e) => setTextInput(e.target.value)}
                placeholder="삼성 노트에 정리한 개념, 영어 본문, 과학 핵심 요약 등을 붙여넣으세요..."
                className="w-full rounded-2xl border border-slate-200 p-3.5 text-sm bg-slate-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>

            <button
              type="button"
              onClick={generateQuiz}
              disabled={loading}
              className="w-full py-3.5 rounded-2xl bg-indigo-600 hover:bg-indigo-700 disabled:bg-indigo-300 text-white font-semibold text-base shadow-md shadow-indigo-200 flex items-center justify-center gap-2 transition"
            >
              {loading ? (
                <>
                  <Loader2 className="w-5 h-5 animate-spin" />
                  AI가 문제를 출제하는 중...
                </>
              ) : (
                <>
                  <Sparkles className="w-5 h-5" />
                  맞춤형 퀴즈 생성하기
                </>
              )}
            </button>
          </div>
        ) : !isSubmitted ? (
          <div className="bg-white rounded-3xl shadow-sm border border-indigo-100 p-6 space-y-6">
            <div className="flex items-center justify-between text-sm">
              <span className="font-semibold text-indigo-600 bg-indigo-50 px-3 py-1 rounded-full">
                {subject} · 문제 {currentIdx + 1} / {quizzes.length}
              </span>
              <span className="text-slate-400 text-xs">
                풀이 완료 {Object.keys(selectedAnswers).length} / {quizzes.length}
              </span>
            </div>

            <div className="space-y-4">
              <h2 className="text-base sm:text-lg font-bold text-slate-900 leading-relaxed whitespace-pre-line">
                {quizzes[currentIdx].question}
              </h2>

              {quizzes[currentIdx].svg && sanitizeSvgCode(quizzes[currentIdx].svg) && (
                <div
                  className="p-4 rounded-2xl bg-slate-50 border border-slate-200 flex justify-center max-h-56 overflow-hidden"
                  dangerouslySetInnerHTML={{ __html: sanitizeSvgCode(quizzes[currentIdx].svg) }}
                />
              )}

              <div className="space-y-2.5 pt-1">
                {quizzes[currentIdx].options.map((opt, oIdx) => {
                  const isPicked = selectedAnswers[currentIdx] === oIdx;
                  return (
                    <button
                      key={oIdx}
                      type="button"
                      onClick={() => setSelectedAnswers((prev) => ({ ...prev, [currentIdx]: oIdx }))}
                      className={`w-full text-left p-4 rounded-2xl border transition flex items-center gap-3 ${
                        isPicked
                          ? 'border-indigo-600 bg-indigo-50/70 text-indigo-950 font-medium'
                          : 'border-slate-200 hover:border-indigo-300 bg-white text-slate-700'
                      }`}
                    >
                      <span
                        className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold shrink-0 ${
                          isPicked ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-500'
                        }`}
                      >
                        {oIdx + 1}
                      </span>
                      <span className="text-sm leading-snug">{opt}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex items-center justify-between pt-2">
              <button
                type="button"
                disabled={currentIdx === 0}
                onClick={() => setCurrentIdx((i) => i - 1)}
                className="px-4 py-2.5 rounded-xl text-sm font-medium text-slate-600 bg-slate-100 disabled:opacity-40"
              >
                이전 문제
              </button>

              {currentIdx < quizzes.length - 1 ? (
                <button
                  type="button"
                  onClick={() => setCurrentIdx((i) => i + 1)}
                  className="px-5 py-2.5 rounded-xl text-sm font-semibold bg-indigo-600 text-white flex items-center gap-1"
                >
                  다음 문제
                  <ChevronRight className="w-4 h-4" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setIsSubmitted(true)}
                  className="px-6 py-2.5 rounded-xl text-sm font-semibold bg-emerald-600 hover:bg-emerald-700 text-white shadow-sm"
                >
                  채점 및 결과 보기
                </button>
              )}
            </div>
          </div>
        ) : (
          <div className="space-y-5">
            <div className="bg-white rounded-3xl shadow-sm border border-indigo-100 p-6 text-center space-y-2">
              <p className="text-sm font-semibold text-indigo-600">{subject} 퀴즈 채점 결과</p>
              <div className="text-4xl font-extrabold text-slate-900">
                {score} <span className="text-lg font-medium text-slate-400">/ {quizzes.length}점</span>
              </div>
              <p className="text-xs text-slate-500">
                {score === quizzes.length
                  ? '완벽해요! 시험 범위 핵심을 정확히 이해했네요.'
                  : '틀린 문제는 아래에서 AI 오답 원인 분석을 눌러 확인해 보세요.'}
              </p>
            </div>

            {quizzes.map((q, idx) => {
              const userAns = selectedAnswers[idx];
              const isCorrect = userAns === q.answerIndex;
              return (
                <div
                  key={idx}
                  className={`bg-white rounded-3xl p-5 border shadow-sm space-y-3 ${
                    isCorrect ? 'border-emerald-200' : 'border-rose-200'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="text-xs font-bold px-2.5 py-1 rounded-full bg-slate-100 text-slate-600">
                      문제 {idx + 1}
                    </span>
                    {isCorrect ? (
                      <span className="flex items-center gap-1 text-xs font-bold text-emerald-600">
                        <CheckCircle2 className="w-4 h-4" /> 정답
                      </span>
                    ) : (
                      <span className="flex items-center gap-1 text-xs font-bold text-rose-600">
                        <XCircle className="w-4 h-4" /> 오답
                      </span>
                    )}
                  </div>

                  <p className="font-semibold text-slate-900 text-sm leading-relaxed">{q.question}</p>

                  <div className="space-y-1.5 text-xs">
                    {q.options.map((opt, oIdx) => {
                      const isRight = oIdx === q.answerIndex;
                      const isUserWrong = oIdx === userAns && !isCorrect;
                      return (
                        <div
                          key={oIdx}
                          className={`p-2.5 rounded-xl border ${
                            isRight
                              ? 'bg-emerald-50 border-emerald-300 text-emerald-900 font-semibold'
                              : isUserWrong
                              ? 'bg-rose-50 border-rose-300 text-rose-900'
                              : 'bg-slate-50 border-slate-100 text-slate-600'
                          }`}
                        >
                          {oIdx + 1}. {opt}
                          {isRight && ' (정답)'}
                          {isUserWrong && ' (내 선택)'}
                        </div>
                      );
                    })}
                  </div>

                  <div className="p-3.5 rounded-2xl bg-indigo-50/70 text-xs text-slate-700 leading-relaxed flex gap-2">
                    <BookOpen className="w-4 h-4 text-indigo-600 shrink-0 mt-0.5" />
                    <div>
                      <span className="font-bold text-indigo-900 block mb-0.5">해설</span>
                      {q.explanation}
                    </div>
                  </div>

                  {!isCorrect && (
                    <div className="pt-1">
                      {diagnoses[idx] ? (
                        <div className="p-3.5 rounded-2xl bg-amber-50 border border-amber-200 text-xs text-amber-950 leading-relaxed flex gap-2">
                          <Lightbulb className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                          <div className="whitespace-pre-line">
                            <span className="font-bold block mb-0.5">AI 오답 원인 분석</span>
                            {diagnoses[idx]}
                          </div>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => diagnoseError(idx)}
                          disabled={diagnosingIdx === idx}
                          className="w-full py-2.5 rounded-xl bg-amber-100 hover:bg-amber-200 text-amber-900 text-xs font-semibold flex items-center justify-center gap-1.5 transition"
                        >
                          {diagnosingIdx === idx ? (
                            <>
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              오답 원인 분석 중...
                            </>
                          ) : (
                            <>
                              <Lightbulb className="w-3.5 h-3.5" />
                              왜 틀렸을까? AI 오답 원인 분석하기
                            </>
                          )}
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </main>
    </div>
  );
}
