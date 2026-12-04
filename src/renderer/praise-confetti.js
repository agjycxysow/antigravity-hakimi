  // =========================================================================
  // Gemini 正向鼓励彩花动效模块
  // - 仅在当前回复由 Gemini 模型生成时生效；
  // - 以可见回复首段自然语言为主判信号，自动排除代码块/引用/引号元讨论/否定与强转折；
  // - 当回复为温和肯定句时，结合同轮 React Fiber 中 plannerResponse.thinking 的
  //   「明确认可用户判断」信号作为辅助加分；
  // - 使用全屏透明 Top Layer <canvas popover="manual">（pointer-events:none）
  //   渲染轻量物理彩花粒子，播放结束后自动停止 RAF 并移除节点。
  // =========================================================================
  const PRAISE_CONFETTI_STORAGE_KEY = 'ag_praise_confetti_v1';
  const PRAISE_CONFETTI_STYLE_ID = 'ag-praise-confetti-style';
  const PRAISE_CONFETTI_CANVAS_ID = 'ag-praise-confetti-canvas';
  const PRAISE_SCAN_DEBOUNCE_MS = 180;
  const PRAISE_COOLDOWN_MS = 4000;
  const PRAISE_ROUTE_SETTLE_MS = 1200;
  const PRAISE_LEAD_LIMIT = 180;

  let praiseConfettiEnabled = true;

  (() => {
    const bootUi = (typeof window !== 'undefined' && window.__AGContextMeterSettings?.uiPreferences) || null;
    if (bootUi && typeof bootUi.praiseConfettiEnabled === 'boolean') {
      praiseConfettiEnabled = bootUi.praiseConfettiEnabled;
      return;
    }
    try {
      const saved = localStorage?.getItem(PRAISE_CONFETTI_STORAGE_KEY);
      if (saved === 'true' || saved === 'false') {
        praiseConfettiEnabled = saved === 'true';
      }
    } catch {}
  })();

  const PRAISE_NON_GEMINI_RE = /\b(?:claude|anthropic|sonnet|opus|haiku|gpt(?:-\d[\w.-]*)?|openai|chatgpt|codex|o1|o3|o4|deepseek|qwen|llama|mistral)\b/i;
  const PRAISE_GEMINI_RE = /\b(?:gemini|google|gemini-4-(?:neon|hydrogen|argon|carbon)|neon|hydrogen|argon|carbon|orchestrator)\b/i;

  const PRAISE_STRONG_PATTERNS = [
    // 中文强正向赞扬 / 高度认可
    /太棒了/,
    /太对了/,
    /太准了/,
    /太精准了/,
    /太犀利了/,
    /太敏锐了/,
    /太厉害了/,
    /太强了/,
    /太精彩了/,
    /太赞了/,
    /太绝了/,
    /你说[得的](?:极其|非常|完全|太|特别|十分|相当|真的|绝对)(?:正确|对|精准|到位|有道理|在理|棒)/,
    /说[得的](?:极其|非常|完全|太|特别|十分|相当|真的)(?:正确|对|精准|到位|好|棒)/,
    /(?:极其|非常|完全|十分|绝对|百分百|100%)(?:正确|精准|到位|棒|出色|精彩)/,
    /一针见血/,
    /正中要害/,
    /直击要害/,
    /切中要害/,
    /神来之笔/,
    /画龙点睛/,
    /火眼金睛/,
    /说到点子上了/,
    /洞察(?:极其|非常|太|十分)?(?:敏锐|精准|深刻)/,
    /(?:这个|你的|这波)(?:发现|判断|定位|思路|方案|直觉|洞察|问题|点子|观察|分析|总结)(?:太|非常|极其|格外|真的)(?:棒|赞|准|精准|敏锐|犀利|精彩|出色|到位|绝|牛)/,
    /绝佳的?(?:思路|方案|发现|判断|洞察|点子|主意|时机|问题)/,
    // 英文强正向赞扬 / 高度认可
    /\bspot[\s-]+on\b/i,
    /\b(?:you(?:'ve|\s+have)?\s+)?nailed\s+it\b/i,
    /\b(?:that(?:'s|\s+is)|you(?:'re|\s+are))\s+(?:exactly|100%|completely|absolutely|totally)\s+(?:right|correct|spot[\s-]+on)\b/i,
    /\b(?:brilliant|fantastic|awesome|excellent|superb|stellar|phenomenal)\s+(?:catch|point|insight|idea|observation|diagnosis|call|question|analysis|find)\b/i,
    /\bgreat\s+(?:catch|insight|instinct|diagnosis|observation|call)\b/i,
    /\bcouldn(?:'t| not)\s+agree\s+more\b/i,
    /\bexactly\s+right\b/i,
    /\bdead[\s-]+on\b/i
  ];

  const PRAISE_MILD_PATTERNS = [
    /没错/,
    /你说[得的]对/,
    /说[得的]对/,
    /很有道理/,
    /非常有道理/,
    /好问题/,
    /很好的(?:问题|思路|想法|发现|点子|观察|判断)/,
    /确实如此/,
    /确实是这样/,
    /\bgood\s+(?:point|catch|question|idea|call)\b/i,
    /\byou(?:'re|\s+are)\s+right\b/i,
    /\bthat(?:'s|\s+is)\s+right\b/i,
    /\bmakes\s+total\s+sense\b/i
  ];

  const PRAISE_THINKING_USER_CONFIRM_PATTERNS = [
    /\buser(?:'s|\s+is|\s+has|\s+made|\s+caught|\s+spotted|\s+nailed|\s+identified)\b[\s\S]{0,48}\b(?:right|correct|spot[\s-]+on|great|brilliant|exact(?:ly)?|accurate|valid|sharp|good\s+(?:catch|point|insight|call))\b/i,
    /\b(?:they(?:'re|\s+are)\s+(?:completely|totally|100%|absolutely|exactly)\s+(?:right|correct)|spot[\s-]+on\s+(?:diagnosis|catch|observation|point)|great\s+catch\s+by\s+the\s+user)\b/i,
    /用户(?:说[得的]|判断|定位|发现|指出的|提的)(?:完全|非常|极其|很|太)?(?:对|正确|准确|精准|有道理|敏锐|在理)/
  ];

  const PRAISE_PRE_NEGATION_RE = /(?:不是|并非|并不是|不要|别说|别只说|切忌|避免|不能|不要只|拒绝|带有|包含|出现|回复|输出|匹配|触发词|关键词|示例|例如|比如|比如说|not|never|don't|do\s+not|avoid|instead\s+of)\s*$/i;
  const PRAISE_POST_REBUTTAL_RE = /^[\s，,；;！!。.]*(?:但是|不过|然而|可是|但其实|但实际上|只是|可惜|唯独|but\b|however\b|though\b|although\b|yet\b)/i;

  const pcState = {
    observer: null,
    scanTimer: null,
    routePollTimer: null,
    activeRoute: '',
    routeActivatedAt: 0,
    lastBurstAt: 0,
    baselineToolbars: new WeakSet(),
    triggeredBlocks: new WeakSet(),
    triggeredKeys: new Set(),
    seenBlockTexts: new WeakMap(),
    rafId: 0,
    canvasEl: null,
    particles: [],
    burstCount: 0,
    lastMatch: null,
    lastOrigin: null
  };

  function isPraiseConfettiEnabled() {
    return Boolean(praiseConfettiEnabled);
  }

  function isGeminiModelCandidate(raw) {
    if (typeof raw !== 'string') return null;
    const s = raw.trim();
    if (!s) return null;
    if (PRAISE_NON_GEMINI_RE.test(s)) return false;
    if (typeof detectModelVendor === 'function') {
      const vendor = detectModelVendor(s, s);
      if (vendor === 'Google') return true;
      if (vendor === 'Anthropic' || vendor === 'OpenAI') return false;
    }
    if (s.toLowerCase().startsWith('product:google:')) return true;
    if (PRAISE_GEMINI_RE.test(s)) return true;
    return null;
  }

  function isGeminiModelHint(candidates = []) {
    const list = Array.isArray(candidates) ? candidates : [candidates];
    for (const item of list) {
      const verdict = isGeminiModelCandidate(item);
      if (verdict === true) return true;
      if (verdict === false) return false;
    }
    return false;
  }

  function sanitizePraiseProse(rawText) {
    if (typeof rawText !== 'string' || !rawText.trim()) return '';
    let txt = rawText;
    // 剔除 Markdown 代码块与行内代码
    txt = txt.replace(/```[\s\S]*?```/g, ' ');
    txt = txt.replace(/~~~[\s\S]*?~~~/g, ' ');
    txt = txt.replace(/`[^`\n]+`/g, ' ');
    // 剔除 Markdown 引用行（> ...）
    txt = txt.replace(/^[ \t]*>.*$/gm, ' ');
    // 剔除引号包裹的字面引用/元讨论（如：带有“太棒了” / 说「太对了」 / "spot on"）
    txt = txt.replace(/[“「『][^”」』\n]{1,60}[”」』]/g, ' ');
    txt = txt.replace(/(?:"[^"\n]{1,60}"|'[^'\n]{1,60}')/g, ' ');
    // 去除常见 Markdown 强调符号
    txt = txt.replace(/[*_~#]+/g, '');
    return txt.replace(/\s+/g, ' ').trim();
  }

  function extractLeadSegment(cleanText, maxChars = PRAISE_LEAD_LIMIT) {
    if (!cleanText) return '';
    const slice = cleanText.slice(0, maxChars);
    // 优先取前两句（中英文句末标点分割）
    const sentences = slice.split(/(?<=[。！？!?\n])\s*/).filter(Boolean);
    if (sentences.length >= 2) {
      return sentences.slice(0, 2).join(' ').slice(0, maxChars);
    }
    return slice;
  }

  function matchPatternWithoutNegation(segment, patterns) {
    for (const re of patterns) {
      const m = re.exec(segment);
      if (!m) continue;
      const idx = m.index;
      const matchedText = m[0];
      const before = segment.slice(Math.max(0, idx - 18), idx);
      if (PRAISE_PRE_NEGATION_RE.test(before)) continue;
      const after = segment.slice(idx + matchedText.length, idx + matchedText.length + 28);
      if (PRAISE_POST_REBUTTAL_RE.test(after)) continue;
      return matchedText;
    }
    return '';
  }

  function hasThinkingUserConfirmation(thinkingText) {
    if (typeof thinkingText !== 'string' || !thinkingText.trim()) return false;
    // 只看末尾与开头各 ~1200 字，避免超长 thinking 正则开销
    const text = thinkingText.length > 2600
      ? `${thinkingText.slice(0, 1200)}\n${thinkingText.slice(-1400)}`
      : thinkingText;
    return PRAISE_THINKING_USER_CONFIRM_PATTERNS.some((re) => re.test(text));
  }

  function analyzePraiseSignal({ responseText = '', thinkingText = '', modelCandidates = [] } = {}) {
    const isGemini = isGeminiModelHint(modelCandidates);
    if (!isGemini) {
      return { matched: false, tier: 'none', reason: 'non-gemini', phrase: '', isGemini: false };
    }
    const clean = sanitizePraiseProse(responseText);
    if (!clean) {
      return { matched: false, tier: 'none', reason: 'empty', phrase: '', isGemini: true };
    }
    const lead = extractLeadSegment(clean, PRAISE_LEAD_LIMIT);
    const strongHit = matchPatternWithoutNegation(lead, PRAISE_STRONG_PATTERNS);
    if (strongHit) {
      return { matched: true, tier: 'strong', reason: 'strong-praise', phrase: strongHit, isGemini: true };
    }
    const mildHit = matchPatternWithoutNegation(lead, PRAISE_MILD_PATTERNS);
    if (mildHit && hasThinkingUserConfirmation(thinkingText)) {
      return { matched: true, tier: 'thinking-boosted', reason: 'mild-plus-thinking', phrase: mildHit, isGemini: true };
    }
    return { matched: false, tier: 'none', reason: mildHit ? 'mild-without-thinking' : 'no-match', phrase: '', isGemini: true };
  }

  function collectActiveModelCandidates(extraCandidates = []) {
    const out = [];
    const push = (v) => {
      if (typeof v === 'string' && v.trim()) out.push(v.trim());
    };
    if (Array.isArray(extraCandidates)) extraCandidates.forEach(push);
    try {
      if (typeof findHostModelSelectorContext === 'function') {
        const ctx = findHostModelSelectorContext();
        const sel = ctx?.selectedModel;
        if (sel && typeof sel === 'object') {
          push(sel.modelId);
          push(sel.id);
          push(sel.label);
          push(sel.displayName);
        } else if (typeof sel === 'string') {
          push(sel);
        }
      }
    } catch {}
    if (state?.latest) {
      push(state.latest.modelRaw);
      push(state.latest.modelId);
      push(state.latest.modelOrAlias?.model);
      push(state.latest.model);
    }
    try {
      const trigger = typeof document !== 'undefined' ? document.querySelector?.('[data-testid="model-selector-trigger"]') : null;
      if (trigger?.textContent) push(trigger.textContent);
    } catch {}
    return out;
  }

  function extractStepModelCandidates(steps) {
    const out = [];
    if (!Array.isArray(steps)) return out;
    const push = (v) => {
      if (typeof v === 'string' && v.trim()) out.push(v.trim());
    };
    for (let i = steps.length - 1; i >= 0; i--) {
      const st = steps[i];
      if (!st || typeof st !== 'object') continue;
      const pr = st.plannerResponse || st.step?.value || null;
      push(st.metadata?.generatorModel);
      push(st.metadata?.modelDisplayName);
      push(st.metadata?.model);
      push(pr?.model);
      push(pr?.modelDisplayName);
      push(pr?.responseModel);
      push(st.modelDisplayName);
      push(st.model);
      push(st.modelOrAlias?.model);
    }
    return out;
  }

  function readAssistantPayloadFromFiber(domNode) {
    if (!domNode || typeof domNode !== 'object') return null;
    for (const node of [domNode, domNode.parentElement]) {
      if (!node || typeof node !== 'object') continue;
      let key = null;
      try {
        key = Object.keys(node).find((k) => k.startsWith('__reactFiber$') || k.startsWith('__reactInternalInstance$'));
      } catch {}
      if (!key) continue;
      let fiber = node[key];
      let steps = null;
      let singleStep = null;
      let isLatest = false;
      for (let d = 0; fiber && d < 45; d++, fiber = fiber.return) {
        const p = fiber.memoizedProps;
        if (!p || typeof p !== 'object') continue;
        if (!steps && Array.isArray(p.steps) && p.steps.length > 0) {
          steps = p.steps;
          isLatest = Boolean(p.isLatest);
          break;
        }
        if (!singleStep && p.step && typeof p.step === 'object' && (p.step.plannerResponse || p.step.step?.case === 'plannerResponse')) {
          singleStep = p.step;
          if (typeof p.isLatest === 'boolean') isLatest = p.isLatest;
        }
      }
      const list = steps || (singleStep ? [singleStep] : null);
      if (!list) continue;
      let responseText = '';
      let thinkingText = '';
      let stepIndex = -1;
      for (let i = list.length - 1; i >= 0; i--) {
        const st = list[i];
        if (!st || typeof st !== 'object') continue;
        const rawIdx = st.metadata?.sourceTrajectoryStepInfo?.stepIndex ?? st.stepIndex;
        const n = Number(rawIdx);
        if (stepIndex < 0 && Number.isInteger(n) && n >= 0) stepIndex = n;
        const pr = st.plannerResponse || (st.step?.case === 'plannerResponse' ? st.step.value : null);
        if (pr && typeof pr === 'object') {
          if (!responseText) {
            const resp = pr.modifiedResponse || pr.response || '';
            if (typeof resp === 'string' && resp.trim()) responseText = resp;
          }
          if (!thinkingText) {
            const th = pr.thinking || pr.thought || '';
            if (typeof th === 'string' && th.trim()) thinkingText = th;
          }
        }
      }
      const modelCandidates = extractStepModelCandidates(list);
      if (responseText || thinkingText || stepIndex >= 0) {
        return { responseText, thinkingText, stepIndex, isLatest, modelCandidates };
      }
    }
    return null;
  }

  function extractCleanDomProse(container) {
    if (!container) return '';
    // 遍历子节点并跳过 pre / code / blockquote / details / toolbar / 控件，避免读入代码或思考折叠区
    const SKIP_TAGS = new Set(['PRE', 'CODE', 'BLOCKQUOTE', 'DETAILS', 'SCRIPT', 'STYLE', 'BUTTON', 'INPUT', 'TEXTAREA', 'SELECT', 'SVG']);
    const parts = [];
    const walk = (node) => {
      if (!node) return;
      if (node.nodeType === 3) {
        if (node.nodeValue) parts.push(node.nodeValue);
        return;
      }
      if (node.nodeType !== 1) return;
      const tag = String(node.tagName || '').toUpperCase();
      if (SKIP_TAGS.has(tag)) return;
      const tid = node.getAttribute?.('data-testid') || '';
      if (tid === 'cascade-system-message-toolbar' || tid === 'stop-button') return;
      if (node.id === 'ag-context-meter') return;
      const kids = node.childNodes || node.children || [];
      if (kids.length > 0) {
        for (const c of kids) walk(c);
      } else if (typeof node.textContent === 'string' && node.textContent) {
        parts.push(node.textContent);
      }
    };
    walk(container);
    return parts.join(' ').replace(/\s+/g, ' ').trim();
  }

  function findAssistantContentForToolbar(toolbar) {
    if (!toolbar) return null;
    // 向上找包裹单轮回复内容的最近容器（在遇到多层对话容器前）
    let cur = toolbar.parentElement;
    for (let depth = 0; cur && depth < 4; depth++, cur = cur.parentElement) {
      if (cur === document.body || cur === document.documentElement) break;
      const siblingToolbars = cur.querySelectorAll?.('[data-testid="cascade-system-message-toolbar"]');
      if (siblingToolbars && siblingToolbars.length > 1) break;
      const prose = cur.querySelector?.('.prose, [class*="markdown"], [data-testid*="message-content"]');
      if (prose && prose !== toolbar && !toolbar.contains?.(prose)) return prose;
      if (cur.previousElementSibling && cur.previousElementSibling !== toolbar) {
        const txt = extractCleanDomProse(cur);
        if (txt.length >= 2) return cur;
      }
    }
    return toolbar.previousElementSibling || toolbar.parentElement || null;
  }

  function isElementInsideIgnoredChrome(node) {
    if (!node || typeof node.closest !== 'function') return false;
    return Boolean(
      node.closest('#ag-context-meter') ||
      node.closest('[role="navigation"]') ||
      node.closest('[data-testid="conversation-row-sidebar"]') ||
      node.closest('[class*="@container/titlebar"]') ||
      node.closest('[data-aux-pane-focus-scope="true"]') ||
      node.closest('[data-testid*="user-message"], [data-role="user"]') ||
      node.closest('textarea, input, [contenteditable="true"], pre, code, blockquote, details')
    );
  }

  function ensurePraiseConfettiStyles() {
    if (typeof document === 'undefined' || !document.head) return;
    if (document.getElementById?.(PRAISE_CONFETTI_STYLE_ID)) return;
    const styleEl = document.createElement('style');
    styleEl.id = PRAISE_CONFETTI_STYLE_ID;
    styleEl.textContent =
      `#${PRAISE_CONFETTI_CANVAS_ID}{position:fixed;inset:0;width:100vw;height:100vh;margin:0;padding:0;border:0;background:transparent;pointer-events:none;overflow:hidden;z-index:2147483645}` +
      `#${PRAISE_CONFETTI_CANVAS_ID}::backdrop{background:transparent;pointer-events:none}`;
    document.head.appendChild(styleEl);
  }

  function cleanupPraiseConfettiCanvas() {
    if (pcState.rafId && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(pcState.rafId);
    }
    pcState.rafId = 0;
    pcState.particles = [];
    const cvs = pcState.canvasEl || (typeof document !== 'undefined' ? document.getElementById?.(PRAISE_CONFETTI_CANVAS_ID) : null);
    if (cvs) {
      try {
        if (typeof cvs.hidePopover === 'function' && (!cvs.matches || cvs.matches(':popover-open'))) {
          cvs.hidePopover();
        }
      } catch {}
      try { cvs.remove?.(); } catch {}
    }
    pcState.canvasEl = null;
  }

  function computeConfettiOriginBounds(vw, vh) {
    try {
      const tb = typeof document !== 'undefined' ? document.querySelector?.('[class*="@container/titlebar"]') : null;
      const r = tb?.getBoundingClientRect?.();
      if (r && r.width >= 260) {
        return {
          left: Math.max(0, r.left),
          right: Math.min(vw, r.right),
          width: Math.min(vw, r.right) - Math.max(0, r.left),
          bottom: vh
        };
      }
    } catch {}
    return { left: 0, right: vw, width: vw, bottom: vh };
  }

  function resolvePhraseOrigin(anchorEl, phrase, vw, vh) {
    const clampOrigin = (x, y, spanX, spanY, source) => ({
      x: Math.max(36, Math.min(vw - 36, x)),
      y: Math.max(36, Math.min(vh - 36, y)),
      spanX,
      spanY,
      source
    });

    // 1. 优先用 Range 精确测量命中的触发文案（如「太棒了」「你说的极其正确」）在视口中的位置
    if (anchorEl && typeof phrase === 'string' && phrase.trim() && typeof document !== 'undefined' && typeof document.createRange === 'function') {
      try {
        const SKIP_TAGS = new Set(['PRE', 'CODE', 'BLOCKQUOTE', 'DETAILS', 'SCRIPT', 'STYLE', 'BUTTON', 'INPUT', 'TEXTAREA', 'SELECT', 'SVG']);
        const segments = [];
        let combined = '';
        const walk = (node) => {
          if (!node || combined.length >= 420) return;
          if (node.nodeType === 3) {
            const val = String(node.nodeValue || '');
            if (val) {
              const start = combined.length;
              combined += val;
              segments.push({ node, start, end: combined.length });
            }
            return;
          }
          if (node.nodeType !== 1) return;
          const tag = String(node.tagName || '').toUpperCase();
          if (SKIP_TAGS.has(tag)) return;
          const tid = node.getAttribute?.('data-testid') || '';
          if (tid === 'cascade-system-message-toolbar' || tid === 'stop-button') return;
          for (const c of node.childNodes || node.children || []) {
            walk(c);
            if (combined.length >= 420) break;
          }
        };
        walk(anchorEl);

        const targetLower = phrase.trim().toLowerCase();
        const matchIdx = combined.toLowerCase().indexOf(targetLower);
        if (matchIdx >= 0) {
          const matchEnd = matchIdx + targetLower.length;
          let startSeg = null;
          let endSeg = null;
          for (const seg of segments) {
            if (!startSeg && matchIdx >= seg.start && matchIdx < seg.end) startSeg = seg;
            if (matchEnd > seg.start && matchEnd <= seg.end) {
              endSeg = seg;
              break;
            }
          }
          if (startSeg && endSeg) {
            const range = document.createRange();
            range.setStart(startSeg.node, matchIdx - startSeg.start);
            range.setEnd(endSeg.node, matchEnd - endSeg.start);
            const r = range.getBoundingClientRect?.();
            if (r && (r.width > 0 || r.height > 0) && r.bottom >= 0 && r.top <= vh && r.right >= 0 && r.left <= vw) {
              return clampOrigin(
                r.left + r.width * 0.5,
                r.top + r.height * 0.45,
                Math.min(44, Math.max(12, r.width * 0.45)),
                Math.min(12, Math.max(4, r.height * 0.35)),
                'phrase-range'
              );
            }
          }
        }
      } catch {}
    }

    // 2. 回退到锚点元素本身（按钮取中心；正文容器取首段开头附近）
    try {
      const ar = anchorEl?.getBoundingClientRect?.();
      if (ar && (ar.width > 0 || ar.height > 0) && ar.bottom >= 0 && ar.top <= vh) {
        const isSmallControl = ar.width <= 240 && ar.height <= 64;
        if (isSmallControl) {
          return clampOrigin(
            ar.left + ar.width * 0.5,
            ar.top + ar.height * 0.5,
            Math.min(28, Math.max(10, ar.width * 0.35)),
            8,
            'anchor-control'
          );
        }
        return clampOrigin(
          ar.left + Math.min(88, Math.max(28, ar.width * 0.22)),
          ar.top + Math.min(24, Math.max(12, ar.height * 0.3)),
          32,
          10,
          'anchor-lead'
        );
      }
    } catch {}

    // 3. 最终兜底：主对话区中上部偏左（靠近新回复首句常见位置）
    const bounds = computeConfettiOriginBounds(vw, vh);
    return clampOrigin(
      bounds.left + bounds.width * 0.38,
      Math.max(120, Math.min(vh * 0.32, 260)),
      34,
      10,
      'pane-fallback'
    );
  }

  function launchPraiseConfetti(opts = {}) {
    if (state.disposed || typeof document === 'undefined') return false;
    const force = Boolean(opts.force);
    if (!force && !praiseConfettiEnabled) return false;
    if (!force && document.hidden) return false;
    const now = Date.now();
    if (!force && now - pcState.lastBurstAt < PRAISE_COOLDOWN_MS) return false;

    const prefersReduced = Boolean(
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)')?.matches
    );
    if (!force && prefersReduced) return false;

    pcState.lastBurstAt = now;
    pcState.burstCount += 1;

    ensurePraiseConfettiStyles();
    const root = document.body || document.documentElement;
    if (!root) return true;

    let cvs = pcState.canvasEl;
    if (!cvs || cvs.isConnected === false) {
      cvs = document.getElementById?.(PRAISE_CONFETTI_CANVAS_ID) || document.createElement('canvas');
      cvs.id = PRAISE_CONFETTI_CANVAS_ID;
      cvs.setAttribute?.('popover', 'manual');
      cvs.setAttribute?.('aria-hidden', 'true');
      if (!cvs.parentNode && !cvs.parentElement) {
        root.appendChild(cvs);
      }
      pcState.canvasEl = cvs;
    }

    try {
      if (typeof cvs.showPopover === 'function' && (!cvs.matches || !cvs.matches(':popover-open'))) {
        cvs.showPopover();
      }
    } catch {}

    const vw = (typeof window !== 'undefined' && window.innerWidth) || 1280;
    const vh = (typeof window !== 'undefined' && window.innerHeight) || 800;
    const dpr = Math.min(2, (typeof window !== 'undefined' && window.devicePixelRatio) || 1);
    cvs.width = Math.round(vw * dpr);
    cvs.height = Math.round(vh * dpr);

    const origin = resolvePhraseOrigin(opts.anchorEl || null, opts.phrase || '', vw, vh);
    pcState.lastOrigin = { x: Math.round(origin.x), y: Math.round(origin.y), source: origin.source };

    const ctx = typeof cvs.getContext === 'function' ? cvs.getContext('2d') : null;
    if (!ctx) {
      // 无 Canvas 2D 环境（如轻量单测 VM）记录触发并返回 true
      return true;
    }

    // 克制精致的局部微绽放：围绕触发文案向四周轻盈散开约 90~160px 后柔和淡出
    const palette = ['#60a5fa', '#818cf8', '#c084fc', '#f472b6', '#fbbf24', '#34d399', '#38bdf8'];
    const total = prefersReduced ? 12 : 34;
    const shapes = ['ribbon', 'ribbon', 'star', 'star', 'circle', 'rect'];

    for (let i = 0; i < total; i++) {
      // 均匀角度环 + 轻微随机扰动，避免聚成一团
      const baseAngle = (i / total) * Math.PI * 2 + (Math.random() - 0.5) * 0.36;
      const speed = (prefersReduced ? 1.8 : 2.6) + Math.random() * (prefersReduced ? 2.2 : 4.2);
      const lift = 1.4 + Math.random() * 2.1;
      pcState.particles.push({
        x: origin.x + (Math.random() - 0.5) * origin.spanX * 2,
        y: origin.y + (Math.random() - 0.5) * origin.spanY * 2,
        vx: Math.cos(baseAngle) * speed,
        vy: Math.sin(baseAngle) * speed - lift,
        gravity: prefersReduced ? 0.08 : (0.12 + Math.random() * 0.06),
        drag: 0.946 + Math.random() * 0.016,
        w: 4.5 + Math.random() * 4.2,
        h: 2.6 + Math.random() * 2.8,
        color: palette[i % palette.length],
        shape: shapes[i % shapes.length],
        rot: Math.random() * Math.PI * 2,
        vRot: (Math.random() - 0.5) * 0.22,
        tilt: Math.random() * Math.PI * 2,
        vTilt: 0.1 + Math.random() * 0.12,
        swayAmp: 0.18 + Math.random() * 0.32,
        swayPhase: Math.random() * Math.PI * 2,
        life: 0,
        maxLife: (prefersReduced ? 46 : 62) + Math.floor(Math.random() * 24)
      });
    }

    if (pcState.rafId) return true;

    const drawStar = (c, r) => {
      c.beginPath();
      for (let i = 0; i < 4; i++) {
        const a = (i * Math.PI) / 2;
        const ax = Math.cos(a) * r;
        const ay = Math.sin(a) * r;
        const bx = Math.cos(a + Math.PI / 4) * (r * 0.34);
        const by = Math.sin(a + Math.PI / 4) * (r * 0.34);
        if (i === 0) c.moveTo(ax, ay);
        else c.lineTo(ax, ay);
        c.lineTo(bx, by);
      }
      c.closePath();
      c.fill();
    };

    let lastTs = 0;
    const step = (ts) => {
      if (state.disposed) {
        cleanupPraiseConfettiCanvas();
        return;
      }
      const dt = lastTs ? Math.min(2.2, (ts - lastTs) / 16.6667) : 1;
      lastTs = ts;

      ctx.save();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, vw, vh);

      const alive = [];
      for (const p of pcState.particles) {
        p.life += dt;
        if (p.life >= p.maxLife || p.y > vh + 32) continue;

        const dragPow = Math.pow(p.drag, dt);
        p.vx *= dragPow;
        p.vy = p.vy * dragPow + p.gravity * dt;
        p.tilt += p.vTilt * dt;
        p.rot += p.vRot * dt;
        p.x += (p.vx + Math.sin(p.tilt + p.swayPhase) * p.swayAmp) * dt;
        p.y += p.vy * dt;

        const fadeStart = p.maxLife * 0.56;
        const alpha = p.life > fadeStart ? Math.max(0, 1 - (p.life - fadeStart) / (p.maxLife - fadeStart)) : 0.94;
        if (alpha <= 0.01) continue;

        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.fillStyle = p.color;

        const scaleY = 0.32 + Math.abs(Math.cos(p.tilt)) * 0.68;
        if (p.shape === 'circle') {
          ctx.beginPath();
          ctx.arc(0, 0, p.w * 0.28, 0, Math.PI * 2);
          ctx.fill();
        } else if (p.shape === 'star') {
          ctx.scale(1, scaleY);
          drawStar(ctx, p.w * 0.54);
        } else if (p.shape === 'ribbon') {
          ctx.scale(1, scaleY);
          ctx.fillRect(-p.w * 0.58, -p.h * 0.26, p.w * 1.16, p.h * 0.52);
        } else {
          ctx.scale(1, scaleY);
          ctx.fillRect(-p.w * 0.4, -p.w * 0.4, p.w * 0.8, p.w * 0.8);
        }
        ctx.restore();
        alive.push(p);
      }
      ctx.restore();

      pcState.particles = alive;
      if (alive.length > 0 && typeof requestAnimationFrame === 'function') {
        pcState.rafId = requestAnimationFrame(step);
      } else {
        cleanupPraiseConfettiCanvas();
      }
    };

    if (typeof requestAnimationFrame === 'function') {
      pcState.rafId = requestAnimationFrame(step);
    }
    return true;
  }

  function snapshotPraiseBaseline() {
    pcState.activeRoute = typeof route === 'function' ? (route() || '') : '';
    pcState.routeActivatedAt = Date.now();
    pcState.baselineToolbars = new WeakSet();
    pcState.triggeredBlocks = new WeakSet();
    pcState.seenBlockTexts = new WeakMap();
    if (typeof document === 'undefined' || typeof document.querySelectorAll !== 'function') return;
    try {
      const toolbars = document.querySelectorAll('[data-testid="cascade-system-message-toolbar"]');
      for (const tb of toolbars) {
        pcState.baselineToolbars.add(tb);
        const fiberPayload = readAssistantPayloadFromFiber(tb);
        if (fiberPayload && fiberPayload.stepIndex >= 0) {
          pcState.triggeredKeys.add(`${pcState.activeRoute}#${fiberPayload.stepIndex}`);
        }
      }
      const proseNodes = document.querySelectorAll('.prose, [data-testid*="message-content"]');
      for (const node of proseNodes) {
        if (!isElementInsideIgnoredChrome(node)) {
          pcState.seenBlockTexts.set(node, extractCleanDomProse(node));
        }
      }
    } catch {}
  }

  function isHostStreamingNow() {
    try {
      if (typeof isConversationRunning === 'function' && pcState.activeRoute) {
        if (isConversationRunning(pcState.activeRoute)) return true;
      }
      const stopBtn = typeof document !== 'undefined'
        ? document.querySelector?.('[data-testid="stop-button"], button[aria-label="Stop execution"], button[aria-label="停止执行"]')
        : null;
      if (stopBtn && !stopBtn.hidden && !stopBtn.disabled && !stopBtn.closest?.('[data-testid="conversation-row-sidebar"]')) {
        return true;
      }
    } catch {}
    return false;
  }

  function maybeTriggerPraiseForTurn({ key, responseText, thinkingText = '', extraModels = [], anchorEl = null }) {
    if (!praiseConfettiEnabled || state.disposed) return false;
    if (!key || pcState.triggeredKeys.has(key)) return false;
    const modelCandidates = collectActiveModelCandidates(extraModels);
    const analysis = analyzePraiseSignal({ responseText, thinkingText, modelCandidates });
    if (!analysis.matched) return false;
    pcState.triggeredKeys.add(key);
    pcState.lastMatch = { ...analysis, key, at: Date.now() };
    return launchPraiseConfetti({ anchorEl, phrase: analysis.phrase });
  }

  function scanPraiseConfettiTargets(mutatedNodes = []) {
    if (state.disposed || !praiseConfettiEnabled || typeof document === 'undefined') return;
    const curRoute = typeof route === 'function' ? (route() || '') : '';
    if (curRoute !== pcState.activeRoute) {
      snapshotPraiseBaseline();
      return;
    }

    const streamingNow = isHostStreamingNow();
    const settling = (Date.now() - pcState.routeActivatedAt) < PRAISE_ROUTE_SETTLE_MS;

    // 1. 检查新挂载的回复操作栏（已完成或正在收尾的轮次，结构最精准）
    try {
      const toolbars = Array.from(document.querySelectorAll?.('[data-testid="cascade-system-message-toolbar"]') || []);
      for (const tb of toolbars) {
        if (pcState.baselineToolbars.has(tb)) continue;
        if (settling && !streamingNow) {
          pcState.baselineToolbars.add(tb);
          const bp = readAssistantPayloadFromFiber(tb);
          if (bp && bp.stepIndex >= 0) pcState.triggeredKeys.add(`${curRoute}#${bp.stepIndex}`);
          continue;
        }
        pcState.baselineToolbars.add(tb);
        const fiberPayload = readAssistantPayloadFromFiber(tb);
        const domContainer = findAssistantContentForToolbar(tb);
        if (domContainer && pcState.triggeredBlocks.has(domContainer)) continue;
        const domText = domContainer ? extractCleanDomProse(domContainer) : '';
        const responseText = fiberPayload?.responseText || domText;
        const thinkingText = fiberPayload?.thinkingText || '';
        const turnKey = fiberPayload && fiberPayload.stepIndex >= 0
          ? `${curRoute}#${fiberPayload.stepIndex}`
          : `${curRoute}#tb:${sanitizePraiseProse(responseText).slice(0, 48)}`;
        if (maybeTriggerPraiseForTurn({
          key: turnKey,
          responseText,
          thinkingText,
          extraModels: fiberPayload?.modelCandidates || [],
          anchorEl: domContainer || tb
        })) {
          if (domContainer) pcState.triggeredBlocks.add(domContainer);
          return;
        }
      }
    } catch {}

    // 2. 流式阶段：在回复首段刚输出时即刻触发（无需等待长回复完成）
    if (!streamingNow) return;
    const candidates = new Set();
    for (const n of mutatedNodes) {
      const elem = n?.nodeType === 1 ? n : n?.parentElement;
      if (!elem || isElementInsideIgnoredChrome(elem)) continue;
      const ancestorProse = elem.closest?.('.prose, [data-testid*="message-content"]');
      if (ancestorProse) {
        if (!isElementInsideIgnoredChrome(ancestorProse)) candidates.add(ancestorProse);
        continue;
      }
      const nestedProse = elem.querySelectorAll?.('.prose, [data-testid*="message-content"]') || [];
      if (nestedProse.length > 0) {
        for (const p of nestedProse) {
          if (!isElementInsideIgnoredChrome(p)) candidates.add(p);
        }
      } else {
        candidates.add(elem);
      }
    }
    if (candidates.size === 0 && typeof document.querySelectorAll === 'function') {
      const allProse = Array.from(document.querySelectorAll('.prose, [data-testid*="message-content"]'));
      const lastProse = allProse[allProse.length - 1];
      if (lastProse && !isElementInsideIgnoredChrome(lastProse)) candidates.add(lastProse);
    }

    for (const block of candidates) {
      if (pcState.triggeredBlocks.has(block)) continue;
      const hadPrev = pcState.seenBlockTexts.has(block);
      const prevText = pcState.seenBlockTexts.get(block) || '';
      const fiberPayload = readAssistantPayloadFromFiber(block);
      const domText = extractCleanDomProse(block);
      const responseText = fiberPayload?.responseText || domText;
      if (!responseText || responseText === prevText) continue;
      pcState.seenBlockTexts.set(block, responseText);
      // 无 Fiber 确认助手身份时，要求该节点确实在流式增量增长（排除一次性插入的用户提问气泡）
      if (!fiberPayload && !(hadPrev && prevText.length > 0 && responseText.length > prevText.length)) {
        continue;
      }
      const turnKey = fiberPayload && fiberPayload.stepIndex >= 0
        ? `${curRoute}#${fiberPayload.stepIndex}`
        : `${curRoute}#stream:${sanitizePraiseProse(responseText).slice(0, 48)}`;
      if (maybeTriggerPraiseForTurn({
        key: turnKey,
        responseText,
        thinkingText: fiberPayload?.thinkingText || '',
        extraModels: fiberPayload?.modelCandidates || [],
        anchorEl: block
      })) {
        pcState.triggeredBlocks.add(block);
        return;
      }
    }
  }

  function renderPraiseConfettiSettingsUI() {
    const toggleBtn = el('btn-toggle-praise-confetti');
    const badge = el('praise-confetti-badge');
    const enabled = Boolean(praiseConfettiEnabled);
    if (toggleBtn) {
      toggleBtn.setAttribute('aria-checked', String(enabled));
      toggleBtn.setAttribute('data-checked', String(enabled));
    }
    if (badge) {
      badge.textContent = enabled ? t('settings.praiseConfetti.badgeOn') : t('settings.praiseConfetti.badgeOff');
      badge.className = enabled ? 'key-pill pill-ok' : 'key-pill pill-muted';
    }
  }

  function setPraiseConfettiEnabled(nextEnabled, persist = true) {
    const val = Boolean(nextEnabled);
    praiseConfettiEnabled = val;
    if (persist) {
      userActionSeq++;
      try { localStorage?.setItem(PRAISE_CONFETTI_STORAGE_KEY, String(val)); } catch {}
      try {
        if (typeof window !== 'undefined' && window.__AGContextMeterSettings && typeof window.__AGContextMeterSettings === 'object') {
          window.__AGContextMeterSettings.uiPreferences = {
            ...(window.__AGContextMeterSettings.uiPreferences || {}),
            praiseConfettiEnabled: val
          };
        }
      } catch {}
      if (typeof saveSettingsPayloadBridge === 'function') {
        void saveSettingsPayloadBridge({ uiPreferences: { praiseConfettiEnabled: val } });
      }
    }
    if (!val) {
      cleanupPraiseConfettiCanvas();
    } else {
      snapshotPraiseBaseline();
    }
    renderPraiseConfettiSettingsUI();
    return val;
  }

  function hydratePraiseConfettiPref(uiPrefs) {
    if (!uiPrefs || typeof uiPrefs !== 'object' || typeof uiPrefs.praiseConfettiEnabled !== 'boolean') {
      return false;
    }
    const changed = uiPrefs.praiseConfettiEnabled !== praiseConfettiEnabled;
    praiseConfettiEnabled = uiPrefs.praiseConfettiEnabled;
    try { localStorage?.setItem(PRAISE_CONFETTI_STORAGE_KEY, String(praiseConfettiEnabled)); } catch {}
    renderPraiseConfettiSettingsUI();
    return changed;
  }

  function initPraiseConfetti() {
    renderPraiseConfettiSettingsUI();
    const toggleBtn = el('btn-toggle-praise-confetti');
    if (toggleBtn && !toggleBtn._praiseConfettiBound) {
      toggleBtn._praiseConfettiBound = true;
      toggleBtn.addEventListener('click', (e) => {
        e?.preventDefault?.();
        setPraiseConfettiEnabled(!praiseConfettiEnabled, true);
      });
    }
    const testBtn = el('btn-test-praise-confetti');
    if (testBtn && !testBtn._praiseConfettiBound) {
      testBtn._praiseConfettiBound = true;
      testBtn.addEventListener('click', (e) => {
        e?.preventDefault?.();
        launchPraiseConfetti({ force: true, anchorEl: testBtn });
      });
    }

    snapshotPraiseBaseline();

    if (typeof MutationObserver !== 'undefined' && typeof document !== 'undefined' && document.body && !pcState.observer) {
      const pendingNodes = new Set();
      pcState.observer = new MutationObserver((mutations) => {
        if (state.disposed || !praiseConfettiEnabled) return;
        for (const m of mutations) {
          if (m.type === 'characterData' && m.target) {
            pendingNodes.add(m.target);
          } else if (m.type === 'childList') {
            if (m.target) pendingNodes.add(m.target);
            for (const n of m.addedNodes || []) {
              if (n) pendingNodes.add(n);
            }
          }
        }
        if (pcState.scanTimer) return;
        let firedSync = false;
        const tid = setTimeout(() => {
          firedSync = true;
          pcState.scanTimer = null;
          const batch = Array.from(pendingNodes);
          pendingNodes.clear();
          scanPraiseConfettiTargets(batch);
        }, PRAISE_SCAN_DEBOUNCE_MS);
        if (!firedSync) pcState.scanTimer = tid;
      });
      try {
        pcState.observer.observe(document.body, { childList: true, subtree: true, characterData: true });
      } catch {}
    }

    if (!pcState.routePollTimer && typeof setInterval === 'function') {
      pcState.routePollTimer = setInterval(() => {
        if (state.disposed) return;
        const curRoute = typeof route === 'function' ? (route() || '') : '';
        if (curRoute !== pcState.activeRoute) {
          snapshotPraiseBaseline();
        }
      }, 1000);
    }
  }

  function disposePraiseConfetti() {
    if (pcState.scanTimer) {
      clearTimeout(pcState.scanTimer);
      pcState.scanTimer = null;
    }
    if (pcState.routePollTimer) {
      clearInterval(pcState.routePollTimer);
      pcState.routePollTimer = null;
    }
    try { pcState.observer?.disconnect?.(); } catch {}
    pcState.observer = null;
    cleanupPraiseConfettiCanvas();
    try { document.getElementById?.(PRAISE_CONFETTI_STYLE_ID)?.remove?.(); } catch {}
  }
