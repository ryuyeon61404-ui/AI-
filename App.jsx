import React, { useState, useRef, useEffect } from 'react';
import {
  BookOpen,
  FileText,
  PenTool,
  Upload,
  RotateCw,
  Trash2,
  ZoomIn,
  ZoomOut,
  X,
  CheckCircle2,
  XCircle,
  Sparkles,
  Brain,
  Sliders,
  ChevronLeft,
  RefreshCw,
  Award,
  AlertCircle,
  Loader2,
  Eye,
  Plus,
  Lightbulb,
  Check,
  MessageSquarePlus,
  ChevronDown,
  ChevronUp,
  AlignLeft,
  FolderOpen,
  Edit3,
  Clock,
  Layers
} from 'lucide-react';

// ============================================================================
// 1. 유틸리티, IndexedDB 보관함 및 Gemini API 연동 함수
// ============================================================================

const apiKey = import.meta.env.VITE_GEMINI_API_KEY;

const DB_NAME = 'AIStudyQuizMakerDB';
const DB_VERSION = 1;
const STORE_NAME = 'savedWorkbooks';

function openWorkbookDB() {
  return new Promise((resolve, reject) => {
    if (typeof window === 'undefined' || !window.indexedDB) {
      reject(new Error('이 브라우저는 로컬 보관함(IndexedDB)을 지원하지 않습니다.'));
      return;
    }
    const request = window.indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = (event) => {
      const db = event.target.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        const store = db.createObjectStore(STORE_NAME, { keyPath: 'id' });
        store.createIndex('updatedAt', 'updatedAt', { unique: false });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function getAllSavedWorkbooks() {
  const db = await openWorkbookDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const store = tx.objectStore(STORE_NAME);
    const req = store.getAll();
    req.onsuccess = () => {
      const items = req.result || [];
      items.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
      resolve(items);
    };
    req.onerror = () => reject(req.error);
  });
}

async function saveWorkbookToDB(workbookItem) {
  const db = await openWorkbookDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    const req = store.put(workbookItem);
    req.onsuccess = () => resolve(workbookItem);
    req.onerror = () => reject(req.error);
  });
}

async function deleteWorkbookFromDB(id) {
  const db = await openWorkbookDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    const req = store.delete(id);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

function formatKoreanDate(timestamp) {
  if (!timestamp) return '';
  const d = new Date(timestamp);
  const month = d.getMonth() + 1;
  const day = d.getDate();
  const hours = String(d.getHours()).padStart(2, '0');
  const mins = String(d.getMinutes()).padStart(2, '0');
  return `${month}월 ${day}일 ${hours}:${mins}`;
}

function sanitizeSvgCode(rawSvg) {
  if (!rawSvg || typeof rawSvg !== 'string') return '';
  const trimmed = rawSvg.trim();
  if (!trimmed.toLowerCase().includes('<svg')) return '';
  let clean = trimmed
    .replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, '')
    .replace(/\son\w+="[^"]*"/gi, '')
    .replace(/\son\w+='[^']*'/gi, '');

  if (!/viewBox=/i.test(clean)) {
    clean = clean.replace(/<svg/i, '<svg viewBox="0 0 360 220"');
  }
  return clean;
}

async function fetchWithRetry(url, options, maxRetries = 5) {
  let delay = 1000;
  for (let attempt = 0; attempt < maxRetries; attempt++) {
    try {
      const response = await fetch(url, options);
      if (response.ok) {
        return await response.json();
      }
      if (response.status === 429 || response.status >= 500) {
        if (attempt === maxRetries - 1) {
          throw new Error(`API 요청 실패 (상태 코드: ${response.status})`);
        }
        await new Promise((res) => setTimeout(res, delay));
        delay *= 2;
        continue;
      }
      const errData = await response.json().catch(() => ({}));
      throw new Error(errData?.error?.message || `API 오류 (${response.status})`);
    } catch (error) {
      if (attempt === maxRetries - 1) throw error;
      await new Promise((res) => setTimeout(res, delay));
      delay *= 2;
    }
  }
}

function getRotatedBase64(dataUrl, rotationDeg) {
  return new Promise((resolve) => {
    if (rotationDeg % 360 === 0) {
      const base64 = dataUrl.split(',')[1];
      const mimeType = dataUrl.split(';')[0].split(':')[1] || 'image/jpeg';
      resolve({ base64, mimeType });
      return;
    }

    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d');
      const rad = (rotationDeg * Math.PI) / 180;

      if (Math.abs(rotationDeg % 180) === 90) {
        canvas.width = img.height;
        canvas.height = img.width;
      } else {
        canvas.width = img.width;
        canvas.height = img.height;
      }

      ctx.translate(canvas.width / 2, canvas.height / 2);
      ctx.rotate(rad);
      ctx.drawImage(img, -img.width / 2, -img.height / 2);

      const newDataUrl = canvas.toDataURL('image/jpeg', 0.9);
      resolve({
        base64: newDataUrl.split(',')[1],
        mimeType: 'image/jpeg'
      });
    };
    img.src = dataUrl;
  });
}

function getModeSystemInstruction(
  mode,
  totalCount,
  mcCount,
  saCount,
  difficulty,
  customRequest,
  previousQuestions = []
) {
  const modeSpecificRules = {
    worksheet: `
[출제 모드: 학습지/프린트물 출제 모드]
- 이미지에 손으로 쓴 낙서, 펜 자국, 이미 풀려 있는 체크(✓) 표시, 밑줄, 별표, 틀린 표시(X), 필기 답안 등이 포함되어 있을 수 있습니다.
- 이러한 **인위적인 필기 및 낙서 요소를 시각적으로 완전히 소거(무시)하고, 오직 원본 인쇄 텍스트, 문제 지문, 도표, 그림 자료만 깨끗하게 추출**하세요.
- 이미 체크된 답이나 낙서에 현혹되지 말고, 학습지의 본래 학습 범위와 개념을 바탕으로 완전히 새로운 문제 또는 변형 문제를 출제하세요.`,
    textbook: `
[출제 모드: 교과서 페이지 출제 모드]
- 교과서 본문의 핵심 개념, 주요 용어의 정의, 사건이나 현상의 인과관계, 핵심 원리 및 도표/사례를 깊이 있게 분석하세요.
- 단순 지엽적인 암기보다는 실제 학교 내신이나 모의고사에 출제될 법한 고품질의 핵심 개념 확인 및 응용 문제를 출제하세요.`,
    handwriting: `
[출제 모드: 손글씨 필기노트 출제 모드]
- 글씨가 정갈하지 않거나 흘려 쓴 악필, 약어, 화살표 기호, 여백에 추가된 메모 등이 있더라도 전체적인 학술적·학습적 문맥을 추론하여 최대한 정확하게 해독(OCR 및 의미 복원)하세요.
- 사용자가 직접 정리한 필기노트의 핵심 구조와 강조된 포인트를 중심으로 개념을 점검할 수 있는 문제를 출제하세요.`
  };

  const customRequestBlock =
    customRequest && customRequest.trim() !== ''
      ? `
[★ 최우선 반영: 사용자 세부 출제 요청사항 ★]
사용자가 직접 요청한 다음 조건을 모든 출제 과정에서 최우선으로 반영하세요:
"${customRequest.trim()}"`
      : '';

  const recentHistory = previousQuestions.slice(-15);
  const previousQuestionsBlock =
    recentHistory.length > 0
      ? `
[★ 기존 출제 문항 중복 회피 규칙 (매우 중요) ★]
학생은 이미 이 학습 자료에서 아래의 문제들을 풀어보았습니다.
아래 목록과 **동일하거나 유사한 질문, 같은 수치/조건, 같은 보기 구성이 절대 겹치지 않도록** 새로운 관점·변형된 조건·다른 개념 포인트를 적용해 출제하세요:
${recentHistory.map((qText, idx) => `- 기존 출제 ${idx + 1}: ${qText}`).join('\n')}`
      : '';

  return `당신은 대한민국 최고의 에듀테크 AI 튜터이자 출제 위원입니다.
사용자가 업로드한 학습 자료 이미지를 철저히 분석하여 정확히 지정된 형식과 문항 수에 맞춰 시험 문제를 출제하세요.

${modeSpecificRules[mode]}
${customRequestBlock}
${previousQuestionsBlock}

[출제 핵심 규칙]
1. **출제 범위 엄수**: 반드시 제공된 이미지 내의 내용과 그와 직접적으로 연결된 교과 개념 범위 안에서만 출제하세요.
2. **★ 지나치게 기본적인 공식·개념 지문 출제 금지 규칙 (매우 중요) ★**:
   - \`passage\`(읽기 지문)에는 과학의 옴의 법칙(\`V = IR\`), 속력 공식(\`v = s/t\`), 단순 단어 뜻이나 교과서 기본 정의·공식 요약 같은 **너무 기본적인 개념 설명 지문을 싣지 마세요.**
   - 지문(\`passage\`)이 필요한 경우라면, **단순 공식이나 기본 개념을 나열하는 대신 새로운 실험 상황, 비교 사례, 사료, 논점이나 조건이 주어진 탐구·적용 자료**를 담아 학생이 배운 개념을 스스로 떠올려 적용하고 추론하게 만드세요.
   - 기본 개념이나 공식을 묻는 문제라면 지문 없이 \`questionText\`만으로 출제하거나(단, 기본 공식 자체를 지문에 답처럼 써주지 말 것), 조건을 변형한 문제로 출제하세요.
3. **★ 읽기 지문(passage) 분리 출제 규칙 ★**:
   - 문제 풀이에 필요한 실험 상황·사료·독해 지문·대화문 등이 있을 때만 \`passage\`와 \`passageTitle\`에 담고, 지문이 필요 없는 독립형 문제라면 \`passage\`와 \`passageTitle\`을 빈 문자열 \`""\`으로 반환하세요.
4. **★ 절대 금지 표현 및 즉석 SVG 그림 생성 규칙 ★**:
   - 문제 지문(\`questionText\`)과 읽기 지문(\`passage\`)에 절대 "학습지의 그림 (가)처럼", "위 이미지의 도표를 보고", "첨부된 사진의 그래프와 같이" 등 **원본 이미지를 직접 참조하는 표현을 쓰지 마세요.**
   - 도형, 그래프, 실험 장치, 도표 등이 필요한 문제라면 \`<svg viewBox="0 0 360 220" xmlns="http://www.w3.org/2000/svg">...</svg>\` 코드를 \`svgDiagram\` 필드에 직접 작성하세요. 그림이 불필요한 문제는 빈 문자열 \`""\`으로 반환하세요.
5. **문항 수 및 유형 비율**:
   - 총 문항 수: 정확히 ${totalCount}문항
   - 객관식(type: "multiple_choice"): 정확히 ${mcCount}문항 (4지선다형)
   - 주관식(type: "short_answer"): 정확히 ${saCount}문항 (단답형 또는 간결한 서술형)
6. **난이도**: '${difficulty}' 수준에 맞춰 지문의 깊이와 선택지의 변별력을 조절하세요.
7. **언어**: 한국어(영어 독해 지문 본문은 영어)로 작성하세요.`;
}

// ============================================================================
// 1-2. 재사용 가능한 접이식 지문 뷰어 컴포넌트
// ============================================================================

function PassageAccordion({ passage, passageTitle, defaultOpen = false, compact = false }) {
  const [isOpen, setIsOpen] = useState(defaultOpen);
  const [fontSizeMode, setFontSizeMode] = useState('normal');

  if (!passage || String(passage).trim() === '') return null;

  const trimmedPassage = String(passage).trim();
  const charCount = trimmedPassage.length;
  const titleLabel =
    passageTitle && String(passageTitle).trim() !== ''
      ? String(passageTitle).trim()
      : '문제 풀이 지문 (탐구·사료 자료)';

  return (
    <div
      className={`${
        compact ? 'mb-3.5' : 'mb-4'
      } rounded-2xl border-2 border-indigo-200/90 bg-gradient-to-r from-indigo-50/75 via-blue-50/60 to-violet-50/75 overflow-hidden transition-all shadow-2xs`}
    >
      <button
        type="button"
        onClick={() => setIsOpen((prev) => !prev)}
        aria-expanded={isOpen}
        className="w-full px-4 py-3 flex items-center justify-between gap-3 text-left hover:bg-indigo-100/45 transition-colors"
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-xl bg-indigo-600 text-white flex items-center justify-center shrink-0 shadow-xs">
            <BookOpen className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs sm:text-[13px] font-extrabold text-indigo-950 truncate">
                {titleLabel}
              </span>
              <span className="px-2 py-0.5 rounded-full bg-white/90 text-indigo-700 border border-indigo-200/80 text-[10px] font-bold shrink-0">
                공백포함 {charCount.toLocaleString()}자
              </span>
            </div>
            {!isOpen && (
              <p className="text-[11px] text-slate-500 truncate mt-0.5">
                {trimmedPassage.slice(0, 58)}...
              </p>
            )}
          </div>
        </div>

        <span
          className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-extrabold shrink-0 transition-all ${
            isOpen
              ? 'bg-slate-800 text-white shadow-xs'
              : 'bg-indigo-600 text-white shadow-xs hover:bg-indigo-700'
          }`}
        >
          {isOpen ? (
            <>
              <ChevronUp className="w-3.5 h-3.5" />
              지문 접기
            </>
          ) : (
            <>
              <ChevronDown className="w-3.5 h-3.5" />
              지문 펼쳐보기
            </>
          )}
        </span>
      </button>

      {isOpen && (
        <div className="px-4 sm:px-5 pb-4 pt-2 border-t border-indigo-200/70 bg-white/95">
          <div className="flex items-center justify-between gap-2 pb-2.5 mb-3 border-b border-slate-100">
            <span className="text-[11px] font-bold text-slate-400 flex items-center gap-1">
              <AlignLeft className="w-3.5 h-3.5 text-indigo-500" />
              제시문 본문
            </span>
            <div className="inline-flex items-center gap-1 bg-slate-100 p-0.5 rounded-lg">
              <button
                type="button"
                onClick={() => setFontSizeMode('normal')}
                className={`px-2 py-0.5 rounded-md text-[11px] font-bold transition-colors ${
                  fontSizeMode === 'normal'
                    ? 'bg-white text-indigo-700 shadow-2xs'
                    : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                보통 글씨
              </button>
              <button
                type="button"
                onClick={() => setFontSizeMode('large')}
                className={`px-2 py-0.5 rounded-md text-[11px] font-bold transition-colors ${
                  fontSizeMode === 'large'
                    ? 'bg-white text-indigo-700 shadow-2xs'
                    : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                큰 글씨 가+
              </button>
            </div>
          </div>

          <div
            className={`font-serif text-slate-800 leading-[1.85] tracking-[-0.01em] space-y-3 max-h-[380px] overflow-y-auto pr-1 ${
              fontSizeMode === 'large' ? 'text-base sm:text-[17px]' : 'text-sm sm:text-[15px]'
            }`}
          >
            {trimmedPassage
              .split(/\n+/)
              .filter((para) => para.trim() !== '')
              .map((paragraph, idx) => (
                <p key={idx} className="indent-2 break-keep">
                  {paragraph}
                </p>
              ))}
          </div>
        </div>
      )}
    </div>
  );
}

// ============================================================================
// 2. 메인 앱 컴포넌트
// ============================================================================

export default function App() {
  const [step, setStep] = useState('setup');
  const [mode, setMode] = useState('worksheet');
  const [images, setImages] = useState([]);
  const [previewModal, setPreviewModal] = useState(null);
  const [isDragging, setIsDragging] = useState(false);

  // 저장된 학습지 보관함 상태
  const [savedWorkbooks, setSavedWorkbooks] = useState([]);
  const [activeWorkbookId, setActiveWorkbookId] = useState(null);
  const [workbookTitleInput, setWorkbookTitleInput] = useState('');
  const [editingTitleId, setEditingTitleId] = useState(null);
  const [editingTitleValue, setEditingTitleValue] = useState('');
  const [toastMsg, setToastMsg] = useState('');

  const [totalQuestions, setTotalQuestions] = useState(5);
  const [mcRatio, setMcRatio] = useState(60);
  const [difficulty, setDifficulty] = useState('응용');
  const [customRequest, setCustomRequest] = useState('');

  const [isGenerating, setIsGenerating] = useState(false);
  const [loadingStageIndex, setLoadingStageIndex] = useState(0);
  const [errorMsg, setErrorMsg] = useState('');

  const [questions, setQuestions] = useState([]);
  const [userAnswers, setUserAnswers] = useState({});
  const [isReviewMode, setIsReviewMode] = useState(false);
  const [reviewIndices, setReviewIndices] = useState([]);
  const [wrongAnalyses, setWrongAnalyses] = useState({});

  const fileInputRef = useRef(null);

  const mcCount = Math.round((totalQuestions * mcRatio) / 100);
  const saCount = totalQuestions - mcCount;

  const QUICK_REQUEST_TAGS = [
    '계산 문제 위주로 출제해주세요',
    '학습지 기존 문제와 숫자·상황을 바꿔 겹치지 않게 내주세요',
    '헷갈리기 쉬운 함정 선지를 포함해주세요',
    '조건을 변형한 적용·추론 문제를 넣어주세요'
  ];

  const MODES = [
    {
      id: 'worksheet',
      title: '학습지 / 프린트물 모드',
      shortTitle: '학습지',
      badge: '낙서·체크 소거',
      desc: '볼펜 자국, 체크 표시, 낙서를 지우고 원본 인쇄 문제와 자료만 추출해 새 문제를 출제합니다.',
      icon: FileText,
      color: 'from-blue-500 to-indigo-600',
      lightBg: 'bg-blue-50/80 border-blue-200 text-blue-700',
      loadingSteps: [
        '학습지 이미지 스캔 및 기울기 보정 중...',
        '손글씨 낙서 및 기존 체크 표시 AI 소거 중...',
        '원본 인쇄 지문 및 도표·그림 구조화 중...',
        '즉석 도형 렌더링 및 맞춤형 문제 생성 중...'
      ]
    },
    {
      id: 'textbook',
      title: '교과서 페이지 모드',
      shortTitle: '교과서',
      badge: '핵심 개념 집중',
      desc: '본문의 주요 용어, 인과관계, 핵심 원리를 분석해 시험 출제 1순위 문제를 만듭니다.',
      icon: BookOpen,
      color: 'from-violet-500 to-purple-600',
      lightBg: 'bg-violet-50/80 border-violet-200 text-violet-700',
      loadingSteps: [
        '교과서 페이지 본문 및 도표 영역 인식 중...',
        '핵심 개념어, 정의 및 인과관계 추출 중...',
        '시험 출제 빈도가 높은 포인트 선별 중...',
        '난이도별 객관식·주관식 문항 출제 중...'
      ]
    },
    {
      id: 'handwriting',
      title: '손글씨 필기노트 모드',
      shortTitle: '필기노트',
      badge: '악필·문맥 해독',
      desc: '흘려 쓴 글씨나 약어, 화살표 정리도 문맥으로 정밀 해독해 필기 기반 문제를 출제합니다.',
      icon: PenTool,
      color: 'from-indigo-500 to-fuchsia-600',
      lightBg: 'bg-indigo-50/80 border-indigo-200 text-indigo-700',
      loadingSteps: [
        '손글씨 필기 획 및 레이아웃 정밀 스캔 중...',
        '문맥 기반 흘림체·약어 AI 해독 중...',
        '필기노트 속 강조 포인트 및 핵심 요약 중...',
        '나만의 필기 맞춤형 퀴즈 생성 중...'
      ]
    }
  ];

  const currentModeObj = MODES.find((m) => m.id === mode);
  const activeWorkbookObj = savedWorkbooks.find((w) => w.id === activeWorkbookId) || null;

  const showToast = (msg) => {
    setToastMsg(msg);
    setTimeout(() => {
      setToastMsg((prev) => (prev === msg ? '' : prev));
    }, 3200);
  };

  useEffect(() => {
    getAllSavedWorkbooks()
      .then((list) => setSavedWorkbooks(list))
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!isGenerating) {
      setLoadingStageIndex(0);
      return;
    }
    const interval = setInterval(() => {
      setLoadingStageIndex((prev) =>
        prev < currentModeObj.loadingSteps.length - 1 ? prev + 1 : prev
      );
    }, 2400);
    return () => clearInterval(interval);
  }, [isGenerating, currentModeObj]);

  const handleFilesAdded = (files) => {
    setErrorMsg('');
    const validFiles = Array.from(files).filter((f) => f.type.startsWith('image/'));
    if (validFiles.length === 0) {
      setErrorMsg('이미지 파일(JPG, PNG, WEBP 등)만 업로드할 수 있습니다.');
      return;
    }

    // 새 파일을 직접 올리면 기존 저장본 연결 해제(새 항목으로 저장되도록)
    if (activeWorkbookId) {
      setActiveWorkbookId(null);
    }

    validFiles.forEach((file) => {
      const reader = new FileReader();
      reader.onload = (e) => {
        setImages((prev) => [
          ...prev,
          {
            id: `${Date.now()}-${Math.random().toString(36).substring(2, 9)}`,
            dataUrl: e.target.result,
            name: file.name,
            rotation: 0
          }
        ]);
      };
      reader.readAsDataURL(file);
    });
  };

  const handleDrop = (e) => {
    e.preventDefault();
    setIsDragging(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      handleFilesAdded(e.dataTransfer.files);
    }
  };

  const rotateImage = (id) => {
    setImages((prev) =>
      prev.map((img) =>
        img.id === id ? { ...img, rotation: (img.rotation + 90) % 360 } : img
      )
    );
  };

  const removeImage = (id) => {
    setImages((prev) => prev.filter((img) => img.id !== id));
    if (images.length <= 1) {
      setActiveWorkbookId(null);
      setWorkbookTitleInput('');
    }
  };

  const clearCurrentSetup = () => {
    setImages([]);
    setActiveWorkbookId(null);
    setWorkbookTitleInput('');
    setErrorMsg('');
  };

  const appendQuickTag = (tagText) => {
    setCustomRequest((prev) => {
      const trimmed = prev.trim();
      if (!trimmed) return tagText;
      if (trimmed.includes(tagText)) return trimmed;
      return `${trimmed}, ${tagText}`;
    });
  };

  // 보관함 항목 불러오기 (새 변형 문제 출제 준비)
  const loadWorkbookForNewQuiz = (wb) => {
    setErrorMsg('');
    setMode(wb.mode || 'worksheet');
    setImages(wb.images || []);
    setActiveWorkbookId(wb.id);
    setWorkbookTitleInput(wb.title || '');
    setStep('setup');
    showToast(`'${wb.title}' 자료를 불러왔습니다. 기존 문제와 겹치지 않게 새 문제를 출제합니다!`);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // 보관함 항목의 기존 문제 바로 다시 풀기
  const replaySavedQuestions = (wb) => {
    if (!wb.lastQuestions || wb.lastQuestions.length === 0) {
      loadWorkbookForNewQuiz(wb);
      return;
    }
    setErrorMsg('');
    setMode(wb.mode || 'worksheet');
    setImages(wb.images || []);
    setActiveWorkbookId(wb.id);
    setWorkbookTitleInput(wb.title || '');
    setQuestions(wb.lastQuestions);
    setUserAnswers({});
    setWrongAnalyses({});
    setIsReviewMode(false);
    setReviewIndices([]);
    setStep('quiz');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleSaveTitleEdit = async (wbId) => {
    const trimmed = editingTitleValue.trim();
    if (!trimmed) {
      setEditingTitleId(null);
      return;
    }
    const target = savedWorkbooks.find((w) => w.id === wbId);
    if (target) {
      const updated = { ...target, title: trimmed };
      await saveWorkbookToDB(updated).catch(() => {});
      setSavedWorkbooks((prev) => prev.map((w) => (w.id === wbId ? updated : w)));
      if (activeWorkbookId === wbId) {
        setWorkbookTitleInput(trimmed);
      }
      showToast('학습지 제목이 수정되었습니다.');
    }
    setEditingTitleId(null);
  };

  const handleDeleteWorkbook = async (wbId, wbTitle) => {
    await deleteWorkbookFromDB(wbId).catch(() => {});
    setSavedWorkbooks((prev) => prev.filter((w) => w.id !== wbId));
    if (activeWorkbookId === wbId) {
      setActiveWorkbookId(null);
    }
    showToast(`'${wbTitle}' 자료가 보관함에서 삭제되었습니다.`);
  };

  const generateQuiz = async () => {
    if (!apiKey) {
      setErrorMsg('Vercel 환경변수(VITE_GEMINI_API_KEY)가 설정되지 않았습니다.');
      return;
    }
    if (images.length === 0) {
      setErrorMsg('먼저 학습지, 교과서, 또는 필기노트 이미지를 1장 이상 업로드해주세요.');
      return;
    }

    setErrorMsg('');
    setIsGenerating(true);
    setLoadingStageIndex(0);

    const existingWorkbook = activeWorkbookId
      ? savedWorkbooks.find((w) => w.id === activeWorkbookId)
      : null;
    const previousQuestionTexts = existingWorkbook?.previousQuestionTexts || [];

    try {
      const imageParts = await Promise.all(
        images.map(async (img) => {
          const { base64, mimeType } = await getRotatedBase64(img.dataUrl, img.rotation);
          return {
            inlineData: {
              mimeType,
              data: base64
            }
          };
        })
      );

      const systemInstruction = getModeSystemInstruction(
        mode,
        totalQuestions,
        mcCount,
        saCount,
        difficulty,
        customRequest,
        previousQuestionTexts
      );

      const userPrompt = `첨부된 ${images.length}장의 학습 자료 이미지를 분석하여, 총 ${totalQuestions}문항(객관식 ${mcCount}문항, 주관식 ${saCount}문항)을 '${difficulty}' 난이도로 출제해주세요.${
        customRequest.trim() ? ` 특히 다음 세부 요청사항을 반드시 반영해주세요: [${customRequest.trim()}].` : ''
      }${
        previousQuestionTexts.length > 0
          ? ` 이 학습지에서 이전에 출제했던 ${previousQuestionTexts.length}개 문항과 질문 내용이나 수치가 겹치지 않도록 완전히 새로운 변형 문제로 출제해주세요.`
          : ''
      } 기본 공식이나 단순 개념 정의를 지문에 그대로 적어주지 말고, 실험·사례·조건 적용 중심의 문제로 출제해주세요. 그림이 필요한 문제는 원본 이미지를 언급하지 말고 svgDiagram 필드에 즉석 SVG 코드를 직접 그려주세요.`;

      const payload = {
        contents: [
          {
            role: 'user',
            parts: [{ text: userPrompt }, ...imageParts]
          }
        ],
        systemInstruction: {
          parts: [{ text: systemInstruction }]
        },
        generationConfig: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: 'OBJECT',
            properties: {
              extractedTopicSummary: {
                type: 'STRING',
                description: '이미지에서 추출된 전체 학습 단원 및 핵심 주제 요약 (15자 내외 간결한 제목)'
              },
              questions: {
                type: 'ARRAY',
                items: {
                  type: 'OBJECT',
                  properties: {
                    id: { type: 'INTEGER' },
                    type: {
                      type: 'STRING',
                      description: '반드시 "multiple_choice" 또는 "short_answer" 중 하나'
                    },
                    passageTitle: {
                      type: 'STRING',
                      description:
                        '탐구·사료·독해 등 지문이 필요한 문제일 경우 제목/안내 문구 (기본 공식·개념 요약 지문 금지). 지문이 불필요하면 ""'
                    },
                    passage: {
                      type: 'STRING',
                      description:
                        '실험·비교·사료 등 응용 풀이용 지문 본문 (옴의 법칙 등 단순 기본 공식·개념 지문 금지). 독립형 문제면 ""'
                    },
                    questionText: {
                      type: 'STRING',
                      description:
                        '명확하고 완성도 높은 문제 질문 (원본 이미지 직접 참조 금지)'
                    },
                    svgDiagram: {
                      type: 'STRING',
                      description:
                        '도형·그래프·실험장치·도표가 필요한 문제일 경우 즉석에서 그린 인라인 <svg viewBox="0 0 360 220" xmlns="http://www.w3.org/2000/svg">...</svg> 코드. 불필요하면 ""'
                    },
                    options: {
                      type: 'ARRAY',
                      items: { type: 'STRING' },
                      description: '객관식인 경우 4개의 선택지 배열, 주관식인 경우 빈 배열 []'
                    },
                    correctOptionIndex: {
                      type: 'INTEGER',
                      description: '객관식인 경우 정답 인덱스 (0~3), 주관식인 경우 -1'
                    },
                    answerText: {
                      type: 'STRING',
                      description: '정답 텍스트'
                    },
                    explanation: {
                      type: 'STRING',
                      description: '정답과 오답 이유를 설명하는 상세 해설'
                    },
                    keyword: {
                      type: 'STRING',
                      description: '핵심 개념 키워드'
                    }
                  },
                  required: [
                    'id',
                    'type',
                    'passageTitle',
                    'passage',
                    'questionText',
                    'svgDiagram',
                    'options',
                    'correctOptionIndex',
                    'answerText',
                    'explanation',
                    'keyword'
                  ]
                }
              }
            },
            required: ['extractedTopicSummary', 'questions']
          }
        }
      };

      const apiUrl = `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent`;
      const result = await fetchWithRetry(apiUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': apiKey
        },
        body: JSON.stringify(payload)
      });

      const rawText = result?.candidates?.[0]?.content?.parts?.[0]?.text;
      if (!rawText) {
        throw new Error('AI 응답에서 문제 데이터를 받지 못했습니다. 다시 시도해주세요.');
      }

      const parsed = JSON.parse(rawText);
      if (!parsed.questions || parsed.questions.length === 0) {
        throw new Error('문제가 생성되지 않았습니다. 이미지가 선명한지 확인 후 다시 시도해주세요.');
      }

      // IndexedDB 보관함에 자동 저장/업데이트
      const newQuestionSummaries = parsed.questions.map((q) => q.questionText.slice(0, 120));
      const wbId = existingWorkbook ? existingWorkbook.id : `wb-${Date.now()}`;
      const autoTitle =
        workbookTitleInput.trim() ||
        existingWorkbook?.title ||
        parsed.extractedTopicSummary ||
        `${currentModeObj.shortTitle} 학습 자료`;

      const workbookRecord = {
        id: wbId,
        title: autoTitle,
        mode,
        images,
        updatedAt: Date.now(),
        solveCount: (existingWorkbook?.solveCount || 0) + 1,
        previousQuestionTexts: [...previousQuestionTexts, ...newQuestionSummaries],
        lastQuestions: parsed.questions
      };

      try {
        await saveWorkbookToDB(workbookRecord);
        const updatedList = await getAllSavedWorkbooks();
        setSavedWorkbooks(updatedList);
        setActiveWorkbookId(wbId);
        setWorkbookTitleInput(autoTitle);
      } catch {
        // 스토리지 저장 실패 시에도 문제 풀이는 정상 진행
      }

      setQuestions(parsed.questions);
      setUserAnswers({});
      setWrongAnalyses({});
      setIsReviewMode(false);
      setReviewIndices([]);
      setStep('quiz');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) {
      setErrorMsg(err.message || '문제 생성 중 오류가 발생했습니다.');
    } finally {
      setIsGenerating(false);
    }
  };

  const checkIsCorrect = (q, userAns) => {
    if (userAns === undefined || userAns === null || userAns === '') return false;
    if (q.type === 'multiple_choice') {
      return Number(userAns) === Number(q.correctOptionIndex);
    } else {
      const normalize = (str) =>
        String(str)
          .trim()
          .toLowerCase()
          .replace(/\s+/g, '')
          .replace(/[.,!?()]/g, '');
      const userNorm = normalize(userAns);
      if (!userNorm) return false;

      const possibleAnswers = q.answerText
        .split(/[,/]|또는/)
        .map((s) => normalize(s))
        .filter(Boolean);

      return (
        normalize(q.answerText) === userNorm ||
        possibleAnswers.some((ans) => ans === userNorm)
      );
    }
  };

  const formatUserAnswerDisplay = (q, userAns) => {
    if (q.type === 'multiple_choice') {
      return userAns !== undefined && userAns !== null
        ? `${Number(userAns) + 1}번. ${q.options[Number(userAns)]}`
        : '미응답 (선택하지 않음)';
    }
    return userAns && String(userAns).trim() !== ''
      ? String(userAns).trim()
      : '미응답 (입력하지 않음)';
  };

  const formatCorrectAnswerDisplay = (q) => {
    if (q.type === 'multiple_choice') {
      return `${q.correctOptionIndex + 1}번. ${q.answerText}`;
    }
    return q.answerText;
  };

  const handleGradeQuiz = () => {
    setStep('result');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const analyzeWrongAnswer = async (qIndex) => {
    const q = questions[qIndex];
    const userAns = userAnswers[qIndex];
    const userAnswerDisplay = formatUserAnswerDisplay(q, userAns);
    const correctAnswerDisplay = formatCorrectAnswerDisplay(q);

    setWrongAnalyses((prev) => ({
      ...prev,
      [qIndex]: { loading: true, analysis: null, error: '' }
    }));

    try {
      const prompt = `다음은 학생이 푼 문제와 학생이 제출한 오답입니다. 학생이 왜 이 문제를 틀렸는지 사고 과정을 추적하여 맞춤형 오답 원인 분석을 제공해주세요.

[문제 유형]: ${q.type === 'multiple_choice' ? '객관식' : '주관식'}
[핵심 개념 키워드]: ${q.keyword}
[문제 지문]: ${q.questionText}
${q.type === 'multiple_choice' && q.options?.length ? `[선택지]: ${q.options.map((o, idx) => `${idx + 1}. ${o}`).join(' / ')}` : ''}
[실제 정답]: ${correctAnswerDisplay}
[기본 해설]: ${q.explanation}
[학생이 선택한/입력한 오답]: ${userAnswerDisplay}`;

      const payload = {
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        systemInstruction: {
          parts: [
            {
              text: '당신은 학생의 오답 패턴을 정확히 짚어내는 다정하고 예리한 1:1 학습 코치입니다. 학생이 고른 오답이 어떤 오개념이나 실수에서 비롯되었는지 구체적으로 분석하고 격려와 함께 학습 팁을 주세요.'
            }
          ]
        },
        generationConfig: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: 'OBJECT',
            properties: {
              causeType: { type: 'STRING' },
              reason: { type: 'STRING' },
              conceptTip: { type: 'STRING' },
              studyAdvice: { type: 'STRING' }
            },
            required: ['causeType', 'reason', 'conceptTip', 'studyAdvice']
          }
        }
      };

      const apiUrl = `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent`;
      const result = await fetchWithRetry(apiUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': apiKey
        },
        body: JSON.stringify(payload)
      });

      const rawText = result?.candidates?.[0]?.content?.parts?.[0]?.text;
      const parsed = JSON.parse(rawText);

      setWrongAnalyses((prev) => ({
        ...prev,
        [qIndex]: { loading: false, analysis: parsed, error: '' }
      }));
    } catch {
      setWrongAnalyses((prev) => ({
        ...prev,
        [qIndex]: {
          loading: false,
          analysis: null,
          error: '오답 분석을 불러오는 중 오류가 발생했습니다. 다시 시도해주세요.'
        }
      }));
    }
  };

  const startRetryWrongQuestions = () => {
    const wrongIdxList = questions
      .map((q, idx) => (!checkIsCorrect(q, userAnswers[idx]) ? idx : -1))
      .filter((idx) => idx !== -1);

    if (wrongIdxList.length === 0) return;

    const nextAnswers = { ...userAnswers };
    wrongIdxList.forEach((idx) => {
      delete nextAnswers[idx];
    });

    setUserAnswers(nextAnswers);
    setReviewIndices(wrongIdxList);
    setIsReviewMode(true);
    setStep('quiz');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const totalCount = questions.length;
  const correctCount = questions.reduce(
    (acc, q, idx) => acc + (checkIsCorrect(q, userAnswers[idx]) ? 1 : 0),
    0
  );
  const wrongCount = totalCount - correctCount;
  const scorePercent = totalCount > 0 ? Math.round((correctCount / totalCount) * 100) : 0;

  const activeQuestionIndices = isReviewMode
    ? reviewIndices
    : questions.map((_, idx) => idx);

  const answeredInActiveCount = activeQuestionIndices.filter(
    (idx) =>
      userAnswers[idx] !== undefined &&
      userAnswers[idx] !== null &&
      String(userAnswers[idx]).trim() !== ''
  ).length;

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-50 via-blue-50/40 to-violet-50/50 text-slate-800 font-sans selection:bg-violet-200 selection:text-violet-900">
      <header className="sticky top-0 z-30 backdrop-blur-md bg-white/85 border-b border-slate-200/70">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-2">
          <div
            onClick={() => !isGenerating && setStep('setup')}
            className="flex items-center gap-2.5 cursor-pointer group shrink-0"
          >
            <div className="w-9 h-9 rounded-xl bg-gradient-to-tr from-blue-600 to-violet-600 flex items-center justify-center text-white shadow-md shadow-indigo-500/20 group-hover:scale-105 transition-transform">
              <Sparkles className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-base sm:text-lg font-bold bg-gradient-to-r from-blue-700 via-indigo-700 to-violet-700 bg-clip-text text-transparent leading-tight">
                AI 스터디 퀴즈 메이커
              </h1>
              <p className="text-[11px] text-slate-500 font-medium hidden md:block">
                내 학습지·교과서·필기노트 기반 맞춤형 출제 & 오답 코칭
              </p>
            </div>
          </div>

          {savedWorkbooks.length > 0 && step !== 'setup' && (
            <button
              type="button"
              onClick={() => setStep('setup')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-xs font-bold border border-indigo-200 transition-colors"
            >
              <FolderOpen className="w-3.5 h-3.5" />
              보관함 ({savedWorkbooks.length})
            </button>
          )}
        </div>
      </header>

      <main className="max-w-5xl mx-auto px-4 sm:px-6 py-6 sm:py-8">
        {toastMsg && (
          <div className="mb-5 p-3.5 rounded-2xl bg-indigo-600 text-white text-xs sm:text-sm font-bold flex items-center justify-between gap-2 shadow-lg shadow-indigo-500/20">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{toastMsg}</span>
            </div>
            <button onClick={() => setToastMsg('')} className="p-0.5 text-indigo-200 hover:text-white">
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {errorMsg && (
          <div className="mb-6 p-4 rounded-2xl bg-rose-50 border border-rose-200 text-rose-700 flex items-start justify-between gap-3 shadow-sm">
            <div className="flex items-start gap-2.5">
              <AlertCircle className="w-5 h-5 text-rose-500 shrink-0 mt-0.5" />
              <p className="text-sm font-medium leading-relaxed">{errorMsg}</p>
            </div>
            <button
              onClick={() => setErrorMsg('')}
              className="p-1 text-rose-400 hover:text-rose-600 rounded-lg"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {step === 'setup' && (
          <div className="space-y-8">
            {/* 내 학습지 보관함 섹션 (저장된 자료가 있을 때 표시) */}
            {savedWorkbooks.length > 0 && (
              <section className="bg-white rounded-3xl p-5 sm:p-6 border-2 border-indigo-100 shadow-sm">
                <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
                  <div className="flex items-center gap-2">
                    <div className="w-8 h-8 rounded-xl bg-indigo-600 text-white flex items-center justify-center shadow-xs">
                      <FolderOpen className="w-4 h-4" />
                    </div>
                    <div>
                      <h2 className="text-base sm:text-lg font-extrabold text-slate-900">
                        내 학습지 보관함
                        <span className="ml-2 text-xs font-bold px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200">
                          {savedWorkbooks.length}개 저장됨
                        </span>
                      </h2>
                      <p className="text-[11px] text-slate-500">
                        다시 업로드할 필요 없이 클릭 한 번으로 이전에 푼 문제와 다른 새 변형 문제를 뽑을 수 있어요.
                      </p>
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                  {savedWorkbooks.map((wb) => {
                    const wbModeObj = MODES.find((m) => m.id === wb.mode) || MODES[0];
                    const isCurrentlyLoaded = activeWorkbookId === wb.id;
                    const isEditing = editingTitleId === wb.id;
                    const thumbUrl = wb.images?.[0]?.dataUrl;

                    return (
                      <div
                        key={wb.id}
                        className={`rounded-2xl p-3.5 border-2 transition-all flex flex-col justify-between gap-3 ${
                          isCurrentlyLoaded
                            ? 'border-indigo-600 bg-indigo-50/40 shadow-sm'
                            : 'border-slate-200/80 bg-slate-50/50 hover:bg-white hover:border-indigo-300'
                        }`}
                      >
                        <div className="flex items-start gap-3">
                          {thumbUrl && (
                            <div className="w-14 h-14 rounded-xl bg-white border border-slate-200 overflow-hidden shrink-0 flex items-center justify-center">
                              <img
                                src={thumbUrl}
                                alt={wb.title}
                                className="w-full h-full object-cover"
                              />
                            </div>
                          )}

                          <div className="flex-1 min-w-0">
                            <div className="flex items-center justify-between gap-1 mb-1">
                              <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-white border border-slate-200 text-slate-600">
                                {wbModeObj.shortTitle} · {wb.images?.length || 1}장
                              </span>
                              <div className="flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingTitleId(wb.id);
                                    setEditingTitleValue(wb.title);
                                  }}
                                  title="제목 수정"
                                  className="p-1 text-slate-400 hover:text-indigo-600 rounded"
                                >
                                  <Edit3 className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleDeleteWorkbook(wb.id, wb.title)}
                                  title="보관함에서 삭제"
                                  className="p-1 text-slate-400 hover:text-rose-600 rounded"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </div>

                            {isEditing ? (
                              <div className="flex items-center gap-1.5 my-1">
                                <input
                                  type="text"
                                  value={editingTitleValue}
                                  onChange={(e) => setEditingTitleValue(e.target.value)}
                                  onKeyDown={(e) => e.key === 'Enter' && handleSaveTitleEdit(wb.id)}
                                  className="w-full px-2 py-1 text-xs font-bold border border-indigo-400 rounded-lg bg-white focus:outline-none"
                                  autoFocus
                                />
                                <button
                                  type="button"
                                  onClick={() => handleSaveTitleEdit(wb.id)}
                                  className="px-2 py-1 rounded-lg bg-indigo-600 text-white text-[11px] font-bold shrink-0"
                                >
                                  저장
                                </button>
                              </div>
                            ) : (
                              <h3 className="text-sm font-extrabold text-slate-900 truncate">
                                {wb.title}
                              </h3>
                            )}

                            <div className="flex flex-wrap items-center gap-2 mt-1 text-[11px] text-slate-500">
                              <span className="inline-flex items-center gap-1">
                                <Layers className="w-3 h-3 text-indigo-500" />
                                누적 {wb.previousQuestionTexts?.length || 0}문항 출제됨
                              </span>
                              <span>·</span>
                              <span className="inline-flex items-center gap-1">
                                <Clock className="w-3 h-3" />
                                {formatKoreanDate(wb.updatedAt)}
                              </span>
                            </div>
                          </div>
                        </div>

                        <div className="grid grid-cols-2 gap-2 pt-1 border-t border-slate-200/60">
                          <button
                            type="button"
                            onClick={() => replaySavedQuestions(wb)}
                            className="py-2 px-2.5 rounded-xl bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 text-xs font-bold flex items-center justify-center gap-1 transition-colors"
                          >
                            <RefreshCw className="w-3.5 h-3.5 text-slate-500" />
                            방금 푼 문제 다시 풀기
                          </button>
                          <button
                            type="button"
                            onClick={() => loadWorkbookForNewQuiz(wb)}
                            className={`py-2 px-2.5 rounded-xl text-xs font-bold flex items-center justify-center gap-1 transition-colors ${
                              isCurrentlyLoaded
                                ? 'bg-indigo-700 text-white shadow-xs'
                                : 'bg-indigo-600 hover:bg-indigo-700 text-white shadow-2xs'
                            }`}
                          >
                            <Sparkles className="w-3.5 h-3.5" />
                            새 변형 문제 뽑기
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            )}

            <section>
              <div className="flex items-center justify-between mb-3.5">
                <h2 className="text-base sm:text-lg font-bold text-slate-800 flex items-center gap-2">
                  <span className="w-6 h-6 rounded-lg bg-blue-100 text-blue-700 text-xs font-extrabold flex items-center justify-center">
                    1
                  </span>
                  출제 모드 선택
                </h2>
                <span className="text-xs text-slate-500">자료 유형에 맞는 AI 전처리 엔진 적용</span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                {MODES.map((item) => {
                  const Icon = item.icon;
                  const isSelected = mode === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setMode(item.id)}
                      className={`text-left p-5 rounded-2xl border-2 transition-all duration-200 relative overflow-hidden group ${
                        isSelected
                          ? 'bg-white border-indigo-600 shadow-lg shadow-indigo-500/10 -translate-y-0.5'
                          : 'bg-white/75 border-slate-200/80 hover:border-indigo-300 hover:bg-white'
                      }`}
                    >
                      <div className="flex items-center justify-between mb-3">
                        <div
                          className={`w-11 h-11 rounded-xl bg-gradient-to-br ${item.color} text-white flex items-center justify-center shadow-sm`}
                        >
                          <Icon className="w-5 h-5" />
                        </div>
                        <span
                          className={`text-[11px] font-bold px-2.5 py-1 rounded-full border ${item.lightBg}`}
                        >
                          {item.badge}
                        </span>
                      </div>

                      <h3 className="font-bold text-slate-900 text-base mb-1.5 flex items-center justify-between">
                        {item.title}
                        {isSelected && (
                          <CheckCircle2 className="w-5 h-5 text-indigo-600 shrink-0" />
                        )}
                      </h3>
                      <p className="text-xs text-slate-500 leading-relaxed">{item.desc}</p>
                    </button>
                  );
                })}
              </div>
            </section>

            <section className="bg-white rounded-3xl p-5 sm:p-7 border border-slate-200/80 shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
                <h2 className="text-base sm:text-lg font-bold text-slate-800 flex items-center gap-2">
                  <span className="w-6 h-6 rounded-lg bg-violet-100 text-violet-700 text-xs font-extrabold flex items-center justify-center">
                    2
                  </span>
                  학습 자료 이미지 등록
                  <span className="text-xs font-medium text-slate-400 ml-1">
                    ({images.length}장 선택됨)
                  </span>
                </h2>

                <div className="flex items-center gap-2">
                  {images.length > 0 && (
                    <button
                      type="button"
                      onClick={clearCurrentSetup}
                      className="inline-flex items-center gap-1 px-3 py-2 rounded-xl text-xs font-semibold bg-slate-100 text-slate-600 hover:bg-slate-200 transition-colors"
                    >
                      선택 비우기
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold bg-blue-600 text-white hover:bg-blue-700 shadow-sm transition-colors"
                  >
                    <Upload className="w-4 h-4" />
                    파일 추가
                  </button>
                </div>
              </div>

              {activeWorkbookObj && (
                <div className="mb-4 p-3.5 rounded-2xl bg-indigo-50/90 border border-indigo-200 flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs text-indigo-900">
                    <span className="font-extrabold">📂 보관함 자료 불러옴:</span>{' '}
                    <strong>{activeWorkbookObj.title}</strong> (기존 출제{' '}
                    {activeWorkbookObj.previousQuestionTexts?.length || 0}문항과 겹치지 않게 새 문제를 출제합니다)
                  </div>
                  <button
                    type="button"
                    onClick={clearCurrentSetup}
                    className="text-[11px] font-bold text-indigo-700 underline hover:text-indigo-900"
                  >
                    새 학습지 올리기
                  </button>
                </div>
              )}

              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                multiple
                onChange={(e) => {
                  handleFilesAdded(e.target.files);
                  e.target.value = '';
                }}
                className="hidden"
              />

              {images.length === 0 ? (
                <div
                  onDragOver={(e) => {
                    e.preventDefault();
                    setIsDragging(true);
                  }}
                  onDragLeave={() => setIsDragging(false)}
                  onDrop={handleDrop}
                  onClick={() => fileInputRef.current?.click()}
                  className={`border-2 border-dashed rounded-2xl p-8 sm:p-12 text-center cursor-pointer transition-all ${
                    isDragging
                      ? 'border-indigo-500 bg-indigo-50/70 scale-[0.99]'
                      : 'border-slate-300 hover:border-indigo-400 hover:bg-slate-50/80'
                  }`}
                >
                  <div className="w-14 h-14 mx-auto mb-3 rounded-2xl bg-gradient-to-tr from-blue-100 to-violet-100 text-indigo-600 flex items-center justify-center">
                    <Upload className="w-7 h-7" />
                  </div>
                  <p className="text-sm sm:text-base font-bold text-slate-700 mb-1">
                    학습지, 교과서 페이지, 필기노트 이미지를 드래그하거나 클릭하여 업로드하세요
                  </p>
                  <p className="text-xs text-slate-500">
                    출제하면 보관함에 자동 저장되어 다음번엔 업로드 없이 새 변형 문제를 뽑을 수 있어요!
                  </p>
                </div>
              ) : (
                <div className="space-y-4">
                  <div
                    onDragOver={(e) => {
                      e.preventDefault();
                      setIsDragging(true);
                    }}
                    onDragLeave={() => setIsDragging(false)}
                    onDrop={handleDrop}
                    className={`grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-4 p-3 rounded-2xl transition-colors ${
                      isDragging ? 'bg-indigo-50/70 ring-2 ring-indigo-400' : 'bg-slate-50/70'
                    }`}
                  >
                    {images.map((img, index) => (
                      <div
                        key={img.id}
                        className="group relative bg-white rounded-xl border border-slate-200 overflow-hidden shadow-sm flex flex-col"
                      >
                        <div className="relative aspect-[4/3] bg-slate-100 overflow-hidden flex items-center justify-center">
                          <img
                            src={img.dataUrl}
                            alt={img.name}
                            style={{ transform: `rotate(${img.rotation}deg)` }}
                            className="w-full h-full object-contain transition-transform duration-300"
                          />
                          <span className="absolute top-2 left-2 px-2 py-0.5 rounded-md bg-slate-900/70 text-white text-[10px] font-bold">
                            #{index + 1}
                          </span>

                          <div className="absolute inset-0 bg-slate-900/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center gap-2">
                            <button
                              type="button"
                              onClick={() =>
                                setPreviewModal({
                                  dataUrl: img.dataUrl,
                                  rotation: img.rotation,
                                  scale: 1
                                })
                              }
                              title="크게 보기"
                              className="p-2 rounded-lg bg-white/90 text-slate-800 hover:bg-white shadow"
                            >
                              <ZoomIn className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => rotateImage(img.id)}
                              title="90도 회전"
                              className="p-2 rounded-lg bg-white/90 text-slate-800 hover:bg-white shadow"
                            >
                              <RotateCw className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => removeImage(img.id)}
                              title="삭제"
                              className="p-2 rounded-lg bg-rose-500 text-white hover:bg-rose-600 shadow"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </div>

                        <div className="px-2.5 py-2 flex items-center justify-between border-t border-slate-100 bg-white">
                          <span className="text-[11px] text-slate-500 truncate max-w-[90px]">
                            {img.name}
                          </span>
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => rotateImage(img.id)}
                              className="p-1 text-slate-500 hover:text-indigo-600 rounded"
                              title="회전"
                            >
                              <RotateCw className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => removeImage(img.id)}
                              className="p-1 text-slate-500 hover:text-rose-600 rounded"
                              title="삭제"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      </div>
                    ))}

                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="aspect-[4/3] rounded-xl border-2 border-dashed border-slate-300 hover:border-indigo-400 hover:bg-white flex flex-col items-center justify-center gap-1.5 text-slate-500 hover:text-indigo-600 transition-colors"
                    >
                      <Plus className="w-6 h-6" />
                      <span className="text-xs font-semibold">페이지 추가</span>
                    </button>
                  </div>

                  {/* 보관함 저장용 제목 입력 칸 */}
                  <div className="flex flex-col sm:flex-row sm:items-center gap-2 bg-slate-50 p-3.5 rounded-2xl border border-slate-200/80">
                    <label className="text-xs font-bold text-slate-700 shrink-0 flex items-center gap-1.5">
                      <FolderOpen className="w-4 h-4 text-indigo-600" />
                      보관함 저장 제목:
                    </label>
                    <input
                      type="text"
                      value={workbookTitleInput}
                      onChange={(e) => setWorkbookTitleInput(e.target.value)}
                      placeholder="비워두면 AI가 단원명을 분석해 자동으로 제목을 지어줍니다 (예: 중2 과학 전기 프린트)"
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs sm:text-sm font-medium focus:border-indigo-500 focus:outline-none"
                    />
                  </div>
                </div>
              )}
            </section>

            <section className="bg-white rounded-3xl p-5 sm:p-7 border border-slate-200/80 shadow-sm space-y-6">
              <h2 className="text-base sm:text-lg font-bold text-slate-800 flex items-center gap-2">
                <span className="w-6 h-6 rounded-lg bg-indigo-100 text-indigo-700 text-xs font-extrabold flex items-center justify-center">
                  3
                </span>
                출제 문항 및 비율 커스터마이징
              </h2>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-6 sm:gap-8">
                <div className="space-y-5">
                  <div>
                    <div className="flex items-center justify-between mb-2">
                      <label className="text-sm font-bold text-slate-700">총 출제 문항 수</label>
                      <span className="text-sm font-extrabold text-indigo-600 bg-indigo-50 px-3 py-0.5 rounded-full">
                        총 {totalQuestions}문제
                      </span>
                    </div>
                    <div className="grid grid-cols-4 gap-2">
                      {[3, 5, 8, 10].map((num) => (
                        <button
                          key={num}
                          type="button"
                          onClick={() => setTotalQuestions(num)}
                          className={`py-2.5 rounded-xl text-sm font-bold border transition-all ${
                            totalQuestions === num
                              ? 'bg-indigo-600 text-white border-indigo-600 shadow-sm'
                              : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                          }`}
                        >
                          {num}문항
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <label className="block text-sm font-bold text-slate-700 mb-2">
                      출제 난이도
                    </label>
                    <div className="grid grid-cols-3 gap-2">
                      {[
                        { label: '기본', desc: '개념 확인' },
                        { label: '응용', desc: '내신 표준' },
                        { label: '심화', desc: '고난도 추론' }
                      ].map((lvl) => (
                        <button
                          key={lvl.label}
                          type="button"
                          onClick={() => setDifficulty(lvl.label)}
                          className={`py-2.5 px-2 rounded-xl border text-center transition-all ${
                            difficulty === lvl.label
                              ? 'bg-violet-600 text-white border-violet-600 shadow-sm'
                              : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                          }`}
                        >
                          <div className="text-sm font-bold">{lvl.label}</div>
                          <div
                            className={`text-[10px] ${
                              difficulty === lvl.label ? 'text-violet-100' : 'text-slate-400'
                            }`}
                          >
                            {lvl.desc}
                          </div>
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="bg-gradient-to-br from-slate-50 to-indigo-50/50 rounded-2xl p-5 border border-slate-200/80 flex flex-col justify-between">
                  <div>
                    <div className="flex items-center justify-between mb-2">
                      <span className="text-sm font-bold text-slate-800 flex items-center gap-1.5">
                        <Sliders className="w-4 h-4 text-indigo-600" />
                        객관식 · 주관식 비율 설정
                      </span>
                      <span className="text-xs font-bold text-slate-500">
                        {mcRatio}% : {100 - mcRatio}%
                      </span>
                    </div>

                    <div className="h-3 w-full rounded-full bg-violet-200 overflow-hidden flex my-3 shadow-inner">
                      <div
                        style={{ width: `${mcRatio}%` }}
                        className="bg-blue-600 transition-all duration-150"
                      />
                      <div
                        style={{ width: `${100 - mcRatio}%` }}
                        className="bg-violet-600 transition-all duration-150"
                      />
                    </div>

                    <input
                      type="range"
                      min="0"
                      max="100"
                      step="10"
                      value={mcRatio}
                      onChange={(e) => setMcRatio(Number(e.target.value))}
                      className="w-full accent-indigo-600 cursor-pointer my-2"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-3 mt-3">
                    <div className="bg-white rounded-xl p-3 border border-blue-100 shadow-xs">
                      <div className="text-xs font-semibold text-blue-600 mb-0.5">
                        객관식 (4지선다)
                      </div>
                      <div className="text-xl font-extrabold text-slate-800">
                        {mcCount}
                        <span className="text-xs font-normal text-slate-500 ml-1">문항</span>
                      </div>
                    </div>
                    <div className="bg-white rounded-xl p-3 border border-violet-100 shadow-xs">
                      <div className="text-xs font-semibold text-violet-600 mb-0.5">
                        주관식 (단답/서술)
                      </div>
                      <div className="text-xl font-extrabold text-slate-800">
                        {saCount}
                        <span className="text-xs font-normal text-slate-500 ml-1">문항</span>
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              <div className="pt-4 border-t border-slate-100">
                <div className="flex items-center justify-between mb-2">
                  <label className="text-sm font-bold text-slate-800 flex items-center gap-1.5">
                    <MessageSquarePlus className="w-4 h-4 text-violet-600" />
                    세부 출제 요청사항
                    <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-slate-100 text-slate-500">
                      선택사항
                    </span>
                  </label>
                  {customRequest && (
                    <button
                      type="button"
                      onClick={() => setCustomRequest('')}
                      className="text-xs text-slate-400 hover:text-rose-500 font-medium"
                    >
                      초기화
                    </button>
                  )}
                </div>

                <textarea
                  rows={2}
                  value={customRequest}
                  onChange={(e) => setCustomRequest(e.target.value)}
                  placeholder="예: 계산 문제 위주로 출제해주세요 / 학습지 기존 문제와 숫자나 상황이 겹치지 않게 변형해서 내주세요"
                  className="w-full px-4 py-3 rounded-2xl border border-slate-200 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/15 focus:outline-none text-sm text-slate-700 bg-slate-50/60 focus:bg-white transition-all resize-none"
                />

                <div className="flex flex-wrap items-center gap-1.5 mt-2.5">
                  <span className="text-[11px] font-semibold text-slate-400 mr-1">
                    빠른 요청 추가:
                  </span>
                  {QUICK_REQUEST_TAGS.map((tag) => (
                    <button
                      key={tag}
                      type="button"
                      onClick={() => appendQuickTag(tag)}
                      className="text-[11px] font-semibold px-2.5 py-1 rounded-lg bg-indigo-50/70 text-indigo-700 border border-indigo-100 hover:bg-indigo-100 transition-colors"
                    >
                      + {tag}
                    </button>
                  ))}
                </div>
              </div>
            </section>

            <div className="pt-2 pb-8">
              <button
                type="button"
                onClick={generateQuiz}
                disabled={isGenerating || images.length === 0}
                className={`w-full py-4 px-6 rounded-2xl font-extrabold text-base sm:text-lg flex items-center justify-center gap-2.5 transition-all shadow-lg ${
                  images.length === 0
                    ? 'bg-slate-200 text-slate-400 cursor-not-allowed shadow-none'
                    : 'bg-gradient-to-r from-blue-600 via-indigo-600 to-violet-600 text-white hover:opacity-95 hover:shadow-indigo-500/25 active:scale-[0.99]'
                }`}
              >
                <Sparkles className="w-5 h-5" />
                {images.length === 0
                  ? '학습 자료 이미지를 먼저 업로드해주세요'
                  : activeWorkbookObj
                  ? `'${activeWorkbookObj.title}'로 새 변형 ${totalQuestions}문제 출제하기`
                  : `${currentModeObj.title}로 ${totalQuestions}문제 출제 & 보관함 저장`}
              </button>
            </div>
          </div>
        )}

        {step === 'quiz' && (
          <div className="space-y-6 pb-12">
            <div className="bg-white rounded-2xl p-4 sm:p-5 border border-slate-200/80 shadow-sm flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => setStep('setup')}
                  className="p-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-600 transition-colors"
                  title="자료 설정 및 보관함으로 돌아가기"
                >
                  <ChevronLeft className="w-5 h-5" />
                </button>
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-bold px-2.5 py-0.5 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200">
                      {isReviewMode ? '오답 노트 집중 복습' : currentModeObj.title}
                    </span>
                    <span className="text-xs font-semibold text-slate-500">
                      난이도: {difficulty}
                    </span>
                    {activeWorkbookObj && (
                      <span className="text-xs font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full border border-emerald-200">
                        보관함 저장됨
                      </span>
                    )}
                  </div>
                  <h2 className="text-base sm:text-lg font-bold text-slate-800 mt-1">
                    {isReviewMode
                      ? `틀렸던 ${activeQuestionIndices.length}문제를 다시 풀어보세요!`
                      : `총 ${questions.length}문항이 출제되었습니다.`}
                  </h2>
                </div>
              </div>

              <div className="flex items-center gap-3 ml-auto">
                <div className="text-right">
                  <div className="text-xs text-slate-500">답안 작성 현황</div>
                  <div className="text-sm font-extrabold text-indigo-600">
                    {answeredInActiveCount} / {activeQuestionIndices.length} 완료
                  </div>
                </div>
              </div>
            </div>

            <div className="space-y-5">
              {activeQuestionIndices.map((qIdx) => {
                const q = questions[qIdx];
                const currentAnswer = userAnswers[qIdx];
                const cleanSvg = sanitizeSvgCode(q.svgDiagram);

                return (
                  <div
                    key={q.id || qIdx}
                    className="bg-white rounded-3xl p-5 sm:p-7 border border-slate-200/80 shadow-sm transition-all"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 mb-3.5">
                      <div className="flex items-center gap-2">
                        <span className="px-3 py-1 rounded-xl bg-slate-900 text-white text-xs font-extrabold">
                          Q{qIdx + 1}
                        </span>
                        <span
                          className={`px-2.5 py-1 rounded-lg text-xs font-bold ${
                            q.type === 'multiple_choice'
                              ? 'bg-blue-50 text-blue-700 border border-blue-200'
                              : 'bg-violet-50 text-violet-700 border border-violet-200'
                          }`}
                        >
                          {q.type === 'multiple_choice' ? '객관식 (4지선다)' : '주관식 (단답/서술)'}
                        </span>
                        {q.passage && q.passage.trim() !== '' && (
                          <span className="px-2.5 py-1 rounded-lg text-xs font-bold bg-indigo-50 text-indigo-700 border border-indigo-200">
                            지문 포함
                          </span>
                        )}
                      </div>
                      <span className="text-xs font-medium text-slate-400">#{q.keyword}</span>
                    </div>

                    <PassageAccordion
                      passage={q.passage}
                      passageTitle={q.passageTitle}
                      defaultOpen={false}
                    />

                    <p className="text-base sm:text-[17px] font-bold text-slate-800 leading-relaxed mb-4 whitespace-pre-line">
                      {q.questionText}
                    </p>

                    {cleanSvg && (
                      <div className="mb-5 p-4 rounded-2xl bg-slate-50/90 border border-slate-200/90 flex flex-col items-center justify-center overflow-x-auto">
                        <div
                          className="w-full max-w-[400px] [&>svg]:w-full [&>svg]:h-auto [&>svg]:mx-auto"
                          dangerouslySetInnerHTML={{ __html: cleanSvg }}
                        />
                        <span className="text-[11px] text-slate-400 mt-1.5">
                          ※ AI가 문제 풀이를 위해 즉석에서 구성한 참고 도형·자료입니다.
                        </span>
                      </div>
                    )}

                    {q.type === 'multiple_choice' ? (
                      <div className="space-y-2.5">
                        {q.options.map((optionText, optIdx) => {
                          const isSelected = currentAnswer === optIdx;
                          return (
                            <button
                              key={optIdx}
                              type="button"
                              onClick={() =>
                                setUserAnswers((prev) => ({ ...prev, [qIdx]: optIdx }))
                              }
                              className={`w-full text-left p-3.5 sm:p-4 rounded-2xl border-2 transition-all flex items-center gap-3.5 ${
                                isSelected
                                  ? 'border-indigo-600 bg-indigo-50/70 text-indigo-950 shadow-xs'
                                  : 'border-slate-200/80 hover:border-indigo-300 hover:bg-slate-50 text-slate-700'
                              }`}
                            >
                              <span
                                className={`w-7 h-7 rounded-full text-xs font-extrabold flex items-center justify-center shrink-0 transition-colors ${
                                  isSelected
                                    ? 'bg-indigo-600 text-white'
                                    : 'bg-slate-100 text-slate-600'
                                }`}
                              >
                                {optIdx + 1}
                              </span>
                              <span className="text-sm sm:text-[15px] font-medium leading-snug">
                                {optionText}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    ) : (
                      <div>
                        <label className="block text-xs font-bold text-slate-500 mb-2">
                          정답 입력
                        </label>
                        <input
                          type="text"
                          value={currentAnswer || ''}
                          onChange={(e) =>
                            setUserAnswers((prev) => ({ ...prev, [qIdx]: e.target.value }))
                          }
                          placeholder="정답을 입력하세요"
                          className="w-full px-4 py-3.5 rounded-2xl border-2 border-slate-200 focus:border-violet-600 focus:outline-none text-sm sm:text-base font-medium bg-slate-50/50 focus:bg-white transition-colors"
                        />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            <div className="pt-2">
              <button
                type="button"
                onClick={handleGradeQuiz}
                className="w-full py-4 px-6 rounded-2xl bg-gradient-to-r from-blue-600 via-indigo-600 to-violet-600 text-white font-extrabold text-base sm:text-lg shadow-lg shadow-indigo-500/25 hover:opacity-95 transition-all flex items-center justify-center gap-2"
              >
                <CheckCircle2 className="w-5 h-5" />
                답안 제출 및 AI 채점하기
              </button>
            </div>
          </div>
        )}

        {step === 'result' && (
          <div className="space-y-6 pb-14">
            <div className="bg-white rounded-3xl p-6 sm:p-8 border border-slate-200/80 shadow-sm relative overflow-hidden">
              <div className="absolute top-0 right-0 w-48 h-48 bg-gradient-to-bl from-indigo-100/70 via-violet-50/30 to-transparent rounded-bl-full pointer-events-none" />

              <div className="flex flex-col md:flex-row md:items-center justify-between gap-6 relative z-10">
                <div>
                  <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-indigo-50 text-indigo-700 text-xs font-bold mb-3">
                    <Award className="w-4 h-4" />
                    채점 완료
                  </div>
                  <h2 className="text-2xl sm:text-3xl font-extrabold text-slate-900">
                    총 {totalCount}문제 중{' '}
                    <span className="text-indigo-600">{correctCount}문제</span> 정답!
                  </h2>
                  <p className="text-sm text-slate-500 mt-1.5">
                    {wrongCount === 0
                      ? '완벽합니다! 출제된 범위의 모든 개념을 정확하게 이해하고 있어요.'
                      : `틀린 ${wrongCount}문제에 대해 아래에서 'AI 오답 원인 분석'으로 원인을 확인해보세요.`}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-4">
                  <div className="px-6 py-4 rounded-2xl bg-gradient-to-br from-blue-600 to-violet-600 text-white text-center shadow-md">
                    <div className="text-xs font-semibold text-blue-100">최종 점수</div>
                    <div className="text-3xl font-black tracking-tight">{scorePercent}점</div>
                  </div>

                  <div className="flex flex-col gap-2">
                    {wrongCount > 0 && (
                      <button
                        type="button"
                        onClick={startRetryWrongQuestions}
                        className="px-4 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs sm:text-sm font-bold flex items-center justify-center gap-1.5 shadow-sm transition-colors"
                      >
                        <RefreshCw className="w-4 h-4" />
                        틀린 문제만 다시 풀기 ({wrongCount}문항)
                      </button>
                    )}
                    {images.length > 0 && (
                      <button
                        type="button"
                        onClick={generateQuiz}
                        className="px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs sm:text-sm font-bold flex items-center justify-center gap-1.5 shadow-sm transition-colors"
                      >
                        <Sparkles className="w-4 h-4" />
                        같은 학습지로 새 변형 문제 뽑기
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setStep('setup')}
                      className="px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs sm:text-sm font-bold flex items-center justify-center gap-1.5 transition-colors"
                    >
                      보관함 / 새 자료로 이동
                    </button>
                  </div>
                </div>
              </div>
            </div>

            <div className="space-y-5">
              {questions.map((q, qIdx) => {
                const userAns = userAnswers[qIdx];
                const isCorrect = checkIsCorrect(q, userAns);
                const analysisState = wrongAnalyses[qIdx];
                const cleanSvg = sanitizeSvgCode(q.svgDiagram);
                const userAnswerText = formatUserAnswerDisplay(q, userAns);

                return (
                  <div
                    key={q.id || qIdx}
                    className={`bg-white rounded-3xl p-5 sm:p-7 border-2 shadow-sm transition-all ${
                      isCorrect ? 'border-emerald-200/90' : 'border-rose-200/90'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                      <div className="flex items-center gap-2">
                        {isCorrect ? (
                          <span className="inline-flex items-center gap-1 px-3 py-1 rounded-xl bg-emerald-100 text-emerald-800 text-xs font-extrabold">
                            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                            Q{qIdx + 1} 정답
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-3 py-1 rounded-xl bg-rose-100 text-rose-800 text-xs font-extrabold">
                            <XCircle className="w-4 h-4 text-rose-600" />
                            Q{qIdx + 1} 오답
                          </span>
                        )}
                        <span className="text-xs font-semibold px-2.5 py-1 rounded-lg bg-slate-100 text-slate-600">
                          핵심 개념: {q.keyword}
                        </span>
                      </div>
                    </div>

                    <PassageAccordion
                      passage={q.passage}
                      passageTitle={q.passageTitle}
                      defaultOpen={false}
                      compact={true}
                    />

                    <p className="text-base font-bold text-slate-800 leading-relaxed mb-4 whitespace-pre-line">
                      {q.questionText}
                    </p>

                    {cleanSvg && (
                      <div className="mb-4 p-3.5 rounded-2xl bg-slate-50 border border-slate-200 flex justify-center overflow-x-auto">
                        <div
                          className="w-full max-w-[360px] [&>svg]:w-full [&>svg]:h-auto"
                          dangerouslySetInnerHTML={{ __html: cleanSvg }}
                        />
                      </div>
                    )}

                    {q.type === 'multiple_choice' && (
                      <div className="space-y-2 mb-5">
                        {q.options.map((opt, optIdx) => {
                          const isThisCorrect = optIdx === q.correctOptionIndex;
                          const isThisUserChoice = optIdx === userAns;

                          let styleClass = 'border-slate-200 bg-slate-50/50 text-slate-600';
                          if (isThisCorrect) {
                            styleClass =
                              'border-emerald-500 bg-emerald-50/80 text-emerald-950 font-semibold';
                          } else if (isThisUserChoice && !isCorrect) {
                            styleClass =
                              'border-rose-400 bg-rose-50/80 text-rose-950 font-semibold';
                          }

                          return (
                            <div
                              key={optIdx}
                              className={`p-3 rounded-xl border text-sm flex items-center justify-between gap-2 ${styleClass}`}
                            >
                              <div className="flex items-center gap-2.5">
                                <span className="w-6 h-6 rounded-full bg-white border border-slate-200 text-xs font-bold flex items-center justify-center shrink-0">
                                  {optIdx + 1}
                                </span>
                                <span>{opt}</span>
                              </div>
                              <div className="flex items-center gap-1.5 shrink-0">
                                {isThisUserChoice && (
                                  <span className="text-[11px] font-bold px-2 py-0.5 rounded bg-slate-800 text-white">
                                    내 선택
                                  </span>
                                )}
                                {isThisCorrect && (
                                  <span className="text-[11px] font-bold px-2 py-0.5 rounded bg-emerald-600 text-white">
                                    정답
                                  </span>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-4">
                      <div
                        className={`p-3.5 rounded-2xl border ${
                          isCorrect
                            ? 'bg-emerald-50/60 border-emerald-200'
                            : 'bg-rose-50/60 border-rose-200'
                        }`}
                      >
                        <div className="text-[11px] font-bold text-slate-500 mb-0.5">
                          내가 제출한 답안
                        </div>
                        <div
                          className={`text-sm font-bold ${
                            isCorrect ? 'text-emerald-800' : 'text-rose-700'
                          }`}
                        >
                          {userAnswerText}
                        </div>
                      </div>

                      <div className="p-3.5 rounded-2xl bg-blue-50/60 border border-blue-200">
                        <div className="text-[11px] font-bold text-blue-600 mb-0.5">
                          모범 정답
                        </div>
                        <div className="text-sm font-bold text-slate-900">
                          {formatCorrectAnswerDisplay(q)}
                        </div>
                      </div>
                    </div>

                    <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200/80 mb-4">
                      <div className="text-xs font-extrabold text-slate-700 mb-1 flex items-center gap-1.5">
                        <BookOpen className="w-3.5 h-3.5 text-indigo-600" />
                        문제 해설
                      </div>
                      <p className="text-sm text-slate-700 leading-relaxed whitespace-pre-line">
                        {q.explanation}
                      </p>
                    </div>

                    {!isCorrect && (
                      <div className="mt-4 pt-4 border-t border-dashed border-rose-200">
                        {!analysisState || (!analysisState.loading && !analysisState.analysis) ? (
                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-gradient-to-r from-rose-50 via-violet-50 to-indigo-50 p-4 rounded-2xl border border-violet-200/80">
                            <div className="flex items-start gap-2.5">
                              <Brain className="w-5 h-5 text-violet-600 shrink-0 mt-0.5" />
                              <div>
                                <div className="text-sm font-bold text-slate-800">
                                  왜 이 문제를 틀렸을까요?
                                </div>
                                <p className="text-xs text-slate-500">
                                  제출한 답안과 풀이 과정을 바탕으로 오답 원인을 분석해줍니다.
                                </p>
                                {analysisState?.error && (
                                  <p className="text-xs text-rose-600 font-semibold mt-1">
                                    {analysisState.error}
                                  </p>
                                )}
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => analyzeWrongAnswer(qIdx)}
                              className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-violet-600 to-indigo-600 text-white text-xs font-bold hover:opacity-95 shadow-sm flex items-center justify-center gap-1.5 shrink-0"
                            >
                              <Sparkles className="w-3.5 h-3.5" />
                              AI 오답 원인 분석하기
                            </button>
                          </div>
                        ) : analysisState.loading ? (
                          <div className="p-5 rounded-2xl bg-violet-50/70 border border-violet-200 flex items-center justify-center gap-3 text-violet-700">
                            <Loader2 className="w-5 h-5 animate-spin" />
                            <span className="text-sm font-bold">
                              제출한 오답의 사고 패턴과 개념 취약점을 분석하고 있습니다...
                            </span>
                          </div>
                        ) : (
                          <div className="p-5 rounded-2xl bg-gradient-to-br from-violet-50/90 via-indigo-50/60 to-white border border-violet-200 shadow-xs space-y-3.5">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex items-center gap-2 text-violet-800 font-extrabold text-sm">
                                <Brain className="w-4 h-4 text-violet-600" />
                                AI 1:1 오답 원인 진단 결과
                              </div>
                              <span className="px-2.5 py-0.5 rounded-full bg-rose-100 text-rose-700 text-xs font-extrabold border border-rose-200">
                                진단 유형: {analysisState.analysis.causeType}
                              </span>
                            </div>

                            <div className="bg-white/90 p-3.5 rounded-xl border border-violet-100">
                              <div className="text-xs font-bold text-rose-600 mb-1">
                                🔍 틀린 원인 분석
                              </div>
                              <p className="text-sm text-slate-700 leading-relaxed">
                                {analysisState.analysis.reason}
                              </p>
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                              <div className="bg-white/90 p-3.5 rounded-xl border border-indigo-100">
                                <div className="text-xs font-bold text-indigo-600 mb-1 flex items-center gap-1">
                                  <Lightbulb className="w-3.5 h-3.5" />
                                  헷갈리지 않는 핵심 포인트
                                </div>
                                <p className="text-xs sm:text-sm text-slate-700 leading-relaxed">
                                  {analysisState.analysis.conceptTip}
                                </p>
                              </div>

                              <div className="bg-white/90 p-3.5 rounded-xl border border-emerald-100">
                                <div className="text-xs font-bold text-emerald-600 mb-1 flex items-center gap-1">
                                  <Check className="w-3.5 h-3.5" />
                                  추천 복습 액션
                                </div>
                                <p className="text-xs sm:text-sm text-slate-700 leading-relaxed">
                                  {analysisState.analysis.studyAdvice}
                                </p>
                              </div>
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </main>

      {isGenerating && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-md w-full p-7 shadow-2xl border border-slate-100 text-center space-y-5">
            <div className="relative w-16 h-16 mx-auto">
              <div className="absolute inset-0 rounded-2xl bg-gradient-to-tr from-blue-600 to-violet-600 animate-ping opacity-20" />
              <div className="relative w-16 h-16 rounded-2xl bg-gradient-to-tr from-blue-600 to-violet-600 text-white flex items-center justify-center shadow-lg">
                <Sparkles className="w-8 h-8 animate-pulse" />
              </div>
            </div>

            <div>
              <span className="inline-block px-3 py-1 rounded-full bg-indigo-50 text-indigo-700 text-xs font-bold mb-2">
                {currentModeObj.title} 작동 중
              </span>
              <h3 className="text-lg font-extrabold text-slate-900">
                AI가 학습 자료를 분석하고 있습니다
              </h3>
              <p className="text-sm text-indigo-600 font-semibold mt-2 min-h-[20px]">
                {currentModeObj.loadingSteps[loadingStageIndex]}
              </p>
            </div>

            <div className="space-y-2 text-left bg-slate-50 p-4 rounded-2xl border border-slate-100">
              {currentModeObj.loadingSteps.map((stepText, idx) => {
                const isDone = idx < loadingStageIndex;
                const isCurrent = idx === loadingStageIndex;
                return (
                  <div key={idx} className="flex items-center gap-2.5 text-xs">
                    {isDone ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
                    ) : isCurrent ? (
                      <Loader2 className="w-4 h-4 text-indigo-600 animate-spin shrink-0" />
                    ) : (
                      <div className="w-4 h-4 rounded-full border border-slate-300 shrink-0" />
                    )}
                    <span
                      className={
                        isCurrent
                          ? 'font-bold text-slate-800'
                          : isDone
                          ? 'text-slate-500 line-through'
                          : 'text-slate-400'
                      }
                    >
                      {stepText}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {previewModal && (
        <div
          onClick={() => setPreviewModal(null)}
          className="fixed inset-0 z-50 bg-slate-950/85 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-slate-900 rounded-3xl max-w-4xl w-full overflow-hidden border border-slate-700 shadow-2xl flex flex-col max-h-[90vh]"
          >
            <div className="px-5 py-3 border-b border-slate-800 flex items-center justify-between text-white">
              <span className="text-sm font-bold flex items-center gap-2">
                <Eye className="w-4 h-4 text-blue-400" />
                학습 자료 상세 미리보기
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    setPreviewModal((prev) => ({
                      ...prev,
                      scale: Math.max(0.5, prev.scale - 0.25)
                    }))
                  }
                  className="p-1.5 rounded-lg bg-slate-800 text-slate-200 hover:bg-slate-700"
                  title="축소"
                >
                  <ZoomOut className="w-4 h-4" />
                </button>
                <span className="text-xs font-mono text-slate-300 w-12 text-center">
                  {Math.round(previewModal.scale * 100)}%
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setPreviewModal((prev) => ({
                      ...prev,
                      scale: Math.min(2.5, prev.scale + 0.25)
                    }))
                  }
                  className="p-1.5 rounded-lg bg-slate-800 text-slate-200 hover:bg-slate-700"
                  title="확대"
                >
                  <ZoomIn className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewModal(null)}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 ml-2"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-auto p-6 flex items-center justify-center bg-slate-950">
              <img
                src={previewModal.dataUrl}
                alt="미리보기"
                style={{
                  transform: `rotate(${previewModal.rotation}deg) scale(${previewModal.scale})`
                }}
                className="max-w-full max-h-[70vh] object-contain transition-transform duration-200"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
